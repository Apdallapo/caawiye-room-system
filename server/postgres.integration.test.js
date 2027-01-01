import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { createApp } from "./app.js";
import { createPostgresDatabase } from "./postgresDatabase.js";
import { runPostgresMigrations } from "./runMigrations.js";

const enabled = Boolean(
  process.env.TEST_DATABASE_URL
  && process.env.CAAWIYE_RUN_POSTGRES_TESTS === "1"
);
const { Pool } = pg;

function sessionCookie(response) {
  const cookie = response.headers.getSetCookie()
    .find(value => value.startsWith("caawiye.sid="));
  assert.ok(cookie, "expected a session cookie");
  return cookie.split(";", 1)[0];
}

async function send(base, path, { method = "GET", cookie, body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test("PostgreSQL migrations, API roles, records, transactions and sessions", {
  skip: !enabled
}, async t => {
  const adminPool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
  const schema = `caawiye_test_${randomBytes(8).toString("hex")}`;
  await adminPool.query(`CREATE SCHEMA "${schema}"`);
  const database = createPostgresDatabase(process.env.TEST_DATABASE_URL, {
    options: `-c search_path=${schema}`
  });
  let server;
  let sessionStore;

  t.after(async () => {
    if (server) {
      await new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      });
    }
    sessionStore?.close();
    await database.close();
    await adminPool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await adminPool.end();
  });

  await runPostgresMigrations(database);
  await runPostgresMigrations(database);
  const app = createApp(database, {
    sessionSecret: "postgres-integration-test-secret-123456789"
  });
  sessionStore = app.locals.sessionStore;
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const setup = await send(base, "/auth/setup", {
    method: "POST",
    body: { name: "Test Admin", email: "admin@example.test", phone: "+252 61 555 0001", password: "postgres-admin-password-123" }
  });
  assert.equal(setup.status, 201);
  const adminCookie = sessionCookie(setup);
  const adminAccount = (await send(base, "/users", { cookie: adminCookie }).then(response => response.json()))
    .find(account => account.role === "admin");
  assert.equal(adminAccount.phone, "+252 61 555 0001");
  const technician = await send(base, "/users", {
    method: "POST",
    cookie: adminCookie,
    body: {
      name: "Integration Technician",
      email: "technician@example.test",
      phone: "+252 61 555 0101",
      password: "postgres-technician-password-123",
      role: "technician"
    }
  }).then(response => response.json());

  const faculty = await send(base, "/faculties", {
    method: "POST",
    cookie: adminCookie,
    body: { name: "Test Faculty" }
  }).then(response => response.json());
  const department = await send(base, "/departments", {
    method: "POST",
    cookie: adminCookie,
    body: { facultyId: faculty.id, name: "Test Department" }
  }).then(response => response.json());

  const failedIntake = await send(base, "/repair-intakes", {
    method: "POST",
    cookie: adminCookie,
    body: {
      student: {
        studentId: "PG-ROLLBACK-1",
        fullName: "Rollback Student",
        facultyId: faculty.id,
        departmentId: department.id,
        phone: "000",
        semester: "1"
      },
      computer: { computerType: "Laptop", brand: "Example", color: "Black" },
      repair: { category: "Hardware", issue: "", description: "Must roll back." }
    }
  });
  assert.equal(failedIntake.status, 400);
  assert.equal((await send(base, "/students", { cookie: adminCookie })
    .then(response => response.json())).length, 0);

  const registration = await send(base, "/computer-registrations", {
    method: "POST",
    cookie: adminCookie,
    body: {
      student: {
        studentId: "PG-TEST-1",
        fullName: "Test Student",
        facultyId: faculty.id,
        departmentId: department.id,
        phone: "000",
        semester: "1"
      },
      computer: { computerType: "Laptop", brand: "Example", color: "Black" }
    }
  }).then(response => response.json());
  assert.equal(registration.createdStudent, true);
  assert.match(registration.trackingCode, /^\d{4}$/);

  const repair = await send(base, "/repairs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      studentRecordId: registration.student.id,
      computerRecordId: registration.computer.id,
      category: "Hardware",
      issue: "Screen issue",
      description: "Integration test repair.",
      accessories: [{ type: "Charger", color: "Black" }]
    }
  }).then(response => response.json());
  assert.equal(repair.ticket, `CR-${new Date().getUTCFullYear()}-0001`);
  assert.equal(repair.accessories.length, 1);
  const reassignedRepair = await send(base, `/repairs/${repair.ticket}/assignee`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { technicianUserId: technician.id }
  }).then(response => response.json());
  assert.equal(reassignedRepair.technician, "Integration Technician");
  assert.equal(reassignedRepair.technicianPhone, "+252 61 555 0101");

  const concurrentRepairs = await Promise.all([1, 2].map(index => send(base, "/repairs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      studentRecordId: registration.student.id,
      computerRecordId: registration.computer.id,
      category: "Software",
      issue: `Concurrent issue ${index}`,
      description: "Verifies ticket numbering serialization."
    }
  }).then(response => response.json())));
  assert.equal(new Set(concurrentRepairs.map(item => item.ticket)).size, 2);

  assert.equal((await send(base, `/repairs/${repair.ticket}/status`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "In Progress" }
  })).status, 200);
  assert.equal((await send(base, `/repairs/${repair.ticket}/status`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "Completed" }
  })).status, 200);

  const customer = await send(base, "/customer-auth/signup", {
    method: "POST",
    body: { username: "test-customer", password: "1234" }
  });
  assert.equal(customer.status, 201);
  const customerCookie = sessionCookie(customer);
  const tracking = await send(base, "/customer/tracking", {
    method: "POST",
    cookie: customerCookie,
    body: { code: registration.trackingCode }
  });
  assert.equal(tracking.status, 200);
  const trackingResult = await tracking.json();
  assert.equal(trackingResult.computer.brand, "Example");
  assert.ok(trackingResult.repair);
  assert.equal(trackingResult.repair.technician, "Test Admin");
  assert.equal(trackingResult.repair.technicianPhone, "+252 61 555 0001");
  const completedRepair = await send(base, `/repairs/${repair.ticket}`, {
    cookie: adminCookie
  }).then(response => response.json());
  assert.equal(completedRepair.status, "Completed");
  assert.equal((await send(base, "/users", { cookie: customerCookie })).status, 403);

  assert.equal((await send(base, "/auth/logout", {
    method: "POST",
    cookie: customerCookie
  })).status, 200);
  assert.equal((await send(base, "/customer/tracking", {
    method: "POST",
    cookie: customerCookie,
    body: { code: registration.trackingCode }
  })).status, 401);
});
