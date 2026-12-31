import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { createAuthRepository, hashPassword, verifyPassword } from "./authRepository.js";
import { createInstitutionRepository } from "./institutionRepository.js";

function createTestRepository(t) {
  const database = new Database(":memory:");
  t.after(() => database.close());
  createInstitutionRepository(database);
  return createAuthRepository(database);
}

test("passwords are salted and verify only against their matching secret", async () => {
  const firstHash = await hashPassword("correct horse battery staple");
  const secondHash = await hashPassword("correct horse battery staple");

  assert.notEqual(firstHash, secondHash);
  assert.equal(await verifyPassword("correct horse battery staple", firstHash), true);
  assert.equal(await verifyPassword("incorrect password", firstHash), false);
});

test("initial setup creates one admin and cannot be repeated", async t => {
  const repository = createTestRepository(t);
  await assert.rejects(
    repository.createFirstAdmin({ name: "First Admin", email: "admin@example.test", password: "short" }),
    /Password must be between 12 and 128 characters/
  );
  const admin = await repository.createFirstAdmin({
    name: "First Admin",
    email: "ADMIN@example.test",
    password: "a-strong-password-123"
  });

  assert.equal(admin.role, "admin");
  assert.equal(admin.email, "admin@example.test");
  assert.equal(repository.setupRequired(), false);
  await assert.rejects(
    repository.createFirstAdmin({ name: "Second Admin", email: "second@example.test", password: "another-strong-password" }),
    { statusCode: 409 }
  );
  assert.equal(repository.list().length, 1);
});

test("authentication is case-insensitive and user creation enforces role and uniqueness", async t => {
  const repository = createTestRepository(t);
  await repository.createFirstAdmin({
    name: "First Admin",
    email: "admin@example.test",
    password: "a-strong-password-123"
  });
  const technician = await repository.createUser({
    name: "Tech User",
    email: "tech@example.test",
    password: "technician-password-123",
    role: "technician"
  });

  assert.equal((await repository.authenticate("TECH@example.test", "technician-password-123")).id, technician.id);
  assert.deepEqual(repository.listTechnicians(), [{ id: technician.id, name: "Tech User" }]);
  assert.equal(await repository.authenticate("tech@example.test", "wrong-password"), null);
  await assert.rejects(
    repository.createUser({ name: "Other", email: "TECH@example.test", password: "another-password-123", role: "viewer" }),
    { statusCode: 409 }
  );
  const secondAdmin = await repository.createUser({
    name: "Second Super Admin",
    email: "admin2@example.test",
    password: "another-password-123",
    role: "admin"
  });
  assert.equal(secondAdmin.role, "admin");
  await assert.rejects(
    repository.createUser({ name: "Third Admin", email: "admin3@example.test", password: "another-password-123", role: "admin" }),
    { statusCode: 409 }
  );
});

test("customer accounts use usernames and four-digit PINs and authenticate separately", async t => {
  const repository = createTestRepository(t);
  await repository.createFirstAdmin({
    name: "First Admin",
    email: "admin@example.test",
    password: "a-strong-password-123"
  });

  for (const username of ["ab", "customer name"]) {
    await assert.rejects(
      repository.createCustomerAccount({ username, password: "1234" }),
      /Username must be between 3 and 254 characters and contain no spaces/
    );
  }
  for (const pin of ["123", "12345", "12a4"]) {
    await assert.rejects(
      repository.createCustomerAccount({ username: "customer", password: pin }),
      /Customer PIN must be exactly four numeric digits/
    );
  }
  const customer = await repository.createCustomerAccount({
    username: "Customer.One",
    password: "1234"
  });

  assert.equal(customer.role, "customer");
  assert.equal(customer.username, "customer.one");
  assert.equal((await repository.authenticateCustomer("CUSTOMER.ONE", "1234")).id, customer.id);
  assert.equal(await repository.authenticateCustomer("customer.one", "1235"), null);
  assert.equal(await repository.authenticate("customer.one", "1234"), null);
});

