import assert from "node:assert/strict";
import test from "node:test";
import { translate, translateRepairHistoryNote } from "./repairI18n.js";

test("repair portal translations cover Somali UI and interpolate dynamic values", () => {
  assert.equal(translate("SO", "Dashboard"), "Guudmar");
  assert.equal(translate("SO", "Welcome back, {name}", { name: "Amina" }), "Ku soo noqo, Amina");
  for (const label of [
    "Sign in", "Repairs", "Students", "Computers", "Faculties & Departments", "Users",
    "Recent repair updates", "Device", "Technician", "Assigned staff member", "Staff phone",
    "Full Name", "Phone", "Active",
    "Customer pickup", "Status history", "Login Monitoring", "Active authenticated sessions",
    "Login counts by user", "Detailed login activity", "Successful logins", "Failed login attempts",
    "IP address", "Logout time", "Session duration"
  ]) {
    assert.notEqual(translate("SO", label), label);
  }
  assert.equal(translate("EN", "Dashboard"), "Dashboard");
});

test("repair portal translations preserve unrecognized user-generated text", () => {
  assert.equal(translate("SO", "Abdalla's computer is slow"), "Abdalla's computer is slow");
});

test("repair status-history notes translate while custom notes remain unchanged", () => {
  assert.equal(translateRepairHistoryNote("SO", "Status changed to Completed."), "Xaaladda waxaa loo beddelay La dhammeeyey.");
  assert.equal(translateRepairHistoryNote("SO", "Technician checked the keyboard."), "Technician checked the keyboard.");
});

test("validation messages are localized without translating user-entered values", () => {
  assert.equal(translate("SO", "Phone number is required."), "Lambarka telefoonka waa loo baahan yahay.");
  assert.equal(translate("SO", "Repair ticket \"CR-2026-0001\" was not found."), "Tigidhka dayactirka CR-2026-0001 lama helin.");
});
