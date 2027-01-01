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
  if (error.code === "SQLITE_CONSTRAINT_UNIQUE") throw inputError(message, 409);
  throw error;
}

function deleteRecord(statement, idInput, field, missingMessage, blockedMessage) {
  const id = validateId(idInput, field);
  try {
    const result = statement.run(id);
    if (result.changes === 0) throw notFound(missingMessage);
    return { deleted: true };
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_FOREIGNKEY"
      || error.code === "SQLITE_CONSTRAINT_TRIGGER" && error.message === "FOREIGN KEY constraint failed") {
      throw inputError(blockedMessage, 409);
    }
    throw error;
  }
}

export function createInstitutionRepository(database) {
  database.pragma("foreign_keys = ON");
  const migrateLegacyCollegeSchema = database.transaction(() => {
    const tableExists = name => Boolean(database.prepare(`
      SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?
    `).get(name));
    if (tableExists("colleges") && tableExists("faculties")) {
      throw new Error("Cannot rename colleges while both colleges and faculties tables exist.");
    }
    if (tableExists("colleges")) database.exec("ALTER TABLE colleges RENAME TO faculties");

    for (const table of ["departments", "students"]) {
      if (!tableExists(table)) continue;
      const columns = new Set(database.pragma(`table_info(${table})`).map(column => column.name));
      if (columns.has("college_id") && !columns.has("faculty_id")) {
        database.exec(`ALTER TABLE ${table} RENAME COLUMN college_id TO faculty_id`);
      }
    }
    database.exec(`
      DROP INDEX IF EXISTS departments_college_idx;
      DROP INDEX IF EXISTS students_college_idx;
    `);
  });
  migrateLegacyCollegeSchema();
  database.exec(`
    CREATE TABLE IF NOT EXISTS faculties (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY,
      faculty_id INTEGER NOT NULL REFERENCES faculties(id) ON DELETE RESTRICT,
      name TEXT NOT NULL COLLATE NOCASE,
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL,
      UNIQUE (faculty_id, name)
    );
    CREATE INDEX IF NOT EXISTS departments_faculty_idx ON departments(faculty_id, active, name);
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY,
      student_id TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      faculty_id INTEGER NOT NULL REFERENCES faculties(id) ON DELETE RESTRICT,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
      phone TEXT NOT NULL,
      semester TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS students_faculty_idx ON students(faculty_id, department_id);
    CREATE TABLE IF NOT EXISTS computers (
      id INTEGER PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
      computer_type TEXT NOT NULL,
      brand TEXT NOT NULL,
      color TEXT NOT NULL,
      created_at TEXT NOT NULL,
      tracking_code_hash TEXT
    );
    CREATE INDEX IF NOT EXISTS computers_student_idx ON computers(student_id);
  `);
  const computerColumns = new Set(database.pragma("table_info(computers)").map(column => column.name));
  if (!computerColumns.has("tracking_code_hash")) {
    database.exec("ALTER TABLE computers ADD COLUMN tracking_code_hash TEXT");
  }
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS computers_tracking_code_hash_idx ON computers(tracking_code_hash)");

  const facultyById = database.prepare("SELECT * FROM faculties WHERE id = ?");
  const departmentById = database.prepare("SELECT * FROM departments WHERE id = ?");
  const studentById = database.prepare("SELECT * FROM students WHERE id = ?");
  const computerById = database.prepare("SELECT * FROM computers WHERE id = ?");
  const deleteFacultyRecord = database.prepare("DELETE FROM faculties WHERE id = ?");
  const deleteDepartmentRecord = database.prepare("DELETE FROM departments WHERE id = ?");
  const deleteStudentRecord = database.prepare("DELETE FROM students WHERE id = ?");
  const deleteComputerRecord = database.prepare("DELETE FROM computers WHERE id = ?");

  function createTrackingCode() {
    const usedHashes = new Set(database.prepare(`
      SELECT tracking_code_hash FROM computers WHERE tracking_code_hash IS NOT NULL
    `).all().map(row => row.tracking_code_hash));
    const code = chooseTrackingCode(usedHashes);
    if (!code) throw inputError("No unused four-digit tracking codes are available.", 409);
    return code;
  }

  function getFaculty(id) {
    const row = facultyById.get(id);
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      active: Boolean(row.active),
      departments: database.prepare(`
        SELECT id, faculty_id AS facultyId, name, active
        FROM departments WHERE faculty_id = ? ORDER BY name, id
      `).all(id).map(department => ({ ...department, active: Boolean(department.active) }))
    };
  }

  function listFaculties() {
    return database.prepare("SELECT id FROM faculties ORDER BY name, id")
      .all().map(row => getFaculty(row.id));
  }

  function createFaculty(input) {
    const name = validateText(input?.name, "Faculty name", 160);
    try {
      const result = database.prepare(`
        INSERT INTO faculties (name, created_at) VALUES (?, ?)
      `).run(name, new Date().toISOString());
      return getFaculty(result.lastInsertRowid);
    } catch (error) {
      duplicateError(error, "A faculty with this name already exists.");
    }
  }

  function updateFaculty(idInput, input) {
    const id = validateId(idInput, "Faculty");
    const current = facultyById.get(id);
    if (!current) throw notFound("Faculty was not found.");
    const name = validateText(input?.name, "Faculty name", 160);
    if (typeof input.active !== "boolean") throw inputError("Faculty active must be true or false.");
    try {
      database.prepare("UPDATE faculties SET name = ?, active = ? WHERE id = ?")
        .run(name, Number(input.active), id);
      return getFaculty(id);
    } catch (error) {
      duplicateError(error, "A faculty with this name already exists.");
    }
  }

  function deleteFaculty(id) {
    return deleteRecord(deleteFacultyRecord, id, "Faculty", "Faculty was not found.",
      "Cannot delete this faculty while departments or students are linked to it. Delete those records first.");
  }

  function createDepartment(input) {
    const facultyId = validateId(input?.facultyId, "Faculty");
    const faculty = facultyById.get(facultyId);
    if (!faculty || !faculty.active) throw inputError("Choose an active faculty.");
    const name = validateText(input?.name, "Department name", 160);
    try {
      const result = database.prepare(`
        INSERT INTO departments (faculty_id, name, created_at) VALUES (?, ?, ?)
      `).run(facultyId, name, new Date().toISOString());
      return { id: Number(result.lastInsertRowid), facultyId, name, active: true };
    } catch (error) {
      duplicateError(error, "This faculty already has a department with that name.");
    }
  }

  function updateDepartment(idInput, input) {
    const id = validateId(idInput, "Department");
    const current = departmentById.get(id);
    if (!current) throw notFound("Department was not found.");
    const name = validateText(input?.name, "Department name", 160);
    if (typeof input.active !== "boolean") throw inputError("Department active must be true or false.");
    if (input.active && !facultyById.get(current.faculty_id).active) {
      throw inputError("Activate the faculty before activating its department.");
    }
    try {
      database.prepare("UPDATE departments SET name = ?, active = ? WHERE id = ?")
        .run(name, Number(input.active), id);
      return { id, facultyId: current.faculty_id, name, active: input.active };
    } catch (error) {
      duplicateError(error, "This faculty already has a department with that name.");
    }
  }

  function deleteDepartment(id) {
    return deleteRecord(deleteDepartmentRecord, id, "Department", "Department was not found.",
      "Cannot delete this department while student records use it. Delete those records first.");
  }

  function validateStudentOrganization(facultyId, departmentId, current = null) {
    const faculty = facultyById.get(facultyId);
    const department = departmentById.get(departmentId);
    if (!faculty || !department || department.faculty_id !== facultyId) {
      throw inputError("Choose a department that belongs to the selected faculty.");
    }
    const retainingExistingInactiveChoices = current
      && current.faculty_id === facultyId
      && current.department_id === departmentId;
    if ((!faculty.active || !department.active) && !retainingExistingInactiveChoices) {
      throw inputError("Choose an active faculty and department.");
    }
  }

  function resolveRegistrationFaculty(studentInput) {
    if (studentInput?.facultyId !== undefined && studentInput.facultyId !== null && studentInput.facultyId !== "") {
      return validateId(studentInput.facultyId, "Faculty");
    }
    const name = validateText(studentInput?.newFacultyName ?? studentInput?.facultyName, "Faculty name", 160);
    const existing = database.prepare("SELECT id, active FROM faculties WHERE name = ? COLLATE NOCASE").get(name);
    if (existing) {
      if (!existing.active) throw inputError("Choose an active faculty.");
      return existing.id;
    }
    return createFaculty({ name }).id;
  }

  function resolveRegistrationDepartment(facultyId, studentInput) {
    if (studentInput?.departmentId !== undefined && studentInput.departmentId !== null && studentInput.departmentId !== "") {
      return validateId(studentInput.departmentId, "Department");
    }
    const name = validateText(studentInput?.newDepartmentName ?? studentInput?.departmentName, "Department name", 160);
    const existing = database.prepare(`
      SELECT id, active FROM departments
      WHERE faculty_id = ? AND name = ? COLLATE NOCASE
    `).get(facultyId, name);
    if (existing) {
      if (!existing.active) throw inputError("Choose an active department.");
      return existing.id;
    }
    return createDepartment({ facultyId, name }).id;
  }

  const studentSelect = `
    SELECT s.id, s.student_id AS studentId, s.full_name AS fullName,
      s.faculty_id AS facultyId, f.name AS faculty,
      s.department_id AS departmentId, d.name AS department,
      s.phone, s.semester
    FROM students s
    JOIN faculties f ON f.id = s.faculty_id
    JOIN departments d ON d.id = s.department_id
  `;

  function listStudents(search = "") {
    const query = typeof search === "string" ? search.trim() : "";
    if (!query) return database.prepare(`${studentSelect} ORDER BY s.full_name, s.id`).all();
    const term = `%${query}%`;
    return database.prepare(`${studentSelect}
      WHERE s.student_id LIKE ? OR s.full_name LIKE ? OR s.phone LIKE ?
        OR f.name LIKE ? OR d.name LIKE ?
      ORDER BY s.full_name, s.id
    `).all(term, term, term, term, term);
  }

  function getSummary() {
    const students = database.prepare("SELECT COUNT(*) AS count FROM students").get().count;
    const computers = database.prepare("SELECT COUNT(*) AS count FROM computers").get().count;
    const faculties = database.prepare("SELECT COUNT(*) AS count FROM faculties WHERE active = 1").get().count;
    const departments = database.prepare("SELECT COUNT(*) AS count FROM departments WHERE active = 1").get().count;
    return { students, computers, faculties, departments };
  }

  function getReportData({
    from, until, facultySearch, departmentSearch, studentSearch, computerSearch,
    technicianSearch, issueSearch, backlogSearch
  }) {
    const repairs = database.prepare(`
      SELECT COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN status = 'Received' THEN 1 ELSE 0 END), 0) AS received,
        COALESCE(SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END), 0) AS progress,
        COALESCE(SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END), 0) AS completed,
        COALESCE(SUM(CASE WHEN status = 'Unrepairable' THEN 1 ELSE 0 END), 0) AS unrepairable,
        COUNT(DISTINCT student_record_id) AS customersServed,
        COALESCE(SUM(CASE WHEN student_record_id IS NULL OR computer_record_id IS NULL THEN 1 ELSE 0 END), 0) AS unlinkedRepairTickets
      FROM repair_tickets
      WHERE (? IS NULL OR received_at >= ?) AND (? IS NULL OR received_at < ?)
    `).get(from, from, until, until);
    const institutions = getSummary();
    const customerAccounts = database.prepare(`
      SELECT COUNT(*) AS registered,
        COALESCE(SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END), 0) AS active
      FROM customer_accounts
    `).get();
    const facultyBreakdown = database.prepare(`
      SELECT f.id, f.name, f.active,
        COUNT(DISTINCT s.id) AS students,
        COUNT(DISTINCT r.id) AS repairs
      FROM faculties f
      LEFT JOIN students s ON s.faculty_id = f.id
      LEFT JOIN repair_tickets r ON r.student_record_id = s.id
        AND (? IS NULL OR r.received_at >= ?) AND (? IS NULL OR r.received_at < ?)
      WHERE (? IS NULL OR instr(lower(f.name), lower(?)) > 0)
      GROUP BY f.id, f.name, f.active
      ORDER BY repairs DESC, students DESC, f.name COLLATE NOCASE, f.id
      LIMIT 10
    `).all(from, from, until, until, facultySearch, facultySearch).map(row => ({ ...row, active: Boolean(row.active) }));
    const departmentBreakdown = database.prepare(`
      SELECT d.id, d.name, d.active, f.name AS facultyName,
        COUNT(DISTINCT s.id) AS students,
        COUNT(DISTINCT r.id) AS repairs
      FROM departments d
      JOIN faculties f ON f.id = d.faculty_id
      LEFT JOIN students s ON s.department_id = d.id
      LEFT JOIN repair_tickets r ON r.student_record_id = s.id
        AND (? IS NULL OR r.received_at >= ?) AND (? IS NULL OR r.received_at < ?)
      WHERE (? IS NULL OR instr(lower(d.name), lower(?)) > 0 OR instr(lower(f.name), lower(?)) > 0)
      GROUP BY d.id, d.name, d.active, f.name
      ORDER BY repairs DESC, students DESC, f.name COLLATE NOCASE, d.name COLLATE NOCASE, d.id
      LIMIT 10
    `).all(from, from, until, until, departmentSearch, departmentSearch, departmentSearch)
      .map(row => ({ ...row, active: Boolean(row.active) }));
    const mostRepairedStudents = database.prepare(`
      SELECT s.id, s.full_name AS studentName, f.name AS faculty, d.name AS department,
        COUNT(DISTINCT r.id) AS repairCount, COUNT(DISTINCT c.id) AS computerCount
      FROM students s
      JOIN faculties f ON f.id = s.faculty_id
      JOIN departments d ON d.id = s.department_id
      JOIN repair_tickets r ON r.student_record_id = s.id
        AND (? IS NULL OR r.received_at >= ?) AND (? IS NULL OR r.received_at < ?)
      LEFT JOIN computers c ON c.student_id = s.id
      WHERE (? IS NULL OR instr(lower(s.full_name), lower(?)) > 0 OR instr(lower(s.student_id), lower(?)) > 0)
      GROUP BY s.id, s.full_name, f.name, d.name
      ORDER BY repairCount DESC, computerCount DESC, s.full_name COLLATE NOCASE, s.id
      LIMIT 10
    `).all(from, from, until, until, studentSearch, studentSearch, studentSearch);
    const mostRepairedComputers = database.prepare(`
      SELECT c.id, c.computer_type AS computerType, c.brand, c.color,
        s.full_name AS studentName, f.name AS faculty, d.name AS department,
        COUNT(r.id) AS repairCount, MAX(r.received_at) AS lastRepairAt
      FROM computers c
      JOIN students s ON s.id = c.student_id
      JOIN faculties f ON f.id = s.faculty_id
      JOIN departments d ON d.id = s.department_id
      JOIN repair_tickets r ON r.computer_record_id = c.id
      WHERE (? IS NULL OR r.received_at >= ?) AND (? IS NULL OR r.received_at < ?)
        AND (? IS NULL OR instr(lower(c.computer_type), lower(?)) > 0
          OR instr(lower(c.brand), lower(?)) > 0 OR instr(lower(s.full_name), lower(?)) > 0)
      GROUP BY c.id, c.computer_type, c.brand, c.color, s.full_name, f.name, d.name
      ORDER BY repairCount DESC, lastRepairAt DESC, c.id
      LIMIT 10
    `).all(from, from, until, until, computerSearch, computerSearch, computerSearch, computerSearch);
    const monthlyRepairTrend = database.prepare(`
      SELECT substr(received_at, 1, 7) AS month, COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN status = 'Received' THEN 1 ELSE 0 END), 0) AS received,
        COALESCE(SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END), 0) AS progress,
        COALESCE(SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END), 0) AS completed,
        COALESCE(SUM(CASE WHEN status = 'Unrepairable' THEN 1 ELSE 0 END), 0) AS unrepairable
      FROM repair_tickets
      WHERE (? IS NULL OR received_at >= ?) AND (? IS NULL OR received_at < ?)
      GROUP BY substr(received_at, 1, 7)
      ORDER BY month DESC
      LIMIT 12
    `).all(from, from, until, until).reverse();
    const repairCategories = database.prepare(`
      SELECT category, COUNT(*) AS total
      FROM repair_tickets
      WHERE (? IS NULL OR received_at >= ?) AND (? IS NULL OR received_at < ?)
      GROUP BY category
      ORDER BY total DESC, category
    `).all(from, from, until, until);
    const technicianBreakdown = database.prepare(`
      SELECT COALESCE(u.name, NULLIF(TRIM(r.technician), ''), 'Unassigned') AS technician,
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN r.status = 'Completed' THEN 1 ELSE 0 END), 0) AS completed,
        COALESCE(SUM(CASE WHEN r.status = 'Unrepairable' THEN 1 ELSE 0 END), 0) AS unrepairable
      FROM repair_tickets r
      LEFT JOIN users u ON u.id = r.technician_user_id
      WHERE (? IS NULL OR r.received_at >= ?) AND (? IS NULL OR r.received_at < ?)
        AND (? IS NULL OR instr(lower(COALESCE(u.name, r.technician, '')), lower(?)) > 0)
      GROUP BY COALESCE(u.id, 0), COALESCE(u.name, NULLIF(TRIM(r.technician), ''), 'Unassigned')
      ORDER BY total DESC, technician COLLATE NOCASE
      LIMIT 10
    `).all(from, from, until, until, technicianSearch, technicianSearch);
    const issueBreakdown = database.prepare(`
      SELECT MIN(issue) AS issue, COUNT(*) AS total
      FROM repair_tickets
      WHERE (? IS NULL OR received_at >= ?) AND (? IS NULL OR received_at < ?)
        AND (? IS NULL OR instr(lower(issue), lower(?)) > 0)
      GROUP BY lower(trim(issue))
      ORDER BY total DESC, lower(trim(issue))
      LIMIT 10
    `).all(from, from, until, until, issueSearch, issueSearch);
    const now = new Date().toISOString();
    const backlogCounts = database.prepare(`
      SELECT COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN julianday(?) - julianday(received_at) > 7 THEN 1 ELSE 0 END), 0) AS over7Days,
        COALESCE(SUM(CASE WHEN julianday(?) - julianday(received_at) > 14 THEN 1 ELSE 0 END), 0) AS over14Days
      FROM repair_tickets
      WHERE status IN ('Received', 'In Progress')
    `).get(now, now);
    const backlogTickets = database.prepare(`
      SELECT r.id, r.ticket, r.student, r.computer, r.status, r.received_at AS receivedAt,
        COALESCE(u.name, NULLIF(TRIM(r.technician), ''), 'Unassigned') AS technician,
        MAX(0, CAST(julianday(?) - julianday(r.received_at) AS INTEGER)) AS ageDays
      FROM repair_tickets r
      LEFT JOIN users u ON u.id = r.technician_user_id
      WHERE r.status IN ('Received', 'In Progress')
        AND (? IS NULL OR instr(lower(r.ticket), lower(?)) > 0
          OR instr(lower(r.student), lower(?)) > 0
          OR instr(lower(r.computer), lower(?)) > 0
          OR instr(lower(COALESCE(u.name, r.technician, '')), lower(?)) > 0)
      ORDER BY r.received_at, r.id
      LIMIT 10
    `).all(now, backlogSearch, backlogSearch, backlogSearch, backlogSearch, backlogSearch);
    return {
      ...institutions,
      repairs,
      customerAccounts: customerAccounts.registered,
      activeCustomerAccounts: customerAccounts.active,
      facultyBreakdown,
      departmentBreakdown,
      mostRepairedStudents,
      mostRepairedComputers,
      monthlyRepairTrend,
      repairCategories,
      technicianBreakdown,
      issueBreakdown,
      backlog: {
        total: backlogCounts.total,
        over7Days: backlogCounts.over7Days,
        over14Days: backlogCounts.over14Days,
        underOrEqual7Days: backlogCounts.total - backlogCounts.over7Days,
        between7And14Days: backlogCounts.over7Days - backlogCounts.over14Days,
        oldestTickets: backlogTickets
      }
    };
  }

  function listRecentComputers(limit = 4) {
    const boundedLimit = Math.min(Math.max(Number(limit) || 4, 1), 100);
    return database.prepare(`
      SELECT c.id, c.student_id AS studentId, s.full_name AS studentName,
        c.computer_type AS computerType, c.brand, c.color
      FROM computers c JOIN students s ON s.id = c.student_id
      ORDER BY c.id DESC LIMIT ?
    `).all(boundedLimit);
  }

  function listRepairStudents(search = "") {
    const query = typeof search === "string" ? search.trim() : "";
    if (query) {
      const term = `%${query}%`;
      return database.prepare(`
        SELECT s.id, s.full_name AS fullName, s.student_id AS studentId,
          s.phone, f.name AS faculty, d.name AS department
        FROM students s
        JOIN faculties f ON f.id = s.faculty_id
        JOIN departments d ON d.id = s.department_id
        WHERE s.full_name LIKE ? OR s.student_id LIKE ? OR s.phone LIKE ?
        ORDER BY s.full_name, s.id
        LIMIT 20
      `).all(term, term, term);
    }
    return database.prepare(`
      SELECT s.id, s.full_name AS fullName, f.name AS faculty, d.name AS department
      FROM students s
      JOIN faculties f ON f.id = s.faculty_id
      JOIN departments d ON d.id = s.department_id
      ORDER BY s.full_name, s.id
    `).all();
  }

  function saveStudent(input, idInput = null) {
    const current = idInput === null ? null : studentById.get(validateId(idInput, "Student"));
    if (idInput !== null && !current) throw notFound("Student was not found.");
    const studentId = validateText(input?.studentId, "Student ID", 80);
    const fullName = validateText(input?.fullName, "Full name", 160);
    const facultyId = validateId(input?.facultyId, "Faculty");
    const departmentId = validateId(input?.departmentId, "Department");
    const phone = validateText(input?.phone, "Phone number", 40);
    const semester = validateText(input?.semester, "Semester", 80);
    validateStudentOrganization(facultyId, departmentId, current);
    try {
      if (current) {
        database.prepare(`
          UPDATE students SET student_id = ?, full_name = ?, faculty_id = ?,
            department_id = ?, phone = ?, semester = ?
          WHERE id = ?
        `).run(studentId, fullName, facultyId, departmentId, phone, semester, current.id);
        return database.prepare(`${studentSelect} WHERE s.id = ?`).get(current.id);
      }
      const result = database.prepare(`
        INSERT INTO students
          (student_id, full_name, faculty_id, department_id, phone, semester, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(studentId, fullName, facultyId, departmentId, phone, semester, new Date().toISOString());
      return database.prepare(`${studentSelect} WHERE s.id = ?`).get(result.lastInsertRowid);
    } catch (error) {
      duplicateError(error, "A student with this Student ID already exists.");
    }
  }

  function deleteStudent(id) {
    return deleteRecord(deleteStudentRecord, id, "Student", "Student was not found.",
      "Cannot delete this student while computers or repair tickets are linked to them. Delete those records first.");
  }

  function listComputers(search = "") {
    const query = typeof search === "string" ? search.trim() : "";
    const select = `
      SELECT c.id, c.student_id AS studentId, s.student_id AS studentNumber,
        s.full_name AS studentName, c.computer_type AS computerType,
        c.brand, c.color, c.tracking_code_hash IS NOT NULL AS trackingCodeIssued
      FROM computers c JOIN students s ON s.id = c.student_id
    `;
    const computers = query
      ? database.prepare(`${select}
        WHERE c.computer_type LIKE ? OR c.brand LIKE ? OR c.color LIKE ?
          OR s.student_id LIKE ? OR s.full_name LIKE ?
        ORDER BY c.id DESC
      `).all(...Array(5).fill(`%${query}%`))
      : database.prepare(`${select} ORDER BY c.id DESC`).all();
    return computers.map(computer => ({
      ...computer,
      trackingCodeIssued: Boolean(computer.trackingCodeIssued)
    }));
  }

  function insertComputer(studentId, computerType, brand, color) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const trackingCode = createTrackingCode();
      const result = database.prepare(`
        INSERT INTO computers (student_id, computer_type, brand, color, created_at, tracking_code_hash)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (tracking_code_hash) DO NOTHING
      `).run(studentId, computerType, brand, color, new Date().toISOString(), trackingCodeHash(trackingCode));
      if (result.changes === 0) continue;
      const computer = listComputers().find(row => row.id === Number(result.lastInsertRowid));
      return { ...computer, trackingCode };
    }
    throw inputError("Could not issue a unique tracking code. Please try again.", 409);
  }

  function getCustomerComputer(code) {
    const codeHash = trackingCodeHash(code);
    if (!codeHash) return null;
    return database.prepare(`
      SELECT c.id, c.computer_type AS computerType, c.brand, c.color,
        s.full_name AS studentName, f.name AS faculty, d.name AS department
      FROM computers c
      JOIN students s ON s.id = c.student_id
      JOIN faculties f ON f.id = s.faculty_id
      JOIN departments d ON d.id = s.department_id
      WHERE c.tracking_code_hash = ?
    `).get(codeHash) || null;
  }

  function issueComputerTrackingId(idInput) {
    const computerId = validateId(idInput, "Computer");
    if (!computerById.get(computerId)) throw notFound("Computer was not found.");
    for (let attempt = 0; attempt < 10; attempt++) {
      const trackingCode = createTrackingCode();
      try {
        const result = database.prepare("UPDATE computers SET tracking_code_hash = ? WHERE id = ?")
          .run(trackingCodeHash(trackingCode), computerId);
        if (result.changes === 0) throw notFound("Computer was not found.");
        return {
          computer: listComputers().find(computer => computer.id === computerId),
          trackingCode
        };
      } catch (error) {
        if (error.code !== "SQLITE_CONSTRAINT_UNIQUE"
          || !error.message.includes("computers.tracking_code_hash")) throw error;
      }
    }
    throw inputError("Could not issue a unique tracking code. Please try again.", 409);
  }

  function saveComputer(input, idInput = null) {
    const current = idInput === null ? null : computerById.get(validateId(idInput, "Computer"));
    if (idInput !== null && !current) throw notFound("Computer was not found.");
    const studentId = validateId(input?.studentId, "Student");
    if (!studentById.get(studentId)) throw inputError("Choose an existing student.");
    const computerType = validateText(input?.computerType, "Computer type", 80);
    const brand = validateText(input?.brand, "Brand", 100);
    const color = validateText(input?.color, "Color", 60);
    if (current) {
      database.prepare(`
        UPDATE computers SET student_id = ?, computer_type = ?, brand = ?, color = ?
        WHERE id = ?
      `).run(studentId, computerType, brand, color, current.id);
      return listComputers().find(row => row.id === current.id);
    }
    return insertComputer(studentId, computerType, brand, color);
  }

  function deleteComputer(id) {
    return deleteRecord(deleteComputerRecord, id, "Computer", "Computer was not found.",
      "Cannot delete this computer while repair tickets are linked to it. Delete those tickets first.");
  }

  function registerComputer(input) {
    const studentInput = input?.student;
    const computerInput = input?.computer;
    const studentId = validateText(studentInput?.studentId, "Student ID", 80);
    const fullName = validateText(studentInput?.fullName, "Full name", 160);
    const phone = validateText(studentInput?.phone, "Phone number", 40);
    const semester = validateText(studentInput?.semester, "Semester", 80);
    const computerType = validateText(computerInput?.computerType, "Computer type", 80);
    const brand = validateText(computerInput?.brand, "Brand", 100);
    const color = validateText(computerInput?.color, "Color", 60);
    const findStudentByStudentId = database.prepare("SELECT * FROM students WHERE student_id = ? COLLATE NOCASE");
    const insert = database.transaction(() => {
      const facultyId = resolveRegistrationFaculty(studentInput);
      const departmentId = resolveRegistrationDepartment(facultyId, studentInput);
      const current = findStudentByStudentId.get(studentId);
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
        validateStudentOrganization(facultyId, departmentId, current);
        studentRecordId = current.id;
      } else {
        validateStudentOrganization(facultyId, departmentId);
        const studentResult = database.prepare(`
          INSERT INTO students
            (student_id, full_name, faculty_id, department_id, phone, semester, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(studentId, fullName, facultyId, departmentId, phone, semester, new Date().toISOString());
        studentRecordId = Number(studentResult.lastInsertRowid);
        createdStudent = true;
      }

      const computer = insertComputer(studentRecordId, computerType, brand, color);
      const student = database.prepare(`${studentSelect} WHERE s.id = ?`).get(studentRecordId);
      return { student, computer, createdStudent };
    });
    try {
      return insert();
    } catch (error) {
      duplicateError(error, "A student with this Student ID already exists.");
    }
  }

  return {
    listFaculties,
    getSummary,
    getReportData,
    listRecentComputers,
    createFaculty,
    updateFaculty,
    deleteFaculty,
    createDepartment,
    updateDepartment,
    deleteDepartment,
    listStudents,
    listRepairStudents,
    createStudent: input => saveStudent(input),
    updateStudent: (id, input) => saveStudent(input, id),
    deleteStudent,
    listComputers,
    issueComputerTrackingId,
    getCustomerComputer,
    registerComputer,
    createComputer: input => saveComputer(input),
    updateComputer: (id, input) => saveComputer(input, id),
    deleteComputer
  };
}