test("customer accounts can be assigned to one student each", async t => {
  const database = new Database(":memory:");
  t.after(() => database.close());
  const institution = createInstitutionRepository(database);
  const repository = createAuthRepository(database);
  const admin = await repository.createFirstAdmin({
    name: "First Admin",
    email: "admin@example.test",
    password: "a-strong-password-123"
  });
  const faculty = institution.createFaculty({ name: "Engineering" });
  const department = institution.createDepartment({ facultyId: faculty.id, name: "Computing" });
  const student = institution.createStudent({
    studentId: "CUST-001",
    fullName: "Student One",
    facultyId: faculty.id,
    departmentId: department.id,
    phone: "555-0100",
    semester: "Semester 1"
  });
  const customer = await repository.createCustomerAccount({
    name: "Student One Parent",
    username: "student.one",
    password: "1234",
    studentRecordId: student.id
  });
  assert.equal(customer.studentRecordId, student.id);
  assert.equal(customer.username, "student.one");
  assert.equal(repository.listAccounts().find(account =>
    account.id === customer.id && account.accountType === "customer").studentName, student.fullName);
  await assert.rejects(repository.createCustomerAccount({
    username: "second.customer",
    password: "1235",
    studentRecordId: student.id
  }), { statusCode: 409 });
  await repository.updateCustomerAccount(customer.id, {
    name: "Student One Parent",
    username: "student.parent",
    studentRecordId: "",
    active: true
  });
  assert.equal(repository.getCustomerById(customer.id).studentRecordId, null);
  assert.equal(admin.role, "admin");
});

test("administrators can manage staff and customer accounts without losing the last active admin", async t => {
  const repository = createTestRepository(t);
  const admin = await repository.createFirstAdmin({
    name: "First Admin",
    email: "admin@example.test",
    password: "a-strong-password-123"
  });
  const otherAdmin = await repository.createUser({
    name: "Second Admin",
    email: "admin2@example.test",
    password: "another-strong-password",
    role: "admin"
  });
  const technician = await repository.createUser({
    name: "Tech User",
    email: "tech@example.test",
    password: "technician-password-123",
    role: "technician"
  });
  const customer = await repository.createCustomerAccount({
    name: "Customer",
    username: "customer.one",
    password: "1234"
  });

  assert.deepEqual(repository.listAccounts().map(account => account.accountType).sort(), ["customer", "staff", "staff", "staff"]);
  const updatedTechnician = await repository.updateUser(technician.id, {
    name: "Updated Tech",
    email: "updated-tech@example.test",
    role: "viewer",
    active: false,
    password: "updated-technician-password"
  }, admin.id);
  assert.equal(updatedTechnician.role, "viewer");
  assert.equal(updatedTechnician.active, false);
  assert.equal(await repository.authenticate("updated-tech@example.test", "updated-technician-password"), null);

  const updatedCustomer = await repository.updateCustomerAccount(customer.id, {
    name: "Updated Customer",
    username: "updated-customer",
    active: true,
    password: "4321"
  });
  assert.equal(updatedCustomer.role, "customer");
  assert.equal((await repository.authenticateCustomer("updated-customer", "4321")).id, customer.id);
  assert.equal((await repository.updateUser(otherAdmin.id, {
    name: "Second Admin",
    email: "admin2@example.test",
    role: "viewer",
    active: true
  }, admin.id)).role, "viewer");

  assert.throws(() => repository.deleteUser(admin.id, admin.id), { statusCode: 409 });
  await assert.rejects(repository.updateUser(admin.id, {
    name: "First Admin",
    email: "admin@example.test",
    role: "viewer",
    active: true
  }, otherAdmin.id), { statusCode: 409 });
  assert.deepEqual(repository.deleteUser(otherAdmin.id, admin.id), { deleted: true, id: otherAdmin.id });
  assert.deepEqual(repository.deleteCustomerAccount(customer.id), { deleted: true, id: customer.id });
  assert.equal(repository.listAccounts().some(account => account.id === customer.id && account.accountType === "customer"), false);
});
