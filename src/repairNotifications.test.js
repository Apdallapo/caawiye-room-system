import assert from "node:assert/strict";
import test from "node:test";
import { getRecentRepairUpdates } from "./repairNotifications.js";

test("recent repair updates are sorted by latest change and limited to five without mutating input", () => {
  const repairs = Array.from({ length: 7 }, (_, index) => ({
    ticket: `CR-${index}`,
    receivedAt: `2026-12-28T0${index}:00:00.000Z`,
    updatedAt: `2026-12-28T0${index}:30:00.000Z`
  }));
  const originalOrder = repairs.map(repair => repair.ticket);

  assert.deepEqual(getRecentRepairUpdates(repairs).map(repair => repair.ticket), [
    "CR-6", "CR-5", "CR-4", "CR-3", "CR-2"
  ]);
  assert.deepEqual(repairs.map(repair => repair.ticket), originalOrder);
});
