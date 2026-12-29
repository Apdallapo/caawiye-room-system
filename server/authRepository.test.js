import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { createAuthRepository, hashPassword, verifyPassword } from "./authRepository.js";

function createTestRepository(t) {
  const database = new Database(":memory:");
  t.after(() => database.close());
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

test("customer accounts require a six-digit PIN and authenticate separately", async t => {
  const repository = createTestRepository(t);
  await repository.createFirstAdmin({
    name: "First Admin",
    email: "admin@example.test",
    password: "a-strong-password-123"
  });

  for (const password of ["12345", "1234567", "12a456"]) {
    await assert.rejects(
      repository.createCustomerAccount({ name: "Customer", email: "customer@example.test", password }),
      /Customer PIN must be exactly six numeric digits/
    );
  }
  const customer = await repository.createCustomerAccount({
    name: "Customer",
    email: "customer@example.test",
    password: "123456"
  });

  assert.equal(customer.role, "customer");
  assert.equal((await repository.authenticateCustomer("CUSTOMER@example.test", "123456")).id, customer.id);
  assert.equal(await repository.authenticateCustomer("customer@example.test", "12345"), null);
  assert.equal(await repository.authenticate("customer@example.test", "123456"), null);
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
    email: "customer@example.test",
    password: "123456"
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
    email: "updated-customer@example.test",
    active: true,
    password: "654321"
  });
  assert.equal(updatedCustomer.role, "customer");
  assert.equal((await repository.authenticateCustomer("updated-customer@example.test", "654321")).id, customer.id);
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
