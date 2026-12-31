import { getAllowedStatusTransitions, transitionRepairStatus } from "../src/repairWorkflow.js";

const categories = new Set(["Hardware", "Software", "Hardware & Software"]);

function inputError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function validateText(value, field, maxLength, { required = true } = {}) {
  if (typeof value !== "string") {
    if (!required && (value === undefined || value === null || value === "")) return "";
    throw inputError(`${field} must be text.`);
  }
  const trimmed = value.trim();
  if (required && !trimmed) throw inputError(`${field} is required.`);
  if (trimmed.length > maxLength) throw inputError(`${field} must be ${maxLength} characters or fewer.`);
  return trimmed;
}

function validateRecordId(value, field) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw inputError(`${field} is invalid.`);
  return id;
}

function validateAccessories(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw inputError("Accessories must be a list.");
  return value.map((accessory, index) => {
    if (!accessory || typeof accessory !== "object" || Array.isArray(accessory)) {
      throw inputError(`Accessory ${index + 1} must be an object.`);
    }
    return {
      type: validateText(accessory.type, `Accessory ${index + 1} type`, 80),
      color: accessory.color === "" ? "" : validateText(accessory.color, `Accessory ${index + 1} color`, 60)
    };
  });
}

function toRepair(row, historyRows, accessories) {
  return {
    ticket: row.ticket,
    student: row.student,
    studentRecordId: row.student_record_id ?? null,
    faculty: row.faculty,
    computer: row.computer,
    computerRecordId: row.computer_record_id ?? null,
    category: row.category,
    issue: row.issue,
    description: row.description,
    technician: row.technician,
    technicianUserId: row.technician_user_id ?? null,
    status: row.status,
    receivedAt: row.received_at,
    updatedAt: row.updated_at,
    returnedAt: row.returned_at ?? null,
    statusHistory: historyRows.filter(entry => entry.status !== "Returned").map(entry => ({
      status: entry.status,
      changedAt: entry.changed_at,
      note: entry.note
    })),
    accessories
  };
}

