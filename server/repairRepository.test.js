import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { createRepairRepository, removeFixtureRepairs } from "./repairRepository.js";
import { initialRepairs } from "../src/repairFixtures.js";

const newRepair = {
  student: "Demo Student",
  faculty: "Engineering",
  computer: "SNU-LT-1042",
  category: "Hardware",
  issue: "Broken keyboard",
  description: "Several keys do not respond.",
  technicianUserId: 1
};

function createTestRepository(t) {
  const database = new Database(":memory:");
  t.after(() => database.close());
  const repository = createRepairRepository(database);
  database.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, created_at)
    VALUES ('Repair Admin', 'repair-admin@example.test', '+252 61 555 0001', 'test-hash', 'admin', '2026-12-28')
  `).run();
  return repository;
}

test("creating a repair generates its number and initial history in SQLite", t => {
  const repository = createTestRepository(t);
  const now = new Date("2026-12-28T10:00:00.000Z");

  const repair = repository.create(newRepair, now);
  const fetched = repository.get(repair.ticket);

  assert.equal(repair.ticket, "CR-2026-0001");
  assert.equal(fetched.issue, "Broken keyboard");
  assert.equal(fetched.status, "Received");
  assert.deepEqual(fetched.accessories, []);
  assert.deepEqual(fetched.statusHistory, [{
    status: "Received",
    changedAt: now.toISOString(),
    note: "Ticket received."
  }]);
});

test("status updates and history are committed together", t => {
  const repository = createTestRepository(t);
  const received = repository.create(newRepair, new Date("2026-12-28T10:00:00.000Z"));
  const updatedAt = new Date("2026-12-28T11:00:00.000Z");

  const updated = repository.changeStatus(received.ticket, "In Progress", "Assigned.", updatedAt);

  assert.equal(updated.status, "In Progress");
  assert.equal(updated.updatedAt, updatedAt.toISOString());
  assert.equal(updated.statusHistory.length, 2);
  assert.equal(updated.statusHistory[1].note, "Assigned.");
});

test("tickets and status history persist after reopening the SQLite database", t => {
  const directory = mkdtempSync(join(tmpdir(), "repair-ticket-db-"));
  const databasePath = join(directory, "tickets.sqlite");
  let database = new Database(databasePath);
  t.after(() => {
    if (database.open) database.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let repository = createRepairRepository(database);
  database.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, created_at)
    VALUES ('Repair Admin', 'repair-admin@example.test', '+252 61 555 0001', 'test-hash', 'admin', '2026-12-28')
  `).run();
  const created = repository.create({
    ...newRepair,
    accessories: [
      { type: "Laptop bag", color: "Black" },
      { type: "Charger", color: "White" },
      { type: "Mouse", color: "" },
      { type: "Other: USB-C hub", color: "" }
    ]
  }, new Date("2026-12-28T10:00:00.000Z"));
  repository.changeStatus(created.ticket, "In Progress", "Assigned.", new Date("2026-12-28T11:00:00.000Z"));
  database.close();

  database = new Database(databasePath);
  repository = createRepairRepository(database);
  const restored = repository.get(created.ticket);

  assert.equal(restored.status, "In Progress");
  assert.equal(restored.statusHistory.length, 2);
  assert.equal(restored.statusHistory[1].note, "Assigned.");
  assert.deepEqual(restored.accessories, [
    { type: "Laptop bag", color: "Black" },
    { type: "Charger", color: "White" },
    { type: "Mouse", color: "" },
    { type: "Other: USB-C hub", color: "" }
  ]);
});

