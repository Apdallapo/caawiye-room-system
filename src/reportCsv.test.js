import test from "node:test";
import assert from "node:assert/strict";
import { buildReportCsv } from "./reportCsv.js";

test("report CSV uses a compact readable layout with filters and formula protection", () => {
  const report = {
    repairs: {
      total: 1, received: 0, progress: 0, completed: 1, unrepairable: 0,
      customersServed: 1, unlinkedRepairTickets: 0
    },
    students: 1,
    computers: 1,
    faculties: 1,
    departments: 1,
    customerAccounts: 1,
    activeCustomerAccounts: 1,
    monthlyRepairTrend: [{ month: "2027-01", total: 1, received: 0, progress: 0, completed: 1, unrepairable: 0 }],
    repairCategories: [{ category: "Hardware", total: 1 }],
    facultyBreakdown: [{ name: "Science", repairs: 1, students: 1 }],
    departmentBreakdown: [{ name: "Computing", facultyName: "Science", repairs: 1, students: 1 }],
    mostRepairedStudents: [{ studentName: "A Student", repairCount: 1, computerCount: 1, faculty: "Science", department: "Computing" }],
    mostRepairedComputers: [{
      id: 1, computerType: "Laptop", brand: 'Dell "Pro"', color: "Black",
      repairCount: 1, faculty: "Science", department: "Computing", studentName: "A Student",
      lastRepairAt: "2027-01-01T10:00:00.000Z"
    }],
    technicianBreakdown: [{ technician: "Repair Tech", total: 1, completed: 1, unrepairable: 0 }],
    issueBreakdown: [{ issue: "=SUM(1,1)", total: 1 }],
    backlog: {
      total: 0, over7Days: 0, over14Days: 0, oldestTickets: []
    }
  };
  const csv = buildReportCsv(report, {
    from: "2027-01-01",
    to: "2027-01-31",
    searches: { issue: "keyboard" }
  });

  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"Section","Name","Count","Details"'));
  assert.ok(csv.includes('"2027-01-01 to 2027-01-31"'));
  assert.ok(csv.includes('"Search applied","Issue","","keyboard"'));
  assert.ok(csv.includes('"keyboard"'));
  assert.ok(csv.includes('"\'=SUM(1,1)"'));
  assert.ok(csv.includes('"Faculty ranking","Science","1","1 students"'));
  assert.ok(csv.includes('"Computer ranking","COMP-0001","1"'));
  assert.ok(csv.includes("Owner: A Student"));
  assert.ok(!csv.includes('"Age (days)"'));
});