export function createPostgresRepairRepository(database) {
  async function withHistory(row) {
    if (!row) return null;
    const [{ rows: historyRows }, { rows: accessories }] = await Promise.all([
      database.query(`
        SELECT status, changed_at, note
        FROM repair_status_history WHERE repair_id = $1 ORDER BY id
      `, [row.id]),
      database.query(`
        SELECT type, color FROM repair_accessories
        WHERE repair_id = $1 ORDER BY id
      `, [row.id])
    ]);
    return toRepair(row, historyRows, accessories);
  }

  async function getByTicket(ticket) {
    const { rows } = await database.query("SELECT * FROM repair_tickets WHERE ticket = $1", [ticket]);
    return rows[0] || null;
  }

  async function list() {
    const { rows } = await database.query(
      "SELECT * FROM repair_tickets ORDER BY received_at DESC, id DESC"
    );
    return Promise.all(rows.map(withHistory));
  }

  async function listRecent(limit = 7) {
    const boundedLimit = Math.min(Math.max(Number(limit) || 7, 1), 100);
    const { rows } = await database.query(
      "SELECT * FROM repair_tickets ORDER BY received_at DESC, id DESC LIMIT $1",
      [boundedLimit]
    );
    return Promise.all(rows.map(withHistory));
  }

  async function getSummary() {
    const { rows } = await database.query(`
      SELECT COUNT(*)::integer AS total,
        COUNT(*) FILTER (WHERE status = 'Received')::integer AS received,
        COUNT(*) FILTER (WHERE status = 'In Progress')::integer AS progress,
        COUNT(*) FILTER (WHERE status = 'Completed')::integer AS completed,
        COUNT(*) FILTER (WHERE status = 'Unrepairable')::integer AS unrepairable
      FROM repair_tickets
    `);
    return rows[0];
  }

  async function get(ticket) {
    return withHistory(await getByTicket(ticket));
  }

  async function getLatestForComputer(computerId) {
    const { rows } = await database.query(`
      SELECT ticket, status, issue, category, received_at, updated_at, returned_at
      FROM repair_tickets
      WHERE computer_record_id = $1
      ORDER BY received_at DESC, id DESC
      LIMIT 1
    `, [computerId]);
    const row = rows[0];
    return row ? {
      ticket: row.ticket,
      status: row.status,
      issue: row.issue,
      category: row.category,
      receivedAt: row.received_at,
      updatedAt: row.updated_at,
      returnedAt: row.returned_at ?? null
    } : null;
  }

  async function allocateTicketNumber(year) {
    await database.query("SELECT pg_advisory_xact_lock($1)", [719320243]);
    const { rows: counterRows } = await database.query(
      "SELECT current_value FROM repair_ticket_counters WHERE year = $1 FOR UPDATE",
      [year]
    );
    if (counterRows[0]) {
      const next = counterRows[0].current_value + 1;
      await database.query(
        "UPDATE repair_ticket_counters SET current_value = $1 WHERE year = $2",
        [next, year]
      );
      return next;
    }
    const { rows: existingRows } = await database.query(`
      SELECT COALESCE(MAX(CAST(SPLIT_PART(ticket, '-', 3) AS INTEGER)), 0)::integer AS current_value
      FROM repair_tickets WHERE ticket LIKE $1
    `, [`CR-${year}-%`]);
    const next = existingRows[0].current_value + 1;
    await database.query(
      "INSERT INTO repair_ticket_counters (year, current_value) VALUES ($1, $2)",
      [year, next]
    );
    return next;
  }

  async function create(input, now = new Date()) {
    const repair = {
      student: validateText(input.student, "Student", 120),
      faculty: validateText(input.faculty, "Faculty", 160),
      computer: validateText(input.computer, "Computer asset", 80),
      category: validateText(input.category, "Category", 40),
      issue: validateText(input.issue, "Issue summary", 180),
      description: validateText(input.description, "Issue details", 2000),
      technician: validateText(input.technician, "Technician", 120, { required: false }) || "Unassigned"
    };
    const accessories = validateAccessories(input.accessories);
    if (!categories.has(repair.category)) throw inputError("Category is not supported.");
    const studentRecordId = input.studentRecordId == null ? null : validateRecordId(input.studentRecordId, "Student record");
    const computerRecordId = input.computerRecordId == null ? null : validateRecordId(input.computerRecordId, "Computer record");
    const technicianUserId = input.technicianUserId == null || input.technicianUserId === ""
      ? null
      : validateRecordId(input.technicianUserId, "Assigned technician");
    if ((studentRecordId === null) !== (computerRecordId === null)) {
      throw inputError("A student and its registered computer must be selected together.");
    }
    const receivedAt = now.toISOString();

    return database.transaction(async () => {
      let technician = repair.technician;
      if (technicianUserId !== null) {
        const { rows } = await database.query(`
          SELECT name FROM users
          WHERE id = $1 AND role IN ('admin', 'technician') AND active = TRUE
        `, [technicianUserId]);
        if (!rows[0]) throw inputError("Choose an active administrator or technician account.");
        technician = rows[0].name;
      }
      const year = now.getUTCFullYear();
      const number = await allocateTicketNumber(year);
      const ticket = `CR-${year}-${String(number).padStart(4, "0")}`;
      const { rows } = await database.query(`
        INSERT INTO repair_tickets
          (ticket, student, faculty, computer, category, issue, description, technician, status, received_at, updated_at,
           student_record_id, computer_record_id, technician_user_id)
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, 'Received', $9, $9, $10, $11, $12)
        RETURNING id
      `, [ticket, repair.student, repair.faculty, repair.computer, repair.category, repair.issue,
        repair.description, technician, receivedAt, studentRecordId, computerRecordId, technicianUserId]);
      const repairId = rows[0].id;
      await database.query(`
        INSERT INTO repair_status_history (repair_id, status, changed_at, note)
        VALUES ($1, 'Received', $2, 'Ticket received.')
      `, [repairId, receivedAt]);
      for (const accessory of accessories) {
        await database.query(`
          INSERT INTO repair_accessories (repair_id, type, color)
          VALUES ($1, $2, $3)
        `, [repairId, accessory.type, accessory.color]);
      }
      return withHistory(await getByTicket(ticket));
    });
  }

  async function createFromRecords(input, now = new Date()) {
    const studentId = validateRecordId(input?.studentRecordId, "Student record");
    const computerId = validateRecordId(input?.computerRecordId, "Computer record");
    const { rows: studentRows } = await database.query(`
      SELECT s.full_name, f.name AS faculty
      FROM students s JOIN faculties f ON f.id = s.faculty_id
      WHERE s.id = $1
    `, [studentId]);
    const student = studentRows[0];
    if (!student) throw inputError("Choose an existing student.");
    const { rows: computerRows } = await database.query(`
      SELECT student_id, computer_type, brand FROM computers WHERE id = $1
    `, [computerId]);
    const computer = computerRows[0];
    if (!computer || computer.student_id !== studentId) {
      throw inputError("Choose a computer registered to the selected student.");
    }
    return create({
      ...input,
      student: student.full_name,
      faculty: student.faculty,
      computer: `COMP-${String(computerId).padStart(4, "0")} · ${computer.computer_type} · ${computer.brand}`,
      studentRecordId: studentId,
      computerRecordId: computerId
    }, now);
  }

  async function changeStatus(ticket, nextStatus, note = "Status updated by admin.", now = new Date()) {
    return database.transaction(async () => {
      const { rows } = await database.query(
        "SELECT * FROM repair_tickets WHERE ticket = $1 FOR UPDATE",
        [ticket]
      );
      const current = rows[0];
      if (!current) {
        const error = new Error(`Repair ticket "${ticket}" was not found.`);
        error.statusCode = 404;
        throw error;
      }
      const changedAt = now.toISOString();
      const statusNote = validateText(note, "Status note", 500, { required: false }) || "Status updated by admin.";
      let updated;
      try {
        updated = transitionRepairStatus(await withHistory(current), nextStatus, changedAt, statusNote);
      } catch (error) {
        error.statusCode = 409;
        throw error;
      }
      await database.query(
        "UPDATE repair_tickets SET status = $1, updated_at = $2 WHERE id = $3",
        [updated.status, updated.updatedAt, current.id]
      );
      await database.query(`
        INSERT INTO repair_status_history (repair_id, status, changed_at, note)
        VALUES ($1, $2, $3, $4)
      `, [current.id, updated.status, changedAt, statusNote]);
      return withHistory(await getByTicket(ticket));
    });
  }

  async function markReturned(ticket, now = new Date()) {
    return database.transaction(async () => {
      const current = await getByTicket(ticket);
      if (!current) {
        const error = new Error(`Repair ticket "${ticket}" was not found.`);
        error.statusCode = 404;
        throw error;
      }
      if (current.returned_at) {
        const error = new Error("This computer has already been returned to the customer.");
        error.statusCode = 409;
        throw error;
      }
      if (!["Completed", "Unrepairable"].includes(current.status)) {
        const error = new Error("A computer can only be returned after it is Completed or Unrepairable.");
        error.statusCode = 409;
        throw error;
      }
      const returnedAt = now.toISOString();
      const { rowCount } = await database.query(`
        UPDATE repair_tickets SET returned_at = $1, updated_at = $1
        WHERE id = $2 AND returned_at IS NULL
      `, [returnedAt, current.id]);
      if (rowCount !== 1) {
        const error = new Error("This computer has already been returned to the customer.");
        error.statusCode = 409;
        throw error;
      }
      return withHistory(await getByTicket(ticket));
    });
  }

  async function deleteRepair(ticket) {
    const ticketNumber = validateText(ticket, "Ticket number", 40);
    const { rowCount } = await database.query(
      "DELETE FROM repair_tickets WHERE ticket = $1",
      [ticketNumber]
    );
    if (rowCount === 0) {
      const error = new Error(`Repair ticket "${ticketNumber}" was not found.`);
      error.statusCode = 404;
      throw error;
    }
    return { deleted: true, ticket: ticketNumber };
  }

  return {
    list, listRecent, getSummary, get, getLatestForComputer, create, createFromRecords,
    changeStatus, markReturned, deleteRepair
  };
}

export { getAllowedStatusTransitions };
