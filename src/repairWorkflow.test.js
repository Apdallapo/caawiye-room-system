import test from "node:test";
import assert from "node:assert/strict";
import { getAllowedStatusTransitions, transitionRepairStatus } from "./repairWorkflow.js";

test("repair status workflow only offers the next valid steps", () => {
  assert.deepEqual(getAllowedStatusTransitions("Received"), ["In Progress"]);
  assert.deepEqual(getAllowedStatusTransitions("In Progress"), ["Completed", "Unrepairable"]);
  assert.deepEqual(getAllowedStatusTransitions("Completed"), []);
  assert.deepEqual(getAllowedStatusTransitions("Returned"), []);
  assert.deepEqual(getAllowedStatusTransitions("Unrepairable"), []);
  assert.deepEqual(getAllowedStatusTransitions("Unknown"), []);
});

test("transition updates status and appends history without mutating the repair", () => {
  const repair = {
    ticket: "CR-2026-0047",
    status: "Received",
    updatedAt: "2026-12-28T08:00:00.000Z",
    statusHistory: [{ status: "Received", changedAt: "2026-12-28T08:00:00.000Z", note: "Ticket received." }]
  };
  const changedAt = "2026-12-28T09:00:00.000Z";

  const updated = transitionRepairStatus(repair, "In Progress", changedAt, "Assigned to technician.");

  assert.equal(updated.status, "In Progress");
  assert.equal(updated.updatedAt, changedAt);
  assert.equal(updated.statusHistory.length, 2);
  assert.equal(updated.statusHistory[1].note, "Assigned to technician.");
  assert.equal(repair.status, "Received");
  assert.equal(repair.statusHistory.length, 1);
});

test("transition rejects skipping workflow stages and keeps repair outcome separate from pickup", () => {
  assert.throws(
    () => transitionRepairStatus({ status: "Received" }, "Completed"),
    /Cannot transition repair from "Received" to "Completed"/
  );
  assert.throws(
    () => transitionRepairStatus({ status: "Completed" }, "Returned"),
    /Cannot transition repair from "Completed" to "Returned"/
  );
});
