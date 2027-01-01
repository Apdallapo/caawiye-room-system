function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function displayDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString("en-US");
}

export function buildReportCsv(report, { from = "", to = "", searches = {} } = {}) {
  const rows = [["Section", "Name", "Count", "Details"]];
  const add = (section, name, count = "", details = "") => rows.push([section, name, count, details]);
  const repairs = report.repairs;
  const period = from || to
    ? `${from || "Beginning"} to ${to || "Today"}`
    : "All dates";

  add("Report", "Repair date range", "", period);
  add("Report", "Service", "", "Free computer repairs; counts show service activity, not charges.");
  for (const [key, value] of Object.entries(searches)) {
    if (value) add("Search applied", key[0].toUpperCase() + key.slice(1), "", value);
  }

  add("Overview", "Total repairs", repairs.total);
  add("Overview", "Received", repairs.received);
  add("Overview", "In progress", repairs.progress);
  add("Overview", "Completed", repairs.completed);
  add("Overview", "Unrepairable", repairs.unrepairable);
  add("Overview", "Students served", repairs.customersServed);
  add("Current records", "Registered students", report.students);
  add("Current records", "Registered computers", report.computers);
  add("Current records", "Active faculties", report.faculties);
  add("Current records", "Active departments", report.departments);
  add("Current records", "Customer accounts", report.customerAccounts);
  add("Current records", "Active customer accounts", report.activeCustomerAccounts);
  add("Overview", "Repairs missing student or computer links", repairs.unlinkedRepairTickets);
  add("Current backlog", "Open repairs", report.backlog.total);
  add("Current backlog", "Waiting over 7 days", report.backlog.over7Days);
  add("Current backlog", "Waiting over 14 days", report.backlog.over14Days);

  for (const row of report.monthlyRepairTrend) {
    add("Monthly trend", row.month, row.total,
      `Received: ${row.received}; In progress: ${row.progress}; Completed: ${row.completed}; Unrepairable: ${row.unrepairable}`);
  }
  for (const row of report.repairCategories) {
    add("Repair category", row.category, row.total);
  }
  for (const row of report.facultyBreakdown) {
    add("Faculty ranking", row.name, row.repairs, `${row.students} students`);
  }
  for (const row of report.departmentBreakdown) {
    add("Department ranking", row.name, row.repairs, `Faculty: ${row.facultyName}; ${row.students} students`);
  }
  for (const row of report.mostRepairedStudents) {
    add("Student ranking", row.studentName, row.repairCount,
      `${row.computerCount} computers; Faculty: ${row.faculty}; Department: ${row.department}`);
  }
  for (const row of report.mostRepairedComputers) {
    const computer = [row.computerType, row.brand, row.color].filter(Boolean).join(" ");
    add("Computer ranking", `COMP-${String(row.id).padStart(4, "0")}`, row.repairCount,
      `${computer}; Owner: ${row.studentName}; Faculty: ${row.faculty}; Department: ${row.department}; Last repair: ${displayDate(row.lastRepairAt)}`);
  }
  for (const row of report.technicianBreakdown) {
    add("Technician ranking", row.technician, row.total,
      `Completed: ${row.completed}; Unrepairable: ${row.unrepairable}`);
  }
  for (const row of report.issueBreakdown) {
    add("Reported issue", row.issue, row.total);
  }
  for (const row of report.backlog.oldestTickets) {
    add("Oldest open repair", row.ticket, "",
      `Age: ${row.ageDays} days; ${row.student}; ${row.computer}; ${row.status}; Technician: ${row.technician}; Received: ${displayDate(row.receivedAt)}`);
  }

  return `\uFEFF${rows.map(row => row.map(csvCell).join(",")).join("\r\n")}`;
}

export function downloadReportCsv(report, filters) {
  const blob = new Blob([buildReportCsv(report, filters)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `caawiye-room-report-${filters.from || "all"}-${filters.to || "all"}.csv`;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}
