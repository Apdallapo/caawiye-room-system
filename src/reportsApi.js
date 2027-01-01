import { apiRequest } from "./apiRequest.js";

export async function getReports({
  from, to, faculty, department, student, computer, technician, issue, backlog
} = {}) {
  const query = new URLSearchParams();
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  if (faculty) query.set("faculty", faculty);
  if (department) query.set("department", department);
  if (student) query.set("student", student);
  if (computer) query.set("computer", computer);
  if (technician) query.set("technician", technician);
  if (issue) query.set("issue", issue);
  if (backlog) query.set("backlog", backlog);
  const suffix = query.toString();
  const report = await apiRequest(`/api/reports${suffix ? `?${suffix}` : ""}`);
  const lists = [
    "facultyBreakdown", "departmentBreakdown", "mostRepairedStudents", "mostRepairedComputers",
    "monthlyRepairTrend", "repairCategories", "technicianBreakdown", "issueBreakdown"
  ];
  if (!report || !report.repairs || !report.backlog || lists.some(key => !Array.isArray(report[key]))
    || !Array.isArray(report.backlog.oldestTickets)) {
    throw new Error("Report data is incomplete. Restart the API server and reload Reports.");
  }
  return report;
}