test("legacy repair tickets migrate relationships and preserve customer pickup outcomes", t => {
  const database = new Database(":memory:");
  t.after(() => database.close());
  database.exec(`
    CREATE TABLE repair_tickets (
      id INTEGER PRIMARY KEY,
      ticket TEXT NOT NULL UNIQUE,
      student TEXT NOT NULL,
      college TEXT NOT NULL,
      computer TEXT NOT NULL,
      category TEXT NOT NULL,
      issue TEXT NOT NULL,
      description TEXT NOT NULL,
      technician TEXT NOT NULL,
      status TEXT NOT NULL,
      received_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO repair_tickets VALUES
      (1, 'CR-2026-0001', 'Legacy Student', 'Legacy College', 'Legacy Computer',
       'Hardware', 'Old issue', 'Old description', 'Technician', 'Received',
       '2026-12-28T10:00:00.000Z', '2026-12-28T10:00:00.000Z'),
      (2, 'CR-2026-0002', 'Picked-up Student', 'Legacy Faculty', 'Legacy Computer 2',
       'Hardware', 'Old issue 2', 'Old description 2', 'Technician', 'Returned',
       '2026-12-28T10:00:00.000Z', '2026-12-28T13:00:00.000Z');
    CREATE TABLE repair_status_history (
      id INTEGER PRIMARY KEY,
      repair_id INTEGER NOT NULL REFERENCES repair_tickets(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      changed_at TEXT NOT NULL,
      note TEXT NOT NULL
    );
    INSERT INTO repair_status_history VALUES
      (1, 1, 'Received', '2026-12-28T10:00:00.000Z', 'Original record'),
      (2, 2, 'Received', '2026-12-28T10:00:00.000Z', 'Ticket received.'),
      (3, 2, 'In Progress', '2026-12-28T11:00:00.000Z', 'Assigned.'),
      (4, 2, 'Unrepairable', '2026-12-28T12:00:00.000Z', 'Could not be repaired.'),
      (5, 2, 'Returned', '2026-12-28T13:00:00.000Z', 'Handed to customer.');
  `);

  const repository = createRepairRepository(database);
  const restored = repository.get("CR-2026-0001");
  const pickedUp = repository.get("CR-2026-0002");

  assert.equal(restored.student, "Legacy Student");
  assert.equal(restored.faculty, "Legacy College");
  assert.equal(restored.computer, "Legacy Computer");
  assert.equal(restored.studentRecordId, null);
  assert.equal(restored.computerRecordId, null);
  assert.equal(restored.technicianUserId, null);
  assert.equal(restored.statusHistory[0].note, "Original record");
  const staffId = database.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, created_at)
    VALUES ('Legacy Assignee', 'legacy-assignee@example.test', '+252 61 555 0042', 'test-hash', 'technician', '2026-12-28')
  `).run().lastInsertRowid;
  const assignedLegacy = repository.assign(restored.ticket, staffId);
  assert.equal(assignedLegacy.technicianUserId, staffId);
  assert.equal(assignedLegacy.technician, "Legacy Assignee");
  assert.equal(assignedLegacy.technicianPhone, "+252 61 555 0042");
  assert.equal(pickedUp.status, "Unrepairable");
  assert.equal(pickedUp.returnedAt, "2026-12-28T13:00:00.000Z");
  assert.deepEqual(pickedUp.statusHistory.map(entry => entry.status), ["Received", "In Progress", "Unrepairable"]);
});

test("demo cleanup removes only matching fixtures and preserves real tickets", t => {
  const database = new Database(":memory:");
  t.after(() => database.close());
  const repository = createRepairRepository(database, initialRepairs);
  database.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, created_at)
    VALUES ('Repair Admin', 'repair-admin@example.test', '+252 61 555 0001', 'test-hash', 'admin', '2026-12-28')
  `).run();
  const realRepair = repository.create({
    ...newRepair,
    student: "Actual Student",
    faculty: "Actual Faculty",
    computer: "Computer Example"
  });

  assert.equal(removeFixtureRepairs(database, initialRepairs), initialRepairs.length);
  assert.equal(repository.list().length, 1);
  assert.equal(repository.get(realRepair.ticket).student, "Actual Student");
});

test("invalid status transitions and invalid repair input are rejected", t => {
  const repository = createTestRepository(t);
  const received = repository.create(newRepair);

  assert.throws(() => repository.changeStatus(received.ticket, "Returned"), {
    message: /Cannot transition/,
    statusCode: 409
  });
  assert.throws(() => repository.create({ ...newRepair, issue: " " }), /Issue summary is required/);
  assert.throws(() => repository.create({ ...newRepair, category: "Other" }), /Category is not supported/);
  assert.throws(() => repository.create({ ...newRepair, technicianUserId: null }), /Assign this repair to an administrator or technician/);
  assert.throws(() => repository.create({
    ...newRepair,
    accessories: [{ type: "Charger" }]
  }), /Accessory 1 color must be text/);
});

test("customer pickup is separate from outcome and only allowed after repair is done", t => {
  const repository = createTestRepository(t);
  const received = repository.create(newRepair, new Date("2026-12-28T10:00:00.000Z"));

  assert.throws(() => repository.markReturned(received.ticket), { statusCode: 409 });
  repository.changeStatus(received.ticket, "In Progress");
  assert.throws(() => repository.markReturned(received.ticket), { statusCode: 409 });
  repository.changeStatus(received.ticket, "Completed");

  const pickedUp = repository.markReturned(received.ticket, new Date("2026-12-28T13:00:00.000Z"));
  assert.equal(pickedUp.status, "Completed");
  assert.equal(pickedUp.returnedAt, "2026-12-28T13:00:00.000Z");
  assert.deepEqual(pickedUp.statusHistory.map(entry => entry.status), ["Received", "In Progress", "Completed"]);
  assert.throws(() => repository.markReturned(received.ticket), { statusCode: 409 });

  const unrepairable = repository.create({ ...newRepair, issue: "Damaged motherboard" });
  repository.changeStatus(unrepairable.ticket, "In Progress");
  repository.changeStatus(unrepairable.ticket, "Unrepairable");
  assert.equal(repository.markReturned(unrepairable.ticket).status, "Unrepairable");

  const summary = repository.getSummary();
  assert.equal(summary.completed, 1);
  assert.equal(summary.unrepairable, 1);
  assert.equal("returned" in summary, false);
});

test("missing tickets are reported rather than silently ignored", t => {
  const repository = createTestRepository(t);

  assert.equal(repository.get("CR-2099-9999"), null);
  assert.throws(() => repository.changeStatus("CR-2099-9999", "In Progress"), /was not found/);
});
