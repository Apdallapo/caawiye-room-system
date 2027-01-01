import { getAllowedStatusTransitions, transitionRepairStatus } from "../src/repairWorkflow.js";
import { createAuthRepository } from "./authRepository.js";
import { createInstitutionRepository } from "./institutionRepository.js";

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
    technician: row.assigned_user_name || row.technician,
    technicianUserId: row.technician_user_id ?? null,
    technicianPhone: row.assigned_user_phone || "",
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

export function createRepairRepository(database, fixtures = []) {
  createAuthRepository(database);
  createInstitutionRepository(database);
  database.pragma("foreign_keys = ON");
  database.exec(`
    CREATE TABLE IF NOT EXISTS repair_tickets (
      id INTEGER PRIMARY KEY,
      ticket TEXT NOT NULL UNIQUE,
      student TEXT NOT NULL,
      faculty TEXT NOT NULL,
      computer TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Hardware', 'Software', 'Hardware & Software')),
      issue TEXT NOT NULL,
      description TEXT NOT NULL,
      technician TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Received', 'In Progress', 'Completed', 'Unrepairable')),
      received_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      returned_at TEXT,
      student_record_id INTEGER REFERENCES students(id) ON DELETE RESTRICT,
      computer_record_id INTEGER REFERENCES computers(id) ON DELETE RESTRICT,
      technician_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS repair_tickets_received_at_idx ON repair_tickets(received_at DESC);
    CREATE TABLE IF NOT EXISTS repair_status_history (
      id INTEGER PRIMARY KEY,
      repair_id INTEGER NOT NULL REFERENCES repair_tickets(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('Received', 'In Progress', 'Completed', 'Returned', 'Unrepairable')),
      changed_at TEXT NOT NULL,
      note TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS repair_status_history_repair_idx ON repair_status_history(repair_id, id);
    CREATE TABLE IF NOT EXISTS repair_accessories (
      id INTEGER PRIMARY KEY,
      repair_id INTEGER NOT NULL REFERENCES repair_tickets(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      color TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS repair_accessories_repair_idx ON repair_accessories(repair_id, id);
  `);
  let ticketColumns = new Set(database.pragma("table_info(repair_tickets)").map(column => column.name));
  if (ticketColumns.has("college") && !ticketColumns.has("faculty")) {
    database.exec("ALTER TABLE repair_tickets RENAME COLUMN college TO faculty");
    ticketColumns = new Set(database.pragma("table_info(repair_tickets)").map(column => column.name));
  }
  if (!ticketColumns.has("student_record_id")) {
    database.exec("ALTER TABLE repair_tickets ADD COLUMN student_record_id INTEGER REFERENCES students(id) ON DELETE RESTRICT");
  }
  if (!ticketColumns.has("computer_record_id")) {
    database.exec("ALTER TABLE repair_tickets ADD COLUMN computer_record_id INTEGER REFERENCES computers(id) ON DELETE RESTRICT");
  }
  if (!ticketColumns.has("technician_user_id")) {
    database.exec("ALTER TABLE repair_tickets ADD COLUMN technician_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL");
  }
  if (!ticketColumns.has("returned_at")) {
    database.exec("ALTER TABLE repair_tickets ADD COLUMN returned_at TEXT");
  }
  database.exec(`
    CREATE INDEX IF NOT EXISTS repair_tickets_student_record_idx ON repair_tickets(student_record_id);
    CREATE INDEX IF NOT EXISTS repair_tickets_computer_record_idx ON repair_tickets(computer_record_id);
    CREATE INDEX IF NOT EXISTS repair_tickets_technician_user_idx ON repair_tickets(technician_user_id);
  `);

  const migrateReturnedTickets = database.transaction(() => {
    const returnedTickets = database.prepare(`
      SELECT t.id, t.updated_at,
        (SELECT h.status FROM repair_status_history h
         WHERE h.repair_id = t.id AND h.status IN ('Completed', 'Unrepairable')
         ORDER BY h.id DESC LIMIT 1) AS outcome,
        (SELECT h.changed_at FROM repair_status_history h
         WHERE h.repair_id = t.id AND h.status = 'Returned'
         ORDER BY h.id DESC LIMIT 1) AS returned_at
      FROM repair_tickets t
      WHERE t.status = 'Returned'
    `).all();
    const updateReturnedTicket = database.prepare(`
      UPDATE repair_tickets SET status = ?, returned_at = ?
      WHERE id = ?
    `);
    for (const ticket of returnedTickets) {
      if (!["Completed", "Unrepairable"].includes(ticket.outcome)) {
        throw new Error(`Cannot migrate returned repair ticket ${ticket.id}: outcome history is missing or invalid.`);
      }
      updateReturnedTicket.run(ticket.outcome, ticket.returned_at || ticket.updated_at, ticket.id);
    }
  });
  migrateReturnedTickets();

  const count = database.prepare("SELECT COUNT(*) AS count FROM repair_tickets").get().count;
  if (count === 0 && fixtures.length > 0) {
    const seed = database.transaction(() => {
      for (const repair of fixtures) {
        const inserted = database.prepare(`
          INSERT INTO repair_tickets
            (ticket, student, faculty, computer, category, issue, description, technician, status, received_at, updated_at, returned_at)
          VALUES
            (@ticket, @student, @faculty, @computer, @category, @issue, @description, @technician, @status, @receivedAt, @updatedAt, @returnedAt)
        `).run({ ...repair, returnedAt: repair.returnedAt ?? null });
        const addHistory = database.prepare(`
          INSERT INTO repair_status_history (repair_id, status, changed_at, note)
          VALUES (?, ?, ?, ?)
        `);
        for (const entry of repair.statusHistory) {
          addHistory.run(inserted.lastInsertRowid, entry.status, entry.changedAt, entry.note);
        }
      }
    });
    seed();
  }

  const getHistory = database.prepare(`
    SELECT status, changed_at, note
    FROM repair_status_history
    WHERE repair_id = ?
    ORDER BY id
  `);
  const getAccessories = database.prepare(`
    SELECT type, color
    FROM repair_accessories
    WHERE repair_id = ?
    ORDER BY id
  `);
  const getByTicket = database.prepare(`
    SELECT r.*, u.name AS assigned_user_name, u.phone AS assigned_user_phone
    FROM repair_tickets r
    LEFT JOIN users u ON u.id = r.technician_user_id
    WHERE r.ticket = ?
  `);

  function withHistory(row) {
    return row ? toRepair(row, getHistory.all(row.id), getAccessories.all(row.id)) : null;
  }

  function list() {
    return database.prepare(`
      SELECT r.*, u.name AS assigned_user_name, u.phone AS assigned_user_phone
      FROM repair_tickets r
      LEFT JOIN users u ON u.id = r.technician_user_id
      ORDER BY r.received_at DESC, r.id DESC
    `)
      .all().map(withHistory);
  }

  function listRecent(limit = 7) {
    const boundedLimit = Math.min(Math.max(Number(limit) || 7, 1), 100);
    return database.prepare(`
      SELECT r.*, u.name AS assigned_user_name, u.phone AS assigned_user_phone
      FROM repair_tickets r
      LEFT JOIN users u ON u.id = r.technician_user_id
      ORDER BY r.received_at DESC, r.id DESC
      LIMIT ?
    `)
      .all(boundedLimit).map(withHistory);
  }

  function getSummary() {
    const row = database.prepare(`
      SELECT COUNT(*) AS total,
        SUM(status = 'Received') AS received,
        SUM(status = 'In Progress') AS progress,
        SUM(status = 'Completed') AS completed,
        SUM(status = 'Unrepairable') AS unrepairable
      FROM repair_tickets
    `).get();
    return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value || 0]));
  }

  function get(ticket) {
    return withHistory(getByTicket.get(ticket));
  }

  function getLatestForComputer(computerId) {
    const row = database.prepare(`
      SELECT r.ticket, r.status, r.issue, r.category, r.received_at, r.updated_at, r.returned_at,
        COALESCE(u.name, r.technician) AS technician, u.phone AS technicianPhone
      FROM repair_tickets r
      LEFT JOIN users u ON u.id = r.technician_user_id
      WHERE r.computer_record_id = ?
      ORDER BY r.received_at DESC, r.id DESC
      LIMIT 1
    `).get(computerId);
    return row ? {
      ticket: row.ticket,
      status: row.status,
      issue: row.issue,
      category: row.category,
      receivedAt: row.received_at,
      updatedAt: row.updated_at,
      returnedAt: row.returned_at ?? null,
      technician: row.technician,
      technicianPhone: row.technicianPhone || ""
    } : null;
  }

  function create(input, now = new Date()) {
    const repair = {
      student: validateText(input.student, "Student", 120),
      faculty: validateText(input.faculty, "Faculty", 160),
      computer: validateText(input.computer, "Computer asset", 80),
      category: validateText(input.category, "Category", 40),
      issue: validateText(input.issue, "Issue summary", 180),
      description: validateText(input.description, "Issue details", 2000),
    };
    const accessories = validateAccessories(input.accessories);
    if (!categories.has(repair.category)) throw inputError("Category is not supported.");
    const studentRecordId = input.studentRecordId == null ? null : validateRecordId(input.studentRecordId, "Student record");
    const computerRecordId = input.computerRecordId == null ? null : validateRecordId(input.computerRecordId, "Computer record");
    const technicianUserId = input.technicianUserId == null || input.technicianUserId === ""
      ? null
      : validateRecordId(input.technicianUserId, "Assigned technician");
    if (technicianUserId === null) throw inputError("Assign this repair to an administrator or technician.");
    if ((studentRecordId === null) !== (computerRecordId === null)) {
      throw inputError("A student and its registered computer must be selected together.");
    }
    const receivedAt = now.toISOString();

    const insert = database.transaction(() => {
      const assignedUser = database.prepare(`
        SELECT name FROM users
        WHERE id = ? AND role IN ('admin', 'technician') AND active = 1 AND trim(phone) <> ''
      `).get(technicianUserId);
      if (!assignedUser) throw inputError("Choose an active administrator or technician with a phone number.");
      const technician = assignedUser.name;
      const year = now.getUTCFullYear();
      const previous = database.prepare(`
        SELECT MAX(CAST(substr(ticket, 9) AS INTEGER)) AS number
        FROM repair_tickets WHERE ticket LIKE ?
      `).get(`CR-${year}-%`).number || 0;
      const ticket = `CR-${year}-${String(previous + 1).padStart(4, "0")}`;
      const result = database.prepare(`
        INSERT INTO repair_tickets
          (ticket, student, faculty, computer, category, issue, description, technician, status, received_at, updated_at,
           student_record_id, computer_record_id, technician_user_id)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?, 'Received', ?, ?, ?, ?, ?)
      `).run(ticket, repair.student, repair.faculty, repair.computer, repair.category, repair.issue,
        repair.description, technician, receivedAt, receivedAt, studentRecordId, computerRecordId, technicianUserId);
      database.prepare(`
        INSERT INTO repair_status_history (repair_id, status, changed_at, note)
        VALUES (?, 'Received', ?, 'Ticket received.')
      `).run(result.lastInsertRowid, receivedAt);
      const insertAccessory = database.prepare(`
        INSERT INTO repair_accessories (repair_id, type, color)
        VALUES (?, ?, ?)
      `);
      for (const accessory of accessories) {
        insertAccessory.run(result.lastInsertRowid, accessory.type, accessory.color);
      }
      return withHistory(getByTicket.get(ticket));
    });

    return insert();
  }

  function createFromRecords(input, now = new Date()) {
    const studentId = validateRecordId(input?.studentRecordId, "Student record");
    const computerId = validateRecordId(input?.computerRecordId, "Computer record");
    const student = database.prepare(`
      SELECT s.full_name, f.name AS faculty
      FROM students s JOIN faculties f ON f.id = s.faculty_id
      WHERE s.id = ?
    `).get(studentId);
    if (!student) throw inputError("Choose an existing student.");
    const computer = database.prepare(`
      SELECT student_id, computer_type, brand
      FROM computers WHERE id = ?
    `).get(computerId);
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

  function assign(ticket, technicianUserId, now = new Date()) {
    const assigneeId = validateRecordId(technicianUserId, "Assigned staff account");
    const assignedUser = database.prepare(`
      SELECT name FROM users
      WHERE id = ? AND role IN ('admin', 'technician') AND active = 1 AND trim(phone) <> ''
    `).get(assigneeId);
    if (!assignedUser) throw inputError("Choose an active administrator or technician with a phone number.");
    if (!getByTicket.get(ticket)) {
      const error = new Error(`Repair ticket "${ticket}" was not found.`);
      error.statusCode = 404;
      throw error;
    }
    database.prepare(`
      UPDATE repair_tickets SET technician = ?, technician_user_id = ?, updated_at = ?
      WHERE ticket = ?
    `).run(assignedUser.name, assigneeId, now.toISOString(), ticket);
    return withHistory(getByTicket.get(ticket));
  }

  function changeStatus(ticket, nextStatus, note = "Status updated by admin.", now = new Date()) {
    const current = getByTicket.get(ticket);
    if (!current) {
      const error = new Error(`Repair ticket "${ticket}" was not found.`);
      error.statusCode = 404;
      throw error;
    }
    const changedAt = now.toISOString();
    const statusNote = validateText(note, "Status note", 500, { required: false }) || "Status updated by admin.";
    let updated;
    try {
      updated = transitionRepairStatus(withHistory(current), nextStatus, changedAt, statusNote);
    } catch (error) {
      error.statusCode = 409;
      throw error;
    }
    const update = database.transaction(() => {
      database.prepare("UPDATE repair_tickets SET status = ?, updated_at = ? WHERE id = ?")
        .run(updated.status, updated.updatedAt, current.id);
      database.prepare(`
        INSERT INTO repair_status_history (repair_id, status, changed_at, note)
        VALUES (?, ?, ?, ?)
      `).run(current.id, updated.status, changedAt, statusNote);
      return withHistory(getByTicket.get(ticket));
    });
    return update();
  }

  function markReturned(ticket, now = new Date()) {
    const current = getByTicket.get(ticket);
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
    const update = database.transaction(() => {
      const result = database.prepare(`
        UPDATE repair_tickets SET returned_at = ?, updated_at = ?
        WHERE id = ? AND returned_at IS NULL
      `).run(returnedAt, returnedAt, current.id);
      if (result.changes !== 1) {
        const error = new Error("This computer has already been returned to the customer.");
        error.statusCode = 409;
        throw error;
      }
      return withHistory(getByTicket.get(ticket));
    });
    return update();
  }

  function deleteRepair(ticket) {
    const ticketNumber = validateText(ticket, "Ticket number", 40);
    const result = database.prepare("DELETE FROM repair_tickets WHERE ticket = ?").run(ticketNumber);
    if (result.changes === 0) {
      const error = new Error(`Repair ticket "${ticketNumber}" was not found.`);
      error.statusCode = 404;
      throw error;
    }
    return { deleted: true, ticket: ticketNumber };
  }

  return {
    list, listRecent, getSummary, get, getLatestForComputer, create, createFromRecords, assign,
    changeStatus, markReturned, deleteRepair
  };
}

export function removeFixtureRepairs(database, fixtures) {
  const remove = database.prepare(`
    DELETE FROM repair_tickets
    WHERE ticket = @ticket AND student = @student AND faculty = @faculty
      AND computer = @computer AND issue = @issue
      AND student_record_id IS NULL AND computer_record_id IS NULL
  `);
  const cleanup = database.transaction(() => fixtures.reduce((total, fixture) => total + remove.run(fixture).changes, 0));
  return cleanup();
}

export { getAllowedStatusTransitions };
