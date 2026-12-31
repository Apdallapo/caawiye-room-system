import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { createInstitutionRepository } from "./institutionRepository.js";
import { createRepairRepository } from "./repairRepository.js";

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
  const repair = repairs.createFromRecords({
    studentRecordId: student.id,
    computerRecordId: computer.id,
    category: "Hardware",
    issue: "Broken keyboard",
    description: "Several keys do not respond.",
    accessories: [{ type: "Bag", color: "Black" }]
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
