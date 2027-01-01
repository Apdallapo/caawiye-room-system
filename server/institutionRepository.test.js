import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { createInstitutionRepository } from "./institutionRepository.js";
import { createRepairRepository } from "./repairRepository.js";

function createTestAssignee(database) {
  return Number(database.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, created_at)
    VALUES ('Reports Admin', 'reports-admin@example.test', '+252 61 555 0001', 'test-hash', 'admin', '2026-12-28')
  `).run().lastInsertRowid);
}

test("existing computers can receive private tracking IDs without exposing the ID in listings", t => {
  const database = new Database(":memory:");
  t.after(() => database.close());
  database.exec(`
    CREATE TABLE colleges (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE departments (
      id INTEGER PRIMARY KEY,
      college_id INTEGER NOT NULL REFERENCES colleges(id),
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE students (
      id INTEGER PRIMARY KEY,
      student_id TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      college_id INTEGER NOT NULL REFERENCES colleges(id),
      department_id INTEGER NOT NULL REFERENCES departments(id),
      phone TEXT NOT NULL,
      semester TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE computers (
      id INTEGER PRIMARY KEY,
      student_id INTEGER NOT NULL REFERENCES students(id),
      computer_type TEXT NOT NULL,
      brand TEXT NOT NULL,
      color TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    INSERT INTO colleges VALUES (1, 'Engineering', 1, '2026-12-28T10:00:00.000Z');
    INSERT INTO departments VALUES (1, 1, 'Computer Science', 1, '2026-12-28T10:00:00.000Z');
    INSERT INTO students VALUES (1, 'SNU-1001', 'Amina Hassan', 1, 1, '+252 61 555 1001', 'Semester 1', '2026-12-28T10:00:00.000Z');
    INSERT INTO computers VALUES (1, 1, 'Laptop', 'Dell', 'Black', '2026-12-28T10:00:00.000Z');
  `);

  const institution = createInstitutionRepository(database);
  const faculty = institution.listFaculties()[0];
  assert.equal(faculty.name, "Engineering");
  assert.deepEqual(faculty.departments.map(department => department.facultyId), [1]);
  assert.equal(institution.listStudents()[0].faculty, "Engineering");
  assert.equal(institution.listStudents()[0].facultyId, 1);
  assert.equal(database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'colleges'").get(), undefined);
  assert.ok(database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'faculties'").get());

  const originalComputer = institution.listComputers()[0];
  assert.equal(originalComputer.trackingCodeIssued, false);

  const issued = institution.issueComputerTrackingId(originalComputer.id);
  assert.match(issued.trackingCode, /^\d{4}$/);
  assert.equal(issued.computer.trackingCodeIssued, true);
  assert.equal(institution.getCustomerComputer(issued.trackingCode).studentName, "Amina Hassan");
  assert.equal(institution.getCustomerComputer(issued.trackingCode.toLowerCase()).studentName, "Amina Hassan");

  const listedComputer = institution.listComputers()[0];
  assert.equal(JSON.stringify(listedComputer).includes(issued.trackingCode), false);
  const reissued = institution.issueComputerTrackingId(originalComputer.id);
  assert.equal(institution.getCustomerComputer(issued.trackingCode), null);
  assert.equal(institution.getCustomerComputer(reissued.trackingCode).computerType, "Laptop");

  const editedComputer = institution.updateComputer(originalComputer.id, {
    studentId: originalComputer.studentId,
    computerType: "Desktop",
    brand: "Campus Custom Brand",
    color: "Turquoise"
  });
  assert.equal(editedComputer.computerType, "Desktop");
  assert.equal(editedComputer.brand, "Campus Custom Brand");
  assert.equal(editedComputer.color, "Turquoise");
});

test("repair student searches match names, student IDs, and phone numbers with bounded results", t => {
  const database = new Database(":memory:");
  t.after(() => database.close());
  const institution = createInstitutionRepository(database);
  const faculty = institution.createFaculty({ name: "Engineering" });
  const department = institution.createDepartment({ facultyId: faculty.id, name: "Computer Science" });

  for (let index = 1; index <= 25; index++) {
    institution.createStudent({
      studentId: `LOOKUP-${String(index).padStart(2, "0")}`,
      fullName: `Search Candidate ${index}`,
      facultyId: faculty.id,
      departmentId: department.id,
      phone: `+252 61 555 ${String(index).padStart(4, "0")}`,
      semester: "Semester 1"
    });
  }

  assert.equal(institution.listRepairStudents("Search Candidate").length, 20);
  assert.equal(institution.listRepairStudents("LOOKUP-07")[0].fullName, "Search Candidate 7");
  const phoneSearch = institution.listRepairStudents("555 0007");
  assert.equal(phoneSearch.length, 1);
  assert.equal(phoneSearch[0].studentId, "LOOKUP-07");
  assert.equal(phoneSearch[0].faculty, "Engineering");
  assert.equal(phoneSearch[0].department, "Computer Science");
});

test("reports rank ten organizations, students, and computers and search beyond the visible rankings", t => {
  const database = new Database(":memory:");
  t.after(() => database.close());
  const institution = createInstitutionRepository(database);
  const repairs = createRepairRepository(database, []);
  const technicianUserId = createTestAssignee(database);
  const faculty = institution.createFaculty({ name: "Reports Faculty" });
  const department = institution.createDepartment({ facultyId: faculty.id, name: "Reports Department" });
  const createStudentComputer = (index, fullName, studentId, brand) => {
    const student = institution.createStudent({
      studentId,
      fullName,
      facultyId: faculty.id,
      departmentId: department.id,
      phone: `+252 61 555 ${String(index).padStart(4, "0")}`,
      semester: "Semester 1"
    });
    const computer = institution.createComputer({
      studentId: student.id,
      computerType: "Laptop",
      brand,
      color: "Black"
    });
    return { student, computer };
  };
  const createRepair = ({ student, computer }) => repairs.createFromRecords({
    studentRecordId: student.id,
    computerRecordId: computer.id,
    category: "Hardware",
    issue: "Report ranking test",
    description: "Test-only repair.",
    technicianUserId
  });

  const primary = createStudentComputer(1, "Primary Reports Student", "REPORT-PRIMARY", "Dell");
  const createdRepairs = [createRepair(primary), createRepair(primary)];
  for (let index = 0; index < 10; index++) {
    const suffix = String(index).padStart(2, "0");
    createdRepairs.push(createRepair(createStudentComputer(
      index + 2,
      `ZZZ Reports Student ${suffix}`,
      `REPORT-HIDDEN-${suffix}`,
      `Hidden Brand ${suffix}`
    )));
    const extraFaculty = institution.createFaculty({ name: `ZZZ Faculty ${suffix}` });
    institution.createDepartment({ facultyId: extraFaculty.id, name: `ZZZ Faculty Department ${suffix}` });
    institution.createDepartment({ facultyId: faculty.id, name: `ZZZ Department ${suffix}` });
  }
  const now = new Date();
  const updateRepair = database.prepare("UPDATE repair_tickets SET received_at = ?, status = ? WHERE ticket = ?");
  createdRepairs.forEach((repair, index) => {
    const ageDays = index === 0 || index === 3 ? 30 : index === 1 ? 10 : index === 2 ? 20 : 1;
    const receivedAt = new Date(now.getTime() - ageDays * 86400000).toISOString();
    const status = index === 0 ? "Completed" : index === 1 ? "In Progress" : index === 3 ? "Unrepairable" : "Received";
    updateRepair.run(receivedAt, status, repair.ticket);
  });

  const report = institution.getReportData({
    from: null, until: null,
    facultySearch: null, departmentSearch: null, studentSearch: null, computerSearch: null
  });
  assert.equal(report.facultyBreakdown.length, 10);
  assert.equal(report.facultyBreakdown[0].name, "Reports Faculty");
  assert.equal(report.facultyBreakdown.some(row => row.name === "ZZZ Faculty 09"), false);
  assert.equal(report.departmentBreakdown.length, 10);
  assert.equal(report.departmentBreakdown.some(row => row.name === "ZZZ Department 09"), false);
  assert.equal(report.mostRepairedStudents.length, 10);
  assert.equal(report.mostRepairedStudents[0].studentName, "Primary Reports Student");
  assert.equal(report.mostRepairedStudents.some(row => row.studentName === "ZZZ Reports Student 09"), false);
  assert.equal(report.mostRepairedComputers.length, 10);
  const hiddenComputerBrand = Array.from({ length: 10 }, (_, index) =>
    `Hidden Brand ${String(index).padStart(2, "0")}`
  ).find(brand => !report.mostRepairedComputers.some(row => row.brand === brand));
  assert.ok(hiddenComputerBrand);
  assert.equal(report.repairs.total, 12);
  assert.equal(report.repairs.completed, 1);
  assert.equal(report.repairs.progress, 1);
  assert.equal(report.repairs.unrepairable, 1);
  assert.equal(report.monthlyRepairTrend.reduce((sum, row) => sum + row.total, 0), 12);
  assert.ok(report.monthlyRepairTrend.length <= 12);
  assert.equal(report.repairCategories[0].category, "Hardware");
  assert.equal(report.repairCategories[0].total, 12);
  assert.equal(report.technicianBreakdown[0].technician, "Reports Admin");
  assert.equal(report.technicianBreakdown[0].total, 12);
  assert.equal(report.issueBreakdown[0].issue, "Report ranking test");
  assert.equal(report.issueBreakdown[0].total, 12);
  assert.equal(report.backlog.total, 10);
  assert.equal(report.backlog.over7Days, 2);
  assert.equal(report.backlog.over14Days, 1);
  assert.ok(report.backlog.oldestTickets[0].ageDays >= 20);

  const searched = institution.getReportData({
    from: null, until: null,
    facultySearch: "ZZZ Faculty 09",
    departmentSearch: "ZZZ Department 09",
    studentSearch: "REPORT-HIDDEN-09",
    computerSearch: hiddenComputerBrand,
    technicianSearch: null, issueSearch: null, backlogSearch: "No matching repair"
  });
  assert.equal(searched.facultyBreakdown[0].name, "ZZZ Faculty 09");
  assert.equal(searched.departmentBreakdown[0].name, "ZZZ Department 09");
  assert.equal(searched.mostRepairedStudents[0].studentName, "ZZZ Reports Student 09");
  assert.equal(searched.mostRepairedComputers[0].brand, hiddenComputerBrand);
  assert.equal(searched.backlog.oldestTickets.length, 0);
  const backlogSearch = institution.getReportData({
    from: null, until: null,
    facultySearch: null, departmentSearch: null, studentSearch: null, computerSearch: null,
    technicianSearch: null, issueSearch: null, backlogSearch: "Primary Reports Student"
  });
  assert.equal(backlogSearch.backlog.oldestTickets.length, 1);
  assert.equal(backlogSearch.backlog.oldestTickets[0].student, "Primary Reports Student");
});

test("deletion blocks linked records and succeeds after dependencies are removed", t => {
  const database = new Database(":memory:");
  t.after(() => database.close());
  const institution = createInstitutionRepository(database);
  const faculty = institution.createFaculty({ name: "Engineering" });
  const department = institution.createDepartment({ facultyId: faculty.id, name: "Computer Science" });
  const student = institution.createStudent({
    studentId: "SNU-1001",
    fullName: "Amina Hassan",
    facultyId: faculty.id,
    departmentId: department.id,
    phone: "+252 61 555 1001",
    semester: "Semester 1"
  });
  const computer = institution.createComputer({
    studentId: student.id,
    computerType: "Laptop",
    brand: "Dell",
    color: "Black"
  });
  const repairs = createRepairRepository(database);
  const technicianUserId = createTestAssignee(database);
  const repair = repairs.createFromRecords({
    studentRecordId: student.id,
    computerRecordId: computer.id,
    category: "Hardware",
    issue: "Broken keyboard",
    description: "Several keys do not respond.",
    accessories: [{ type: "Bag", color: "Black" }],
    technicianUserId
  });

  assert.throws(() => institution.deleteFaculty(faculty.id), { statusCode: 409 });
  assert.throws(() => institution.deleteDepartment(department.id), { statusCode: 409 });
  assert.throws(() => institution.deleteStudent(student.id), { statusCode: 409 });
  assert.throws(() => institution.deleteComputer(computer.id), { statusCode: 409 });

  assert.deepEqual(repairs.deleteRepair(repair.ticket), { deleted: true, ticket: repair.ticket });
  assert.equal(repairs.get(repair.ticket), null);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM repair_status_history").get().count, 0);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM repair_accessories").get().count, 0);
  assert.deepEqual(institution.deleteComputer(computer.id), { deleted: true });
  assert.deepEqual(institution.deleteStudent(student.id), { deleted: true });
  assert.deepEqual(institution.deleteDepartment(department.id), { deleted: true });
  assert.deepEqual(institution.deleteFaculty(faculty.id), { deleted: true });
});
