import { createTrackingCode as chooseTrackingCode, trackingCodeHash } from "./trackingCodes.js";

function inputError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function validateText(value, field, maxLength) {
  if (typeof value !== "string") throw inputError(`${field} must be text.`);
  const trimmed = value.trim();
  if (!trimmed) throw inputError(`${field} is required.`);
  if (trimmed.length > maxLength) throw inputError(`${field} must be ${maxLength} characters or fewer.`);
  return trimmed;
}

function validateId(value, field) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw inputError(`${field} is invalid.`);
  return id;
}

function notFound(message) {
  return inputError(message, 404);
}

function duplicateError(error, message) {
  if (error.code === "23505") throw inputError(message, 409);
  throw error;
}

export function createPostgresInstitutionRepository(database) {
  async function getFaculty(id) {
    const { rows: facultyRows } = await database.query("SELECT * FROM faculties WHERE id = $1", [id]);
    const faculty = facultyRows[0];
    if (!faculty) return null;
    const { rows: departments } = await database.query(`
      SELECT id, faculty_id AS "facultyId", name, active
      FROM departments WHERE faculty_id = $1 ORDER BY name, id
    `, [id]);
    return {
      id: faculty.id,
      name: faculty.name,
      active: Boolean(faculty.active),
      departments: departments.map(department => ({ ...department, active: Boolean(department.active) }))
    };
  }

  async function listFaculties() {
    const { rows: faculties } = await database.query("SELECT * FROM faculties ORDER BY name, id");
    const { rows: departments } = await database.query(`
      SELECT id, faculty_id AS "facultyId", name, active
      FROM departments ORDER BY name, id
    `);
    const byFaculty = new Map();
    for (const department of departments) {
      const list = byFaculty.get(department.facultyId) || [];
      list.push({ ...department, active: Boolean(department.active) });
      byFaculty.set(department.facultyId, list);
    }
    return faculties.map(faculty => ({
      id: faculty.id,
      name: faculty.name,
      active: Boolean(faculty.active),
      departments: byFaculty.get(faculty.id) || []
    }));
  }

  async function getSummary() {
    const { rows } = await database.query(`
      SELECT
        (SELECT COUNT(*)::integer FROM students) AS students,
        (SELECT COUNT(*)::integer FROM computers) AS computers,
        (SELECT COUNT(*)::integer FROM faculties WHERE active = TRUE) AS faculties,
        (SELECT COUNT(*)::integer FROM departments WHERE active = TRUE) AS departments
    `);
    return rows[0];
  }

  async function getReportData({
    from, until, facultySearch, departmentSearch, studentSearch, computerSearch,
    technicianSearch, issueSearch, backlogSearch
  }) {
    const now = new Date().toISOString();
    const [
      repairResult, institutionSummary, customerResult, facultyResult, departmentResult, studentResult,
      computerResult, monthResult, categoryResult, technicianResult, issueResult, backlogResult, backlogTicketsResult
    ] = await Promise.all([
      database.query(`
        SELECT COUNT(*)::integer AS total,
          COUNT(*) FILTER (WHERE status = 'Received')::integer AS received,
          COUNT(*) FILTER (WHERE status = 'In Progress')::integer AS progress,
          COUNT(*) FILTER (WHERE status = 'Completed')::integer AS completed,
          COUNT(*) FILTER (WHERE status = 'Unrepairable')::integer AS unrepairable,
          COUNT(DISTINCT student_record_id)::integer AS "customersServed",
          COUNT(*) FILTER (WHERE student_record_id IS NULL OR computer_record_id IS NULL)::integer AS "unlinkedRepairTickets"
        FROM repair_tickets
        WHERE ($1::text IS NULL OR received_at >= $1::text)
          AND ($2::text IS NULL OR received_at < $2::text)
      `, [from, until]),
      getSummary(),
      database.query(`
        SELECT COUNT(*)::integer AS registered,
          COUNT(*) FILTER (WHERE active = TRUE)::integer AS active
        FROM customer_accounts
      `),
      database.query(`
        SELECT f.id, f.name, f.active,
          COUNT(DISTINCT s.id)::integer AS students,
          COUNT(DISTINCT r.id)::integer AS repairs
        FROM faculties f
        LEFT JOIN students s ON s.faculty_id = f.id
        LEFT JOIN repair_tickets r ON r.student_record_id = s.id
          AND ($1::text IS NULL OR r.received_at >= $1::text)
          AND ($2::text IS NULL OR r.received_at < $2::text)
        WHERE ($3::text IS NULL OR POSITION(LOWER($3::text) IN LOWER(f.name)) > 0)
        GROUP BY f.id, f.name, f.active
        ORDER BY repairs DESC, students DESC, f.name, f.id
        LIMIT 10
      `, [from, until, facultySearch]),
      database.query(`
        SELECT d.id, d.name, d.active, f.name AS "facultyName",
          COUNT(DISTINCT s.id)::integer AS students,
          COUNT(DISTINCT r.id)::integer AS repairs
        FROM departments d
        JOIN faculties f ON f.id = d.faculty_id
        LEFT JOIN students s ON s.department_id = d.id
        LEFT JOIN repair_tickets r ON r.student_record_id = s.id
          AND ($1::text IS NULL OR r.received_at >= $1::text)
          AND ($2::text IS NULL OR r.received_at < $2::text)
        WHERE ($3::text IS NULL
          OR POSITION(LOWER($3::text) IN LOWER(d.name)) > 0
          OR POSITION(LOWER($3::text) IN LOWER(f.name)) > 0)
        GROUP BY d.id, d.name, d.active, f.name
        ORDER BY repairs DESC, students DESC, f.name, d.name, d.id
        LIMIT 10
      `, [from, until, departmentSearch]),
      database.query(`
        SELECT s.id, s.full_name AS "studentName", f.name AS faculty, d.name AS department,
          COUNT(DISTINCT r.id)::integer AS "repairCount",
          COUNT(DISTINCT c.id)::integer AS "computerCount"
        FROM students s
        JOIN faculties f ON f.id = s.faculty_id
        JOIN departments d ON d.id = s.department_id
        JOIN repair_tickets r ON r.student_record_id = s.id
          AND ($1::text IS NULL OR r.received_at >= $1::text)
          AND ($2::text IS NULL OR r.received_at < $2::text)
        LEFT JOIN computers c ON c.student_id = s.id
        WHERE ($3::text IS NULL
          OR POSITION(LOWER($3::text) IN LOWER(s.full_name)) > 0
          OR POSITION(LOWER($3::text) IN LOWER(s.student_id)) > 0)
        GROUP BY s.id, s.full_name, f.name, d.name
        ORDER BY COUNT(DISTINCT r.id) DESC, COUNT(DISTINCT c.id) DESC, s.full_name, s.id
        LIMIT 10
      `, [from, until, studentSearch]),
      database.query(`
        SELECT c.id, c.computer_type AS "computerType", c.brand, c.color,
          s.full_name AS "studentName", f.name AS faculty, d.name AS department,
          COUNT(r.id)::integer AS "repairCount", MAX(r.received_at) AS "lastRepairAt"
        FROM computers c
        JOIN students s ON s.id = c.student_id
        JOIN faculties f ON f.id = s.faculty_id
        JOIN departments d ON d.id = s.department_id
        JOIN repair_tickets r ON r.computer_record_id = c.id
        WHERE ($1::text IS NULL OR r.received_at >= $1::text)
          AND ($2::text IS NULL OR r.received_at < $2::text)
          AND ($3::text IS NULL
            OR POSITION(LOWER($3::text) IN LOWER(c.computer_type)) > 0
            OR POSITION(LOWER($3::text) IN LOWER(c.brand)) > 0
            OR POSITION(LOWER($3::text) IN LOWER(s.full_name)) > 0)
        GROUP BY c.id, c.computer_type, c.brand, c.color, s.full_name, f.name, d.name
        ORDER BY COUNT(r.id) DESC, MAX(r.received_at) DESC, c.id
        LIMIT 10
      `, [from, until, computerSearch]),
      database.query(`
        SELECT LEFT(received_at, 7) AS month, COUNT(*)::integer AS total,
          COUNT(*) FILTER (WHERE status = 'Received')::integer AS received,
          COUNT(*) FILTER (WHERE status = 'In Progress')::integer AS progress,
          COUNT(*) FILTER (WHERE status = 'Completed')::integer AS completed,
          COUNT(*) FILTER (WHERE status = 'Unrepairable')::integer AS unrepairable
        FROM repair_tickets
        WHERE ($1::text IS NULL OR received_at >= $1::text)
          AND ($2::text IS NULL OR received_at < $2::text)
        GROUP BY LEFT(received_at, 7)
        ORDER BY month DESC
        LIMIT 12
      `, [from, until]),
      database.query(`
        SELECT category, COUNT(*)::integer AS total
        FROM repair_tickets
        WHERE ($1::text IS NULL OR received_at >= $1::text)
          AND ($2::text IS NULL OR received_at < $2::text)
        GROUP BY category
        ORDER BY total DESC, category
      `, [from, until]),
      database.query(`
        SELECT COALESCE(u.name, NULLIF(BTRIM(r.technician), ''), 'Unassigned') AS technician,
          COUNT(*)::integer AS total,
          COUNT(*) FILTER (WHERE r.status = 'Completed')::integer AS completed,
          COUNT(*) FILTER (WHERE r.status = 'Unrepairable')::integer AS unrepairable
        FROM repair_tickets r
        LEFT JOIN users u ON u.id = r.technician_user_id
        WHERE ($1::text IS NULL OR r.received_at >= $1::text)
          AND ($2::text IS NULL OR r.received_at < $2::text)
          AND ($3::text IS NULL
            OR POSITION(LOWER($3::text) IN LOWER(COALESCE(u.name, r.technician, ''))) > 0)
        GROUP BY COALESCE(u.id, 0), COALESCE(u.name, NULLIF(BTRIM(r.technician), ''), 'Unassigned')
        ORDER BY total DESC, technician
        LIMIT 10
      `, [from, until, technicianSearch]),
      database.query(`
        SELECT MIN(issue) AS issue, COUNT(*)::integer AS total
        FROM repair_tickets
        WHERE ($1::text IS NULL OR received_at >= $1::text)
          AND ($2::text IS NULL OR received_at < $2::text)
          AND ($3::text IS NULL OR POSITION(LOWER($3::text) IN LOWER(issue)) > 0)
        GROUP BY LOWER(BTRIM(issue))
        ORDER BY total DESC, LOWER(BTRIM(issue))
        LIMIT 10
      `, [from, until, issueSearch]),
      database.query(`
        SELECT COUNT(*)::integer AS total,
          COUNT(*) FILTER (WHERE received_at::timestamptz < $1::timestamptz - INTERVAL '7 days')::integer AS "over7Days",
          COUNT(*) FILTER (WHERE received_at::timestamptz < $1::timestamptz - INTERVAL '14 days')::integer AS "over14Days"
        FROM repair_tickets
        WHERE status IN ('Received', 'In Progress')
      `, [now]),
      database.query(`
        SELECT r.id, r.ticket, r.student, r.computer, r.status, r.received_at AS "receivedAt",
          COALESCE(u.name, NULLIF(BTRIM(r.technician), ''), 'Unassigned') AS technician,
          FLOOR(GREATEST(0, EXTRACT(EPOCH FROM ($1::timestamptz - r.received_at::timestamptz)) / 86400))::integer AS "ageDays"
        FROM repair_tickets r
        LEFT JOIN users u ON u.id = r.technician_user_id
        WHERE r.status IN ('Received', 'In Progress')
          AND ($2::text IS NULL
            OR POSITION(LOWER($2::text) IN LOWER(r.ticket)) > 0
            OR POSITION(LOWER($2::text) IN LOWER(r.student)) > 0
            OR POSITION(LOWER($2::text) IN LOWER(r.computer)) > 0
            OR POSITION(LOWER($2::text) IN LOWER(COALESCE(u.name, r.technician, ''))) > 0)
        ORDER BY r.received_at, r.id
        LIMIT 10
      `, [now, backlogSearch])
    ]);
    return {
      ...institutionSummary,
      repairs: repairResult.rows[0],
      customerAccounts: customerResult.rows[0].registered,
      activeCustomerAccounts: customerResult.rows[0].active,
      facultyBreakdown: facultyResult.rows,
      departmentBreakdown: departmentResult.rows,
      mostRepairedStudents: studentResult.rows,
      mostRepairedComputers: computerResult.rows,
      monthlyRepairTrend: monthResult.rows.reverse(),
      repairCategories: categoryResult.rows,
      technicianBreakdown: technicianResult.rows,
      issueBreakdown: issueResult.rows,
      backlog: {
        total: backlogResult.rows[0].total,
        over7Days: backlogResult.rows[0].over7Days,
        over14Days: backlogResult.rows[0].over14Days,
        underOrEqual7Days: backlogResult.rows[0].total - backlogResult.rows[0].over7Days,
        between7And14Days: backlogResult.rows[0].over7Days - backlogResult.rows[0].over14Days,
        oldestTickets: backlogTicketsResult.rows
      }
    };
  }

  async function listRecentComputers(limit = 4) {
    const boundedLimit = Math.min(Math.max(Number(limit) || 4, 1), 100);
    const { rows } = await database.query(`
      SELECT c.id, c.student_id AS "studentId", s.full_name AS "studentName",
        c.computer_type AS "computerType", c.brand, c.color
      FROM computers c JOIN students s ON s.id = c.student_id
      ORDER BY c.id DESC LIMIT $1
    `, [boundedLimit]);
    return rows;
  }

  async function createFaculty(input) {
    const name = validateText(input?.name, "Faculty name", 160);
    try {
      const { rows } = await database.query(`
        INSERT INTO faculties (name, created_at) VALUES ($1, $2)
        RETURNING id
      `, [name, new Date().toISOString()]);
      return getFaculty(rows[0].id);
    } catch (error) {
      duplicateError(error, "A faculty with this name already exists.");
    }
  }

  async function updateFaculty(idInput, input) {
    const id = validateId(idInput, "Faculty");
    const name = validateText(input?.name, "Faculty name", 160);
    if (typeof input.active !== "boolean") throw inputError("Faculty active must be true or false.");
    try {
      const { rowCount } = await database.query(
        "UPDATE faculties SET name = $1, active = $2 WHERE id = $3",
        [name, input.active, id]
      );
      if (!rowCount) throw notFound("Faculty was not found.");
      return getFaculty(id);
    } catch (error) {
      duplicateError(error, "A faculty with this name already exists.");
    }
  }

  async function deleteFaculty(idInput) {
    const id = validateId(idInput, "Faculty");
    try {
      const { rowCount } = await database.query("DELETE FROM faculties WHERE id = $1", [id]);
      if (!rowCount) throw notFound("Faculty was not found.");
      return { deleted: true };
    } catch (error) {
      if (error.code === "23503") {
        throw inputError("Cannot delete this faculty while departments or students are linked to it. Delete those records first.", 409);
      }
      throw error;
    }
  }

  async function createDepartment(input) {
    const facultyId = validateId(input?.facultyId, "Faculty");
    const { rows: faculties } = await database.query(
      "SELECT active FROM faculties WHERE id = $1",
      [facultyId]
    );
    if (!faculties[0] || !faculties[0].active) throw inputError("Choose an active faculty.");
    const name = validateText(input?.name, "Department name", 160);
    try {
      const { rows } = await database.query(`
        INSERT INTO departments (faculty_id, name, created_at)
        VALUES ($1, $2, $3)
        RETURNING id, faculty_id AS "facultyId", name, active
      `, [facultyId, name, new Date().toISOString()]);
      return { ...rows[0], active: Boolean(rows[0].active) };
    } catch (error) {
      duplicateError(error, "This faculty already has a department with that name.");
    }
  }

  async function updateDepartment(idInput, input) {
    const id = validateId(idInput, "Department");
    const name = validateText(input?.name, "Department name", 160);
    if (typeof input.active !== "boolean") throw inputError("Department active must be true or false.");
    const { rows: currentRows } = await database.query(
      "SELECT faculty_id FROM departments WHERE id = $1",
      [id]
    );
    const current = currentRows[0];
    if (!current) throw notFound("Department was not found.");
    if (input.active) {
      const { rows: facultyRows } = await database.query(
        "SELECT active FROM faculties WHERE id = $1",
        [current.faculty_id]
      );
      if (!facultyRows[0]?.active) throw inputError("Activate the faculty before activating its department.");
    }
    try {
      const { rows } = await database.query(`
        UPDATE departments SET name = $1, active = $2 WHERE id = $3
        RETURNING id, faculty_id AS "facultyId", name, active
      `, [name, input.active, id]);
      return { ...rows[0], active: Boolean(rows[0].active) };
    } catch (error) {
      duplicateError(error, "This faculty already has a department with that name.");
    }
  }

  async function deleteDepartment(idInput) {
    const id = validateId(idInput, "Department");
    try {
      const { rowCount } = await database.query("DELETE FROM departments WHERE id = $1", [id]);
      if (!rowCount) throw notFound("Department was not found.");
      return { deleted: true };
    } catch (error) {
      if (error.code === "23503") {
        throw inputError("Cannot delete this department while student records use it. Delete those records first.", 409);
      }
      throw error;
    }
  }

  async function validateStudentOrganization(facultyId, departmentId, current = null) {
    const { rows } = await database.query(`
      SELECT f.active AS faculty_active, d.active AS department_active,
        d.faculty_id
      FROM faculties f
      JOIN departments d ON d.faculty_id = f.id
      WHERE f.id = $1 AND d.id = $2
    `, [facultyId, departmentId]);
    const organization = rows[0];
    if (!organization) throw inputError("Choose a department that belongs to the selected faculty.");
    const retainingExistingInactiveChoices = current
      && current.faculty_id === facultyId
      && current.department_id === departmentId;
    if ((!organization.faculty_active || !organization.department_active) && !retainingExistingInactiveChoices) {
      throw inputError("Choose an active faculty and department.");
    }
  }

  async function resolveRegistrationFaculty(studentInput) {
    if (studentInput?.facultyId !== undefined && studentInput.facultyId !== null && studentInput.facultyId !== "") {
      return validateId(studentInput.facultyId, "Faculty");
    }
    const name = validateText(studentInput?.newFacultyName ?? studentInput?.facultyName, "Faculty name", 160);
    const { rows } = await database.query(
      "SELECT id, active FROM faculties WHERE LOWER(name) = LOWER($1)",
      [name]
    );
    if (rows[0]) {
      if (!rows[0].active) throw inputError("Choose an active faculty.");
      return rows[0].id;
    }
    return (await createFaculty({ name })).id;
  }

  async function resolveRegistrationDepartment(facultyId, studentInput) {
    if (studentInput?.departmentId !== undefined && studentInput.departmentId !== null && studentInput.departmentId !== "") {
      return validateId(studentInput.departmentId, "Department");
    }
    const name = validateText(studentInput?.newDepartmentName ?? studentInput?.departmentName, "Department name", 160);
    const { rows } = await database.query(`
      SELECT id, active FROM departments
      WHERE faculty_id = $1 AND LOWER(name) = LOWER($2)
    `, [facultyId, name]);
    if (rows[0]) {
      if (!rows[0].active) throw inputError("Choose an active department.");
      return rows[0].id;
    }
    return (await createDepartment({ facultyId, name })).id;
  }

  const studentSelect = `
    SELECT s.id, s.student_id AS "studentId", s.full_name AS "fullName",
      s.faculty_id AS "facultyId", f.name AS faculty,
      s.department_id AS "departmentId", d.name AS department,
      s.phone, s.semester
    FROM students s
    JOIN faculties f ON f.id = s.faculty_id
    JOIN departments d ON d.id = s.department_id
  `;

  async function listStudents(search = "") {
    const query = typeof search === "string" ? search.trim() : "";
    if (!query) {
      const { rows } = await database.query(`${studentSelect} ORDER BY s.full_name, s.id`);
      return rows;
    }
    const term = `%${query}%`;
    const { rows } = await database.query(`${studentSelect}
      WHERE s.student_id ILIKE $1 OR s.full_name ILIKE $2 OR s.phone ILIKE $3
        OR f.name ILIKE $4 OR d.name ILIKE $5
      ORDER BY s.full_name, s.id
    `, [term, term, term, term, term]);
    return rows;
  }

  async function listRepairStudents(search = "") {
    const query = typeof search === "string" ? search.trim() : "";
    if (query) {
      const term = `%${query}%`;
      const { rows } = await database.query(`
        SELECT s.id, s.full_name AS "fullName", s.student_id AS "studentId",
          s.phone, f.name AS faculty, d.name AS department
        FROM students s
        JOIN faculties f ON f.id = s.faculty_id
        JOIN departments d ON d.id = s.department_id
        WHERE s.full_name ILIKE $1 OR s.student_id ILIKE $2 OR s.phone ILIKE $3
        ORDER BY s.full_name, s.id
        LIMIT 20
      `, [term, term, term]);
      return rows;
    }
    const { rows } = await database.query(`
      SELECT s.id, s.full_name AS "fullName", f.name AS faculty, d.name AS department
      FROM students s
      JOIN faculties f ON f.id = s.faculty_id
      JOIN departments d ON d.id = s.department_id
      ORDER BY s.full_name, s.id
    `);
    return rows;
  }

  async function saveStudent(input, idInput = null) {
    let current = null;
    if (idInput !== null) {
      const id = validateId(idInput, "Student");
      const { rows } = await database.query("SELECT * FROM students WHERE id = $1", [id]);
      current = rows[0];
      if (!current) throw notFound("Student was not found.");
    }
    const studentId = validateText(input?.studentId, "Student ID", 80);
    const fullName = validateText(input?.fullName, "Full name", 160);
    const facultyId = validateId(input?.facultyId, "Faculty");
    const departmentId = validateId(input?.departmentId, "Department");
    const phone = validateText(input?.phone, "Phone number", 40);
    const semester = validateText(input?.semester, "Semester", 80);
    await validateStudentOrganization(facultyId, departmentId, current);
    try {
      let id;
      if (current) {
        id = current.id;
        await database.query(`
          UPDATE students SET student_id = $1, full_name = $2, faculty_id = $3,
            department_id = $4, phone = $5, semester = $6
          WHERE id = $7
        `, [studentId, fullName, facultyId, departmentId, phone, semester, id]);
      } else {
        const { rows } = await database.query(`
          INSERT INTO students
            (student_id, full_name, faculty_id, department_id, phone, semester, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING id
        `, [studentId, fullName, facultyId, departmentId, phone, semester, new Date().toISOString()]);
        id = rows[0].id;
      }
      const { rows } = await database.query(`${studentSelect} WHERE s.id = $1`, [id]);
      return rows[0];
    } catch (error) {
      duplicateError(error, "A student with this Student ID already exists.");
    }
  }

  async function deleteStudent(idInput) {
    const id = validateId(idInput, "Student");
    try {
      const { rowCount } = await database.query("DELETE FROM students WHERE id = $1", [id]);
      if (!rowCount) throw notFound("Student was not found.");
      return { deleted: true };
    } catch (error) {
      if (error.code === "23503") {
        throw inputError("Cannot delete this student while computers or repair tickets are linked to them. Delete those records first.", 409);
      }
      throw error;
    }
  }

  async function listComputers(search = "") {
    const query = typeof search === "string" ? search.trim() : "";
    const select = `
      SELECT c.id, c.student_id AS "studentId", s.student_id AS "studentNumber",
        s.full_name AS "studentName", c.computer_type AS "computerType",
        c.brand, c.color, c.tracking_code_hash IS NOT NULL AS "trackingCodeIssued"
      FROM computers c JOIN students s ON s.id = c.student_id
    `;
    const result = query
      ? await database.query(`${select}
        WHERE c.computer_type ILIKE $1 OR c.brand ILIKE $2 OR c.color ILIKE $3
          OR s.student_id ILIKE $4 OR s.full_name ILIKE $5
        ORDER BY c.id DESC
      `, Array(5).fill(`%${query}%`))
      : await database.query(`${select} ORDER BY c.id DESC`);
    return result.rows.map(computer => ({
      ...computer,
      trackingCodeIssued: Boolean(computer.trackingCodeIssued)
    }));
  }

  async function createTrackingCode() {
    const { rows } = await database.query(`
      SELECT tracking_code_hash FROM computers WHERE tracking_code_hash IS NOT NULL
    `);
    const usedHashes = new Set(rows.map(row => row.tracking_code_hash));
    const code = chooseTrackingCode(usedHashes);
    if (!code) throw inputError("No unused four-digit tracking codes are available.", 409);
    return code;
  }

  async function insertComputer(studentId, computerType, brand, color) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const trackingCode = await createTrackingCode();
      const { rows } = await database.query(`
        INSERT INTO computers (student_id, computer_type, brand, color, created_at, tracking_code_hash)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (tracking_code_hash) DO NOTHING
        RETURNING id
      `, [studentId, computerType, brand, color, new Date().toISOString(), trackingCodeHash(trackingCode)]);
      if (!rows[0]) continue;
      const computerId = rows[0].id;
      const computer = (await listComputers()).find(row => row.id === computerId);
      return { ...computer, trackingCode };
    }
    throw inputError("Could not issue a unique tracking code. Please try again.", 409);
  }

  async function getCustomerComputer(code) {
    const codeHash = trackingCodeHash(code);
    if (!codeHash) return null;
    const { rows } = await database.query(`
      SELECT c.id, c.computer_type AS "computerType", c.brand, c.color,
        s.full_name AS "studentName", f.name AS faculty, d.name AS department
      FROM computers c
      JOIN students s ON s.id = c.student_id
      JOIN faculties f ON f.id = s.faculty_id
      JOIN departments d ON d.id = s.department_id
      WHERE c.tracking_code_hash = $1
    `, [codeHash]);
    return rows[0] || null;
  }

  async function issueComputerTrackingId(idInput) {
    const computerId = validateId(idInput, "Computer");
    const { rows: existingComputers } = await database.query("SELECT id FROM computers WHERE id = $1", [computerId]);
    if (!existingComputers[0]) throw notFound("Computer was not found.");
    for (let attempt = 0; attempt < 10; attempt++) {
      const trackingCode = await createTrackingCode();
      try {
        const { rowCount } = await database.query(
          "UPDATE computers SET tracking_code_hash = $1 WHERE id = $2",
          [trackingCodeHash(trackingCode), computerId]
        );
        if (!rowCount) throw notFound("Computer was not found.");
        return {
          computer: (await listComputers()).find(computer => computer.id === computerId),
          trackingCode
        };
      } catch (error) {
        if (error.code !== "23505" || error.constraint !== "computers_tracking_code_hash_idx") throw error;
      }
    }
    throw inputError("Could not issue a unique tracking code. Please try again.", 409);
  }

  async function saveComputer(input, idInput = null) {
    const currentId = idInput === null ? null : validateId(idInput, "Computer");
    if (currentId !== null) {
      const { rows } = await database.query("SELECT id FROM computers WHERE id = $1", [currentId]);
      if (!rows[0]) throw notFound("Computer was not found.");
    }
    const studentId = validateId(input?.studentId, "Student");
    const { rows: studentRows } = await database.query("SELECT id FROM students WHERE id = $1", [studentId]);
    if (!studentRows[0]) throw inputError("Choose an existing student.");
    const computerType = validateText(input?.computerType, "Computer type", 80);
    const brand = validateText(input?.brand, "Brand", 100);
    const color = validateText(input?.color, "Color", 60);
    if (currentId !== null) {
      await database.query(`
        UPDATE computers SET student_id = $1, computer_type = $2, brand = $3, color = $4
        WHERE id = $5
      `, [studentId, computerType, brand, color, currentId]);
      return (await listComputers()).find(row => row.id === currentId);
    }
    return insertComputer(studentId, computerType, brand, color);
  }

  async function deleteComputer(idInput) {
    const id = validateId(idInput, "Computer");
    try {
      const { rowCount } = await database.query("DELETE FROM computers WHERE id = $1", [id]);
      if (!rowCount) throw notFound("Computer was not found.");
      return { deleted: true };
    } catch (error) {
      if (error.code === "23503") {
        throw inputError("Cannot delete this computer while repair tickets are linked to it. Delete those tickets first.", 409);
      }
      throw error;
    }
  }

  async function registerComputer(input) {
    const studentInput = input?.student;
    const computerInput = input?.computer;
    const studentId = validateText(studentInput?.studentId, "Student ID", 80);
    const fullName = validateText(studentInput?.fullName, "Full name", 160);
    const phone = validateText(studentInput?.phone, "Phone number", 40);
    const semester = validateText(studentInput?.semester, "Semester", 80);
    const computerType = validateText(computerInput?.computerType, "Computer type", 80);
    const brand = validateText(computerInput?.brand, "Brand", 100);
    const color = validateText(computerInput?.color, "Color", 60);

    return database.transaction(async () => {
      const facultyId = await resolveRegistrationFaculty(studentInput);
      const departmentId = await resolveRegistrationDepartment(facultyId, studentInput);
      await database.query(
        "SELECT pg_advisory_xact_lock($1, hashtext(LOWER($2)))",
        [719320244, studentId]
      );
      const { rows: currentRows } = await database.query(
        "SELECT * FROM students WHERE LOWER(student_id) = LOWER($1) FOR UPDATE",
        [studentId]
      );
      const current = currentRows[0];
      let studentRecordId;
      let createdStudent = false;
      if (current) {
        const sameRecord = current.full_name === fullName
          && current.faculty_id === facultyId
          && current.department_id === departmentId
          && current.phone === phone
          && current.semester === semester;
        if (!sameRecord) {
          throw inputError("This Student ID already exists with different details. Check the student information or edit the existing student record first.", 409);
        }
        await validateStudentOrganization(facultyId, departmentId, current);
        studentRecordId = current.id;
      } else {
        await validateStudentOrganization(facultyId, departmentId);
        const { rows } = await database.query(`
          INSERT INTO students
            (student_id, full_name, faculty_id, department_id, phone, semester, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING id
        `, [studentId, fullName, facultyId, departmentId, phone, semester, new Date().toISOString()]);
        studentRecordId = rows[0].id;
        createdStudent = true;
      }
      const computer = await insertComputer(studentRecordId, computerType, brand, color);
      const { rows: studentRows } = await database.query(`${studentSelect} WHERE s.id = $1`, [studentRecordId]);
      return { student: studentRows[0], computer, createdStudent };
    });
  }

  return {
    listFaculties, getSummary, getReportData, listRecentComputers, createFaculty, updateFaculty, deleteFaculty,
    createDepartment, updateDepartment, deleteDepartment, listStudents, listRepairStudents,
    createStudent: input => saveStudent(input),
    updateStudent: (id, input) => saveStudent(input, id),
    deleteStudent, listComputers, issueComputerTrackingId, getCustomerComputer, registerComputer,
    createComputer: input => saveComputer(input),
    updateComputer: (id, input) => saveComputer(input, id),
    deleteComputer
  };
}
