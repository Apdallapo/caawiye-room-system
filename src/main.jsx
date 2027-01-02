import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { getAllowedStatusTransitions } from "./repairWorkflow.js";
import {
  createRepair as createRepairApi, createRepairIntake as createRepairIntakeApi, deleteRepair as deleteRepairApi,
  markRepairReturned as markRepairReturnedApi, listRepairs, updateRepairAssignee as updateRepairAssigneeApi,
  updateRepairStatus as updateRepairStatusApi
} from "./repairApi.js";
import {
  createCustomerAccount as createCustomerAccountApi, createUser as createUserApi,
  deleteCustomerAccount as deleteCustomerAccountApi, deleteUser as deleteUserApi,
  getLoginMonitoring, getSession, listRepairAssignees, listUsers, login, logout, setupAdmin,
  updateCustomerAccount as updateCustomerAccountApi, updateUser as updateUserApi
} from "./authApi.js";
import { getCustomerComputer, signUpCustomer } from "./customerApi.js";
import { getDashboardSummary } from "./dashboardApi.js";
import { downloadReportCsv } from "./reportCsv.js";
import { getReports } from "./reportsApi.js";
import { getRecentRepairUpdates } from "./repairNotifications.js";
import {
  createDepartment, createFaculty, createStudent, deleteComputer, deleteDepartment, deleteFaculty, deleteStudent,
  issueComputerTrackingId as issueComputerTrackingIdApi,
  listFaculties, listComputers, listRepairStudents, listStudents,
  registerComputerWithStudent, updateComputer, updateDepartment, updateFaculty, updateStudent
} from "./institutionApi.js";
import { translate, translateRepairHistoryNote } from "./repairI18n.js";
import "./styles.css";

const iconPaths = {
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  repairs: "M14.7 6.3a5 5 0 0 0-6.4 6.4L3 18l3 3 5.3-5.3a5 5 0 0 0 6.4-6.4L14 12l-2-2z",
  students: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 8v6 M23 11h-6",
  computers: "M3 4h18v13H3z M8 21h8 M12 17v4",
  faculties: "M3 21h18 M5 21V7l7-4 7 4v14 M9 9h.01 M15 9h.01 M9 13h.01 M15 13h.01 M10 21v-4h4v4",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M19 8v6 M22 11h-6",
  reports: "M4 19V5 M4 19h17 M8 16v-5 M13 16V7 M18 16V3",
  activity: "M4 4h16v17H4z M8 8h8 M8 12h8 M8 16h5 M8 2v4 M16 2v4",
  settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.6 2.8-.2-.1a1.7 1.7 0 0 0-1.8.2l-.2.1h-3.2l-.1-.2a1.7 1.7 0 0 0-1.6-1l-.2.1-2.8-1.6.1-.2a1.7 1.7 0 0 0-.2-1.8l-.1-.2v-3.2l.2-.1a1.7 1.7 0 0 0 1-1.6l-.1-.2 1.6-2.8.2.1a1.7 1.7 0 0 0 1.8-.2l.2-.1h3.2l.1.2a1.7 1.7 0 0 0 1.6 1l.2-.1 2.8 1.6-.1.2a1.7 1.7 0 0 0 .2 1.8l.1.2v3.2z",
  backup: "M3 7h18v13H3z M3 11h18 M8 16h3 M7 3h10v4H7z",
  about: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 11v5 M12 7h.01",
  tracking: "M14 3h7v7 M10 14 21 3 M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  repair: "M12 2a4 4 0 0 0-4 4v2l-3 3v3h14v-3l-3-3V6a4 4 0 0 0-4-4z M9 14v3a3 3 0 0 0 6 0v-3",
  notification: "M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4",
  plus: "M12 5v14 M5 12h14",
  check: "m5 12 4 4L19 6",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 3",
  returned: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
  trend: "m3 17 6-6 4 4 8-9 M15 6h6v6"
};
function Icon({ name, size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={iconPaths[name] || iconPaths.about} /></svg>;
}

function LanguageToggle({ language, onChange, className = "" }) {
  return <div className={`language-toggle ${className}`} role="group" aria-label={translate(language, "Language")}>
    {["EN", "SO"].map(value => <button key={value} type="button" className={language === value ? "current" : ""}
      aria-pressed={language === value} onClick={() => onChange(value)}>{value}</button>)}
  </div>;
}

function AuthScreen({ language, onLanguageChange, setupRequired, loading, busy, error, signup, onSubmit, onRetry, onSignupChange }) {
  const isSetup = setupRequired === true;
  const isSignup = !isSetup && signup;
  const t = (text, values) => translate(language, text, values);
  return <div className="loginpage"><section className="loginbox">
    <LanguageToggle language={language} onChange={onLanguageChange} className="auth-language-toggle" />
    <div className="brand"><span className="brandmark"><Icon name="repair" size={27} /></span><span><strong>Caawiye Room</strong><small>SNU Computer Repair</small></span></div>
    <h1>{t(loading ? "Connecting to repair center…" : isSetup ? "Set up administrator" : isSignup ? "Create customer account" : "Sign in")}</h1>
    <p>{t(loading ? "Checking your secure session." : isSetup ? "Create the first administrator account to protect this system." : isSignup ? "Create a read-only customer viewer account to check your computer’s repair status." : "Use your repair center account to continue.")}</p>
    {!loading && error && <p className="form-error" role="alert">{t(error)}</p>}
    {loading ? <div className="auth-loading" role="status">{t("Loading…")}</div> : setupRequired === null
      ? <button className="primary" onClick={onRetry}>{t("Retry connection")}</button>
      : <form className="auth-form" onSubmit={onSubmit}>
        {isSetup && <>
          <label>{t("Full name")}<input name="name" autoComplete="name" required minLength="2" maxLength="120" /></label>
          <label>{t("Phone number")}<input name="phone" autoComplete="tel" required maxLength="40" /></label>
        </>}
        <label>{t(isSignup ? "Username" : isSetup ? "Email" : "Email or username")}<input type={isSetup ? "email" : "text"} name={isSignup ? "username" : "email"} autoComplete="username" required maxLength="254" /></label>
        <label>{t(isSignup ? "Four-digit customer PIN" : "Password")}<input
          name="password"
          type="password"
          autoComplete={isSetup || isSignup ? "new-password" : "current-password"}
          inputMode={isSignup ? "numeric" : undefined}
          pattern={isSignup ? "[0-9]{4}" : undefined}
          placeholder={isSignup ? "0000" : undefined}
          required
          minLength={isSignup ? 4 : isSetup ? 12 : undefined}
          maxLength={isSignup ? 4 : 128}
        /></label>
        {(isSetup || isSignup) && <small className="password-help">{t(isSignup ? "Enter exactly four digits." : "Use at least 12 characters. Passwords are stored as salted hashes.")}</small>}
        <button className="primary" type="submit" disabled={busy}>{t(busy ? "Please wait…" : isSetup ? "Create administrator" : isSignup ? "Create customer account" : "Sign in")}</button>
      </form>}
    {!loading && !isSetup && setupRequired !== null && <button className="text-link" type="button" onClick={() => onSignupChange(!signup)}>{t(isSignup ? "Already have an account? Sign in" : "Customer? Create an account")}</button>}
    <small className="demo-note">{t("SNU Computer Repair · Local system")}</small>
  </section></div>;
}

function CustomerPortal({ language, onLanguageChange, user, onLogout, onLookup, trackingResult, trackingError, trackingLoading }) {
  const repair = trackingResult?.repair;
  const t = (text, values) => translate(language, text, values);
  return <div className="loginpage"><section className="loginbox customer-box">
    <LanguageToggle language={language} onChange={onLanguageChange} className="auth-language-toggle" />
    <div className="brand"><span className="brandmark"><Icon name="repair" size={27} /></span><span><strong>Caawiye Room</strong><small>SNU Computer Repair</small></span></div>
    <div className="customer-account"><span>{t("Customer viewer")} · {user.name}</span><button className="text-link" onClick={onLogout}>{t("Sign out")}</button></div>
    <h1>{t("Check your computer")}</h1>
    <p>{t("Enter the four-digit tracking code given to you when your computer was registered.")}</p>
    <form className="auth-form" onSubmit={onLookup}>
      <label>{t("Four-digit tracking code")}<input name="trackingCode" autoComplete="off" inputMode="numeric" required maxLength="48" placeholder="0000" /></label>
      <button className="primary" type="submit" disabled={trackingLoading}>{t(trackingLoading ? "Checking…" : "Check status")}</button>
    </form>
    {trackingError && <p className="form-error" role="alert">{t(trackingError)}</p>}
    {trackingResult && <section className="tracking-result" aria-live="polite">
      <h2>{t("Computer information")}</h2>
      <dl className="repair-details">
        <div><dt>{t("Student")}</dt><dd>{trackingResult.student.fullName}</dd></div>
        <div><dt>{t("Faculty")}</dt><dd>{trackingResult.student.faculty}</dd></div>
        <div><dt>{t("Department")}</dt><dd>{trackingResult.student.department}</dd></div>
        <div><dt>{t("Computer")}</dt><dd>{trackingResult.computer.computerType} · {trackingResult.computer.brand}</dd></div>
        <div><dt>{t("Color")}</dt><dd>{trackingResult.computer.color}</dd></div>
        {repair && <div><dt>{t("Ticket")}</dt><dd>{repair.ticket}</dd></div>}
        {repair && <div><dt>{t("Current status")}</dt><dd><span className={`status status-${statusClass(repair.status)}`}>{t(repair.status)}</span></dd></div>}
        {repair && <div><dt>{t("Issue")}</dt><dd>{repair.issue}</dd></div>}
        {repair?.technician && <div><dt>{t("Assigned staff member")}</dt><dd>{repair.technician}</dd></div>}
        {repair?.technicianPhone && <div><dt>{t("Staff phone")}</dt><dd><a href={`tel:${repair.technicianPhone}`}>{repair.technicianPhone}</a></dd></div>}
        {repair && <div><dt>{t("Last updated")}</dt><dd>{new Date(repair.updatedAt).toLocaleString(language === "SO" ? "so-SO" : "en-US")}</dd></div>}
      </dl>
      {!repair && <p className="empty-state">{t("This computer is registered, but no repair ticket has been recorded yet.")}</p>}
    </section>}
    <small className="demo-note">{t("Keep your tracking code private. It grants access to the linked student and computer status.")}</small>
  </section></div>;
}

function ReportsSection({
  report, loading, error, from, to, searches, onFromChange, onToChange, onSearchChange,
  onSubmit, onSearch, onRetry, t, locale
}) {
  const repairs = report?.repairs;
  const monthlyTrend = report?.monthlyRepairTrend || [];
  const maxMonthTotal = Math.max(1, ...monthlyTrend.map(row => row.total));
  const percent = (value, total) => total ? Math.round(value / total * 1000) / 10 : 0;
  const share = (value, total) => <span className="report-share">
    <span>{percent(value, total)}%</span>
    <span className="report-meter" aria-hidden="true"><i style={{ width: `${percent(value, total)}%` }} /></span>
  </span>;
  const searchForm = key => <form className="report-search" onSubmit={event => { event.preventDefault(); onSearch(); }}>
    <label>{t("Search records")}<input type="search" maxLength="160" value={searches[key]}
      onChange={event => onSearchChange(key, event.target.value)} /></label>
    <button className="small-action" type="submit" disabled={loading}>{t("Search")}</button>
  </form>;
  const printHighlights = [
    ["Top faculty", report?.facultyBreakdown?.[0]?.name, report?.facultyBreakdown?.[0]?.repairs],
    ["Top department", report?.departmentBreakdown?.[0]?.name, report?.departmentBreakdown?.[0]?.repairs],
    ["Top student", report?.mostRepairedStudents?.[0]?.studentName, report?.mostRepairedStudents?.[0]?.repairCount],
    ["Most repaired computer", report?.mostRepairedComputers?.[0]
      ? `${report.mostRepairedComputers[0].computerType} ${report.mostRepairedComputers[0].brand} · ${report.mostRepairedComputers[0].studentName}`
      : "", report?.mostRepairedComputers?.[0]?.repairCount],
    ["Top technician", report?.technicianBreakdown?.[0]?.technician, report?.technicianBreakdown?.[0]?.total],
    ["Most reported issue", report?.issueBreakdown?.[0]?.issue, report?.issueBreakdown?.[0]?.total]
  ];
  const breakdownTable = (title, rows, type, searchKey) => <section className="panel report-panel">
    <div className="panel-heading"><h2>{t(title)}</h2></div>
    <div className="report-ranking-controls">{searchForm(searchKey)}<small>{t("Showing up to 10 results. Search to find other records.")}</small></div>
    <div className="table-scroll"><table>
      <thead><tr>
        <th>{t(type === "faculty" ? "Faculty" : "Department")}</th>
        {type === "department" && <th>{t("Faculty")}</th>}
        <th>{t("Students")}</th><th>{t("Student share")}</th>
        <th>{t("Repairs in period")}</th><th>{t("Repair share")}</th>
      </tr></thead>
      <tbody>{(rows || []).map(row => <tr key={`${type}-${row.id}`}>
        <td>{row.name}{!row.active && <small className="organization-state">{t("Inactive")}</small>}</td>
        {type === "department" && <td>{row.facultyName}</td>}
        <td>{row.students}</td><td>{share(row.students, report?.students || 0)}</td>
        <td>{row.repairs}</td><td>{share(row.repairs, repairs?.total || 0)}</td>
      </tr>)}
      {(!rows || rows.length === 0) && <tr><td colSpan={type === "faculty" ? 5 : 6}>{t("No records to report.")}</td></tr>}</tbody>
    </table></div>
  </section>;

  return <div className="reports-page">
    <section className="panel report-filter-panel">
      <div className="panel-heading"><h1>{t("Reports")}</h1>
        {report && <div className="report-export-actions">
          <button className="small-action" onClick={() => downloadReportCsv(report, { from, to, searches })}>{t("Export CSV")}</button>
          <button className="small-action" title={t("Choose Save as PDF in the print dialog.")} onClick={() => window.print()}>{t("Print / Save PDF")}</button>
        </div>}
      </div>
      <form className="report-filters" onSubmit={onSubmit}>
        <label>{t("From date")}<input type="date" value={from} onChange={event => onFromChange(event.target.value)} /></label>
        <label>{t("To date")}<input type="date" value={to} onChange={event => onToChange(event.target.value)} /></label>
        <button className="primary-action small-action" type="submit" disabled={loading}>{t("Apply dates")}</button>
      </form>
      <p className="report-explainer">{t("Date filters apply to repair activity. Student, computer, faculty, department, and account totals show current records.")}</p>
      <p className="report-service-note">{t("Repairs are free for customers; this report tracks service activity, not charges.")}</p>
    </section>
    {error && <div className="api-error" role="alert">{t(error)}<button onClick={onRetry}>{t("Retry")}</button></div>}
    {loading && <div className="notice" role="status">{t("Loading reports…")}</div>}
    {report && <>
      <section className="report-stats" aria-label={t("Report totals")}>
        {[
          ["Repairs recorded", repairs.total],
          ["Received", repairs.received],
          ["In Progress", repairs.progress],
          ["Completed", repairs.completed],
          ["Unrepairable", repairs.unrepairable],
          ["Students registered", report.students],
          ["Computers tracked", report.computers],
          ["Active faculties", report.faculties],
          ["Active departments", report.departments],
          ["Customer accounts", report.customerAccounts],
          ["Active customer accounts", report.activeCustomerAccounts],
          ["Students served", repairs.customersServed]
        ].map(([label, value]) => <article key={label}><span>{t(label)}</span><strong>{value}</strong></article>)}
      </section>
      <p className="report-data-note">{t("Repair tickets missing a student or computer link")}: <strong>{repairs.unlinkedRepairTickets}</strong></p>
      <section className="panel report-panel">
        <div className="panel-heading"><h2>{t("Monthly repair trend")}</h2></div>
        <p className="report-ranking-note">{t("Showing the latest 12 months in the selected date range. Statuses show the current repair state.")}</p>
        <div className="table-scroll"><table>
          <thead><tr>{["Month", "Total repairs", "Received", "In Progress", "Completed", "Unrepairable"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
          <tbody>{monthlyTrend.map(row => <tr key={row.month}>
            <td>{row.month}</td>
            <td><span className="report-trend-count">{row.total}</span><span className="report-trend-bar"><i style={{ width: `${row.total / maxMonthTotal * 100}%` }} /></span></td>
            <td>{row.received}</td><td>{row.progress}</td><td>{row.completed}</td><td>{row.unrepairable}</td>
          </tr>)}
          {monthlyTrend.length === 0 && <tr><td colSpan="6">{t("No monthly repair activity in this period.")}</td></tr>}</tbody>
        </table></div>
      </section>
      <div className="report-breakdowns">
        {breakdownTable("Top 10 faculties by repairs", report.facultyBreakdown, "faculty", "faculty")}
        {breakdownTable("Top 10 departments by repairs", report.departmentBreakdown, "department", "department")}
      </div>
      <section className="panel report-panel">
        <div className="panel-heading"><h2>{t("Top 10 students by computer repairs")}</h2></div>
        <div className="report-ranking-controls">{searchForm("student")}<small>{t("Showing up to 10 results. Search by student name or ID to find others.")}</small></div>
        <div className="table-scroll"><table>
          <thead><tr>{["Student", "Faculty", "Department", "Computers", "Repairs in period"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
          <tbody>{report.mostRepairedStudents.map(student => <tr key={student.id}>
            <td>{student.studentName}</td><td>{student.faculty}</td><td>{student.department}</td>
            <td>{student.computerCount}</td><td>{student.repairCount}</td>
          </tr>)}
          {report.mostRepairedStudents.length === 0 && <tr><td colSpan="5">{t("No repaired students in this period.")}</td></tr>}</tbody>
        </table></div>
      </section>
      <div className="report-breakdowns">
        <section className="panel report-panel">
          <div className="panel-heading"><h2>{t("Top 10 technicians by repairs")}</h2></div>
          <div className="report-ranking-controls">{searchForm("technician")}<small>{t("Showing up to 10 results. Search to find other records.")}</small></div>
          <div className="table-scroll"><table>
            <thead><tr>{["Technician", "Total repairs", "Completed", "Unrepairable"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
            <tbody>{report.technicianBreakdown.map(row => <tr key={row.technician}>
              <td>{row.technician}</td><td>{row.total}</td><td>{row.completed}</td><td>{row.unrepairable}</td>
            </tr>)}
            {report.technicianBreakdown.length === 0 && <tr><td colSpan="4">{t("No technician activity in this period.")}</td></tr>}</tbody>
          </table></div>
        </section>
        <section className="panel report-panel">
          <div className="panel-heading"><h2>{t("Repair categories")}</h2></div>
          <div className="table-scroll"><table>
            <thead><tr><th>{t("Category")}</th><th>{t("Repairs in period")}</th><th>{t("Share")}</th></tr></thead>
            <tbody>{report.repairCategories.map(row => <tr key={row.category}>
              <td>{t(row.category)}</td><td>{row.total}</td><td>{share(row.total, repairs.total)}</td>
            </tr>)}
            {report.repairCategories.length === 0 && <tr><td colSpan="3">{t("No repair categories in this period.")}</td></tr>}</tbody>
          </table></div>
        </section>
      </div>
      <section className="panel report-panel">
        <div className="panel-heading"><h2>{t("Top 10 reported issues")}</h2></div>
        <div className="report-ranking-controls">{searchForm("issue")}<small>{t("Showing up to 10 results. Search to find other records.")}</small></div>
        <div className="table-scroll"><table>
          <thead><tr><th>{t("Issue summary")}</th><th>{t("Repairs in period")}</th></tr></thead>
          <tbody>{report.issueBreakdown.map(row => <tr key={row.issue}>
            <td>{row.issue}</td><td>{row.total}</td>
          </tr>)}
          {report.issueBreakdown.length === 0 && <tr><td colSpan="2">{t("No reported issues in this period.")}</td></tr>}</tbody>
        </table></div>
      </section>
      <section className="panel report-panel">
        <div className="panel-heading"><h2>{t("Open repair backlog")}</h2></div>
        <div className="report-stats backlog-stats">
          {[["Open repairs", report.backlog.total], ["Waiting over 7 days", report.backlog.over7Days], ["Waiting over 14 days", report.backlog.over14Days]].map(([label, value]) =>
            <article key={label}><span>{t(label)}</span><strong>{value}</strong></article>)}
        </div>
        <p className="report-ranking-note">{t("Backlog counts include all currently open repairs, regardless of the selected date range.")}</p>
        <div className="report-ranking-controls">{searchForm("backlog")}<small>{t("Showing the 10 oldest open repairs. Search ticket, student, computer, or technician.")}</small></div>
        <div className="table-scroll"><table>
          <thead><tr>{["Ticket #", "Student", "Computer", "Status", "Age (days)", "Technician"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
          <tbody>{report.backlog.oldestTickets.map(row => <tr key={row.id}>
            <td>{row.ticket}</td><td>{row.student}</td><td>{row.computer}</td>
            <td>{t(row.status)}</td><td>{row.ageDays}</td><td>{row.technician}</td>
          </tr>)}
          {report.backlog.oldestTickets.length === 0 && <tr><td colSpan="6">{t("No open repairs.")}</td></tr>}</tbody>
        </table></div>
      </section>
      <section className="panel report-panel">
        <div className="panel-heading"><h2>{t("Most repaired computers")}</h2></div>
        <div className="report-ranking-controls">{searchForm("computer")}<small>{t("Showing up to 10 results. Search by computer type, brand, or student name.")}</small></div>
        <div className="table-scroll"><table>
          <thead><tr>{["Computer #", "Computer", "Student", "Faculty", "Department", "Repairs in period", "Last repair"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
          <tbody>{report.mostRepairedComputers.map(computer => <tr key={computer.id}>
            <td>COMP-{String(computer.id).padStart(4, "0")}</td>
            <td>{computer.computerType} · {computer.brand} · {computer.color}</td>
            <td>{computer.studentName}</td><td>{computer.faculty}</td><td>{computer.department}</td>
            <td>{computer.repairCount}</td>
            <td>{computer.lastRepairAt ? new Date(computer.lastRepairAt).toLocaleDateString(locale) : "—"}</td>
          </tr>)}
          {report.mostRepairedComputers.length === 0 && <tr><td colSpan="7">{t("No repaired computers in this period.")}</td></tr>}</tbody>
        </table></div>
      </section>
      <section className="report-print-sheet">
        <header className="report-print-heading">
          <div><strong>Caawiye Room</strong><span>SNU Computer Repair</span></div>
          <small>{t("Administrator summary")}</small>
        </header>
        <h1>{t("Reports")}</h1>
        <p>{t("Report period")}: {from || t("All dates")} – {to || t("Today")}</p>
        <p>{t("Generated")}: {new Date().toLocaleDateString(locale)}</p>
        <section className="report-print-stats" aria-label={t("Report totals")}>
          {[
            ["Total repairs", repairs.total],
            ["Received", repairs.received],
            ["In Progress", repairs.progress],
            ["Completed", repairs.completed],
            ["Unrepairable", repairs.unrepairable],
            ["Students served", repairs.customersServed],
            ["Registered students", report.students],
            ["Registered computers", report.computers],
            ["Active faculties", report.faculties],
            ["Active departments", report.departments],
            ["Customer accounts", report.customerAccounts],
            ["Active customer accounts", report.activeCustomerAccounts]
          ].map(([label, value]) => <article key={label}><span>{t(label)}</span><strong>{value}</strong></article>)}
        </section>
        <h2>{t("Top activity")}</h2>
        <div className="report-print-highlights">
          {printHighlights.map(([label, name, count]) => <article key={label}>
            <span>{t(label)}</span>
            <strong>{name || "—"}</strong>
            {name && <small>{count} {t("repairs")}</small>}
          </article>)}
        </div>
        <div className="report-print-backlog">
          <strong>{t("Current backlog")}:</strong>
          {" "}{report.backlog.total} {t("Open repairs")} · {report.backlog.over7Days} {t("Waiting over 7 days")} · {report.backlog.over14Days} {t("Waiting over 14 days")}
        </div>
        <p className="report-print-note">{t("Repairs are free for customers; this report tracks service activity, not charges.")}</p>
        <p className="report-print-note">{t("Date filters apply to repair activity. Student, computer, faculty, department, and account totals show current records.")}</p>
      </section>
    </>}
  </div>;
}

function LoginMonitoringSection({ monitoring, loading, t, locale, onRefresh }) {
  const statistics = monitoring?.statistics;
  const formatDate = value => value ? new Date(value).toLocaleString(locale) : "—";
  const formatDuration = milliseconds => {
    if (milliseconds === null || milliseconds === undefined) return "—";
    const minutes = Math.floor(milliseconds / 60000);
    return minutes < 60
      ? `${minutes} ${t("min")}`
      : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  };
  return <div className="reports-page">
    <section className="panel listing-panel">
      <div className="panel-heading"><h1>{t("Login Monitoring")}</h1>
        <button className="primary-action small-action" onClick={onRefresh}>{t("Refresh")}</button>
      </div>
      <div className="report-stats">
        {[
          ["Registered users", statistics?.totalRegisteredUsers ?? "—"],
          ["Successful logins", statistics?.totalSuccessfulLoginAttempts ?? "—"],
          ["Failed login attempts", statistics?.failedLoginAttempts ?? "—"],
          ["Today", statistics?.dailySuccessfulLogins ?? "—"],
          ["Last 7 days", statistics?.weeklySuccessfulLogins ?? "—"],
          ["Last 30 days", statistics?.monthlySuccessfulLogins ?? "—"]
        ].map(([label, value]) => <article key={label}><span>{t(label)}</span><strong>{value}</strong></article>)}
      </div>
    </section>
    <section className="panel listing-panel">
      <div className="panel-heading"><h2>{t("Active authenticated sessions")}</h2></div>
      <div className="table-scroll"><table><thead><tr>
        {["User", "Role", "Login time", "Last activity", "Session status"].map(label => <th key={label}>{t(label)}</th>)}
      </tr></thead><tbody>
        {(monitoring?.activeSessions || []).map(session => <tr key={`${session.userId}-${session.loginAt}`}>
          <td>{session.userName}</td><td>{t(session.role === "admin" ? "Super Administrator" : session.role)}</td>
          <td>{formatDate(session.loginAt)}</td><td>{formatDate(session.lastActivityAt)}</td><td>{t(session.status)}</td>
        </tr>)}
        {!loading && (monitoring?.activeSessions || []).length === 0 && <tr><td colSpan="5">{t("No active sessions.")}</td></tr>}
      </tbody></table></div>
    </section>
    <section className="panel listing-panel">
      <div className="panel-heading"><h2>{t("Login counts by user")}</h2></div>
      <div className="table-scroll"><table><thead><tr>
        {["User", "Role", "Telephone", "Successful logins", "Failed logins", "Last login"].map(label => <th key={label}>{t(label)}</th>)}
      </tr></thead><tbody>
        {(statistics?.loginCountsByUser || []).map(account => <tr key={`${account.role}-${account.id}`}>
          <td>{account.name}</td><td>{t(account.role === "admin" ? "Super Administrator" : account.role)}</td>
          <td>{account.phone || "—"}</td><td>{account.successfulLoginCount}</td><td>{account.failedLoginCount}</td>
          <td>{formatDate(account.lastLoginAt)}</td>
        </tr>)}
        {!loading && (statistics?.loginCountsByUser || []).length === 0 && <tr><td colSpan="6">{t("No user accounts to display.")}</td></tr>}
      </tbody></table></div>
    </section>
    <section className="panel listing-panel">
      <div className="panel-heading"><h2>{t("Most frequent login users")}</h2></div>
      <div className="table-scroll"><table><thead><tr>{["User", "Telephone", "Successful logins"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead><tbody>
        {(statistics?.mostFrequentLoginUsers || []).map(account => <tr key={`${account.role}-${account.id}`}>
          <td>{account.name}</td><td>{account.phone || "—"}</td><td>{account.successfulLoginCount}</td>
        </tr>)}
        {!loading && (statistics?.mostFrequentLoginUsers || []).length === 0 && <tr><td colSpan="3">{t("No successful logins have been recorded.")}</td></tr>}
      </tbody></table></div>
    </section>
    <section className="panel listing-panel">
      <div className="panel-heading"><h2>{t("Detailed login activity")}</h2></div>
      <div className="table-scroll"><table><thead><tr>
        {["User", "Role", "Result", "Login time", "Telephone", "IP address", "Logout time", "Session duration"].map(label => <th key={label}>{t(label)}</th>)}
      </tr></thead><tbody>
        {(monitoring?.history || []).map(entry => <tr key={entry.id}>
          <td>{entry.userName || t("Unknown account")}</td>
          <td>{entry.role ? t(entry.role === "admin" ? "Super Administrator" : entry.role) : "—"}</td>
          <td><span className={`status ${entry.result === "successful" ? "status-completed" : "status-unrepairable"}`}>{t(entry.result)}</span></td>
          <td>{formatDate(entry.loginAt)}</td><td>{entry.phone || "—"}</td><td>{entry.ipAddress || "—"}</td>
          <td>{formatDate(entry.logoutAt)}</td><td>{formatDuration(entry.sessionDurationMs)}</td>
        </tr>)}
        {!loading && (monitoring?.history || []).length === 0 && <tr><td colSpan="8">{t("No login activity has been recorded.")}</td></tr>}
      </tbody></table></div>
    </section>
  </div>;
}

const navigation = [
  ["dashboard", "Dashboard"], ["repairs", "Repairs"], ["students", "Students"],
  ["computers", "Computers"], ["faculties", "Faculties & Departments"], ["users", "Users"],
  ["reports", "Reports"], ["activity", "Activity Logs"], ["settings", "Settings"],
  ["backup", "Backup"], ["about", "About Us"], ["tracking", "Public Tracking"]
];

const statusClass = status => status.toLowerCase().replaceAll(" ", "-");
const computerTypeOptions = ["Laptop", "Desktop"];
const computerBrandOptions = ["Dell", "HP", "Lenovo", "ASUS", "Acer", "Apple"];
const computerColorOptions = ["Silver", "Black", "White", "Gray", "Blue"];
const repairAccessoryOptions = ["Charger", "Laptop Bag", "Mouse", "Keyboard", "Headphones", "USB Drive", "Other"];

function App() {
  const [page, setPage] = useState("Dashboard");
  const [language, setLanguage] = useState("EN");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [modal, setModal] = useState("");
  const [newRepairRegistration, setNewRepairRegistration] = useState(false);
  const [repairAccessories, setRepairAccessories] = useState([]);
  const [otherAccessoryDetails, setOtherAccessoryDetails] = useState("");
  const [repairs, setRepairs] = useState([]);
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [report, setReport] = useState(null);
  const [loginMonitoring, setLoginMonitoring] = useState(null);
  const [loginMonitoringLoading, setLoginMonitoringLoading] = useState(false);
  const [loginMonitoringError, setLoginMonitoringError] = useState("");
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportSearches, setReportSearches] = useState({
    faculty: "", department: "", student: "", computer: "",
    technician: "", issue: "", backlog: ""
  });
  const [dashboardError, setDashboardError] = useState("");
  const [repairsLoading, setRepairsLoading] = useState(true);
  const [repairsError, setRepairsError] = useState("");
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [technicians, setTechnicians] = useState([]);
  const [faculties, setFaculties] = useState([]);
  const [students, setStudents] = useState([]);
  const [repairStudents, setRepairStudents] = useState([]);
  const [repairStudentSearch, setRepairStudentSearch] = useState("");
  const [repairStudentSearchLoading, setRepairStudentSearchLoading] = useState(false);
  const [repairStudentSearchError, setRepairStudentSearchError] = useState("");
  const [repairStudentSearchRetry, setRepairStudentSearchRetry] = useState(0);
  const [computers, setComputers] = useState([]);
  const [institutionLoading, setInstitutionLoading] = useState(false);
  const [institutionError, setInstitutionError] = useState("");
  const [institutionSearch, setInstitutionSearch] = useState("");
  const [notice, setNotice] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedRepair, setSelectedRepair] = useState("");
  const [selectedRepairAssigneeId, setSelectedRepairAssigneeId] = useState("");
  const [repairAssigneeBusy, setRepairAssigneeBusy] = useState(false);
  const [repairAssigneeError, setRepairAssigneeError] = useState("");
  const [editingItem, setEditingItem] = useState(null);
  const [selectedFacultyId, setSelectedFacultyId] = useState("");
  const [selectedDepartmentId, setSelectedDepartmentId] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [selectedComputerType, setSelectedComputerType] = useState("");
  const [selectedComputerBrand, setSelectedComputerBrand] = useState("");
  const [customComputerBrand, setCustomComputerBrand] = useState("");
  const [selectedComputerColor, setSelectedComputerColor] = useState("");
  const [customComputerColor, setCustomComputerColor] = useState("");
  const [selectedRepairStudentId, setSelectedRepairStudentId] = useState("");
  const [selectedRepairStudent, setSelectedRepairStudent] = useState(null);
  const [selectedRepairComputerId, setSelectedRepairComputerId] = useState("");
  const [newAccountRole, setNewAccountRole] = useState("technician");
  const [authState, setAuthState] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [signupMode, setSignupMode] = useState(false);
  const [modalError, setModalError] = useState("");
  const [trackingResult, setTrackingResult] = useState(null);
  const [trackingError, setTrackingError] = useState("");
  const [trackingLoading, setTrackingLoading] = useState(false);
  const t = (text, values) => translate(language, text, values);
  const locale = language === "SO" ? "so-SO" : "en-US";
  const notify = (text, values = {}, translatedValues = []) => setNotice({ text, values, translatedValues });
  const noticeText = notice && t(notice.text, Object.fromEntries(
    Object.entries(notice.values).map(([key, value]) => [
      key, notice.translatedValues.includes(key) ? t(value) : value
    ])
  ));

  useEffect(() => {
    document.documentElement.lang = language === "SO" ? "so" : "en";
  }, [language]);

  const loadRepairs = useCallback(async () => {
    setRepairsLoading(true);
    setRepairsError("");
    try {
      setRepairs(await listRepairs());
    } catch (error) {
      setRepairsError(error.message);
    } finally {
      setRepairsLoading(false);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashboardError("");
    try {
      setDashboardSummary(await getDashboardSummary());
    } catch (error) {
      setDashboardError(error.message);
    }
  }, []);

  const loadReports = useCallback(async () => {
    setReportLoading(true);
    setReportError("");
    try {
      setReport(await getReports({
        from: reportFrom,
        to: reportTo,
        ...reportSearches
      }));
    } catch (error) {
      setReportError(error.message);
    } finally {
      setReportLoading(false);
    }
  }, [reportFrom, reportSearches, reportTo]);

  const loadLoginMonitoring = useCallback(async () => {
    setLoginMonitoringLoading(true);
    setLoginMonitoringError("");
    try {
      setLoginMonitoring(await getLoginMonitoring());
    } catch (error) {
      setLoginMonitoringError(error.message);
    } finally {
      setLoginMonitoringLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getSession().then(state => {
      if (!active) return;
      setAuthState(state);
      if (state.authenticated && state.user.role !== "customer") {
        void loadRepairs();
        void loadDashboard();
      }
    }).catch(error => {
      if (active) setAuthError(error.message);
    }).finally(() => {
      if (active) setAuthLoading(false);
    });
    return () => { active = false; };
  }, [loadDashboard, loadRepairs]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError("");
    try {
      setUsers(await listUsers());
    } catch (error) {
      setUsersError(error.message);
    } finally {
      setUsersLoading(false);
    }
  }, []);

  const loadTechnicians = useCallback(async () => {
    try {
      setTechnicians(await listRepairAssignees());
    } catch (error) {
      setInstitutionError(error.message);
    }
  }, []);

  const loadFaculties = useCallback(async () => {
    setInstitutionLoading(true);
    setInstitutionError("");
    try {
      setFaculties(await listFaculties());
    } catch (error) {
      setInstitutionError(error.message);
    } finally {
      setInstitutionLoading(false);
    }
  }, []);

  const loadStudents = useCallback(async () => {
    setInstitutionLoading(true);
    setInstitutionError("");
    try {
      setStudents(await listStudents());
    } catch (error) {
      setInstitutionError(error.message);
    } finally {
      setInstitutionLoading(false);
    }
  }, []);

  const loadComputers = useCallback(async () => {
    setInstitutionLoading(true);
    setInstitutionError("");
    try {
      setComputers(await listComputers());
    } catch (error) {
      setInstitutionError(error.message);
    } finally {
      setInstitutionLoading(false);
    }
  }, []);

  useEffect(() => {
    if (modal !== "New Repair Ticket" || newRepairRegistration) return undefined;
    const query = repairStudentSearch.trim();
    if (!query) {
      setRepairStudents([]);
      setRepairStudentSearchLoading(false);
      setRepairStudentSearchError("");
      return undefined;
    }

    let active = true;
    setRepairStudents([]);
    setRepairStudentSearchLoading(true);
    setRepairStudentSearchError("");
    const timeoutId = setTimeout(async () => {
      try {
        const results = await listRepairStudents(query);
        if (active) setRepairStudents(results);
      } catch (error) {
        if (active) setRepairStudentSearchError(error.message);
      } finally {
        if (active) setRepairStudentSearchLoading(false);
      }
    }, 250);

    return () => {
      active = false;
      clearTimeout(timeoutId);
    };
  }, [modal, newRepairRegistration, repairStudentSearch, repairStudentSearchRetry]);

  const handleAuthSubmit = async event => {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    const form = new FormData(event.currentTarget);
    const password = form.get("password");
    try {
      const result = authState.setupRequired
        ? await setupAdmin({ email: form.get("email"), password, name: form.get("name"), phone: form.get("phone") })
        : signupMode
          ? await signUpCustomer({ username: form.get("username"), password })
          : await login({ email: form.get("email"), password });
      setAuthState({ authenticated: true, setupRequired: false, user: result.user });
      setSignupMode(false);
      if (result.user.role !== "customer") {
        await loadRepairs();
        await loadDashboard();
      }
    } catch (error) {
      setAuthError(error.message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setAuthError("");
    try {
      await logout();
      setAuthState({ authenticated: false, setupRequired: false, user: null });
      setRepairs([]);
      setDashboardSummary(null);
      setReport(null);
      setUsers([]);
      setTrackingResult(null);
      setTrackingError("");
      setPage("Dashboard");
    } catch (error) {
      setAuthError(error.message);
    }
  };

  const handleCustomerLookup = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setTrackingLoading(true);
    setTrackingError("");
    setTrackingResult(null);
    try {
      setTrackingResult(await getCustomerComputer(form.get("trackingCode")));
    } catch (error) {
      setTrackingError(error.message);
    } finally {
      setTrackingLoading(false);
    }
  };

  const counts = useMemo(() => dashboardSummary?.repairs || ({
    total: repairs.length,
    received: repairs.filter(row => row.status === "Received").length,
    progress: repairs.filter(row => row.status === "In Progress").length,
    completed: repairs.filter(row => row.status === "Completed").length,
    unrepairable: repairs.filter(row => row.status === "Unrepairable").length
  }), [dashboardSummary, repairs]);
  const notificationItems = useMemo(() => getRecentRepairUpdates(repairs), [repairs]);

  const openAction = (action, item = null) => {
    setModal(action);
    if (action === "Create User") setNewAccountRole("technician");
    if (action === "New Repair Ticket") setSelectedRepairAssigneeId(user?.role === "admin" ? String(user.id) : "");
    setEditingItem(action === "Add Department" ? null : item);
    setSelectedFacultyId(String(action === "Add Department" ? item?.id || "" : item?.facultyId || ""));
    setSelectedDepartmentId(String(item?.departmentId || ""));
    setSelectedStudentId(String(item?.studentId || ""));
    setSelectedComputerType(item?.computerType || "");
    setSelectedComputerBrand(computerBrandOptions.includes(item?.brand) ? item.brand : item?.brand ? "Other" : "");
    setCustomComputerBrand(item?.brand && !computerBrandOptions.includes(item.brand) ? item.brand : "");
    setSelectedComputerColor(computerColorOptions.includes(item?.color) ? item.color : item?.color ? "Other" : "");
    setCustomComputerColor(item?.color && !computerColorOptions.includes(item.color) ? item.color : "");
    setSelectedRepairStudentId("");
    setSelectedRepairStudent(null);
    setSelectedRepairComputerId("");
    setRepairStudentSearch("");
    setRepairStudents([]);
    setRepairStudentSearchError("");
    setNotice(null);
    setRepairsError("");
    setModalError("");
    setInstitutionError("");
    if (action === "New Repair Ticket") {
      setNewRepairRegistration(false);
      setRepairAccessories([]);
      setOtherAccessoryDetails("");
      void loadComputers();
      void loadTechnicians();
      void loadFaculties();
    }
    if (action === "Create User" || action === "Edit User") void loadStudents();
    if (action === "Register Student" || action === "Edit Student") void loadFaculties();
    if (action === "Add Computer") void loadFaculties();
    if (action === "Edit Computer") void loadStudents();
  };
  const updateRepairStatus = async (ticket, nextStatus) => {
    setRepairsError("");
    try {
      const updated = await updateRepairStatusApi(ticket, nextStatus);
      setRepairs(rows => rows.map(repair => repair.ticket === ticket ? updated : repair));
      void loadDashboard();
      notify("{ticket} moved to {status}.", { ticket, status: nextStatus }, ["status"]);
    } catch (error) {
      setRepairsError(error.message);
    }
  };
  const markRepairReturned = async ticket => {
    setRepairsError("");
    try {
      const updated = await markRepairReturnedApi(ticket);
      setRepairs(rows => rows.map(repair => repair.ticket === ticket ? updated : repair));
      void loadDashboard();
      notify("{ticket}: customer pickup recorded.", { ticket });
    } catch (error) {
      setRepairsError(error.message);
    }
  };
  const deleteRepairRecord = async repair => {
    if (!window.confirm(t("Permanently delete {ticket}, its repair history, and accessories? This cannot be undone.", { ticket: repair.ticket }))) return;
    setRepairsError("");
    try {
      await deleteRepairApi(repair.ticket);
      setRepairs(rows => rows.filter(row => row.ticket !== repair.ticket));
      setSelectedRepair(current => current === repair.ticket ? "" : current);
      void loadDashboard();
      notify("{ticket} was deleted.", { ticket: repair.ticket });
    } catch (error) {
      setRepairsError(error.message);
    }
  };
  const deleteStudentRecord = async student => {
    if (!window.confirm(t("Permanently delete student {name}? Deletion is blocked while computers or repair tickets are linked.", { name: student.fullName }))) return;
    setInstitutionError("");
    try {
      await deleteStudent(student.id);
      setStudents(rows => rows.filter(row => row.id !== student.id));
      setRepairStudents(rows => rows.filter(row => row.id !== student.id));
      void loadDashboard();
      notify("{name} was deleted.", { name: student.fullName });
    } catch (error) {
      setInstitutionError(error.message);
    }
  };
  const deleteComputerRecord = async computer => {
    const computerLabel = `COMP-${String(computer.id).padStart(4, "0")}`;
    if (!window.confirm(t("Permanently delete computer {computer}? Deletion is blocked while repair tickets are linked.", { computer: computerLabel }))) return;
    setInstitutionError("");
    try {
      await deleteComputer(computer.id);
      setComputers(rows => rows.filter(row => row.id !== computer.id));
      void loadDashboard();
      notify("Computer {computer} was deleted.", { computer: computerLabel });
    } catch (error) {
      setInstitutionError(error.message);
    }
  };
  const deleteFacultyRecord = async faculty => {
    if (!window.confirm(t("Permanently delete faculty {name}? Deletion is blocked while departments or students are linked.", { name: faculty.name }))) return;
    setInstitutionError("");
    try {
      await deleteFaculty(faculty.id);
      setFaculties(rows => rows.filter(row => row.id !== faculty.id));
      void loadDashboard();
      notify("Faculty {name} was deleted.", { name: faculty.name });
    } catch (error) {
      setInstitutionError(error.message);
    }
  };
  const deleteDepartmentRecord = async (facultyId, department) => {
    if (!window.confirm(t("Permanently delete department {name}? Deletion is blocked while students are linked.", { name: department.name }))) return;
    setInstitutionError("");
    try {
      await deleteDepartment(department.id);
      setFaculties(rows => rows.map(faculty => faculty.id === facultyId
        ? { ...faculty, departments: faculty.departments.filter(row => row.id !== department.id) }
        : faculty));
      void loadDashboard();
      notify("Department {name} was deleted.", { name: department.name });
    } catch (error) {
      setInstitutionError(error.message);
    }
  };
  const deleteAccount = async account => {
    const accountLabel = account.accountType === "customer" ? "customer account" : "staff account";
    if (!window.confirm(t("Permanently delete {accountType} for {name}? This action cannot be undone.", { accountType: t(accountLabel), name: account.name }))) return;
    setUsersError("");
    try {
      if (account.accountType === "customer") await deleteCustomerAccountApi(account.id);
      else await deleteUserApi(account.id);
      setUsers(rows => rows.filter(row => row.id !== account.id || row.accountType !== account.accountType));
      void loadTechnicians();
      notify("Account for {name} was deleted.", { name: account.name });
    } catch (error) {
      setUsersError(error.message);
    }
  };
  const issueTrackingId = async computer => {
    if (computer.trackingCodeIssued && !window.confirm(t("Reissuing this ID will invalidate the customer's current tracking ID. Continue?"))) return;
    setInstitutionError("");
    try {
      const { computer: updatedComputer, trackingCode } = await issueComputerTrackingIdApi(computer.id);
      setComputers(rows => rows.map(row => row.id === updatedComputer.id ? updatedComputer : row));
      notify("Give the customer this tracking ID: {code}", { code: trackingCode });
    } catch (error) {
      setInstitutionError(error.message);
    }
  };
  const submitAction = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    let completionNotice = { text: "{item} saved successfully.", values: { item: modal }, translatedValues: ["item"] };
    if (modal === "New Repair Ticket") {
      if (!newRepairRegistration && !selectedRepairStudentId) {
        setModalError("Select a registered student from the search results.");
        return;
      }
      if (repairAccessories.includes("Other") && !otherAccessoryDetails.trim()) {
        setModalError("Enter details for the other accessory.");
        return;
      }
      setRepairsError("");
      try {
        const accessories = repairAccessories.map(type => ({
          type: type === "Other" ? `Other: ${otherAccessoryDetails.trim()}` : type,
          color: ""
        }));
        let repair;
        if (newRepairRegistration) {
          const facultyId = form.get("facultyId");
          const departmentId = form.get("departmentId");
          const registration = await createRepairIntakeApi({
            student: {
              studentId: form.get("studentId"),
              fullName: form.get("fullName"),
              phone: form.get("phone"),
              semester: form.get("semester"),
              facultyId: facultyId === "__new__" ? null : facultyId,
              newFacultyName: facultyId === "__new__" ? form.get("newFacultyName") : null,
              departmentId: departmentId === "__new__" ? null : departmentId,
              newDepartmentName: departmentId === "__new__" ? form.get("newDepartmentName") : null
            },
            computer: {
              computerType: form.get("computerType"),
              brand: form.get("brand"),
              color: form.get("color")
            },
            repair: {
              category: form.get("category"),
              issue: form.get("issue"),
              description: form.get("description"),
              accessories,
              technicianUserId: form.get("technicianUserId") || null
            }
          });
          const { student, computer, createdStudent } = registration;
          repair = registration.repair;
          if (!computer.trackingCode) throw new Error("Repair saved, but no customer tracking ID was returned. Contact an administrator.");
          completionNotice = {
            text: createdStudent
              ? "Repair ticket {ticket} created with a new student record. Customer tracking ID: {code}"
              : "Repair ticket {ticket} created for the existing student. Customer tracking ID: {code}",
            values: { ticket: repair.ticket, code: computer.trackingCode },
            translatedValues: []
          };
          setComputers(rows => [computer, ...rows.filter(row => row.id !== computer.id)]);
          setRepairStudents(rows => rows.some(row => row.id === student.id)
            ? rows.map(row => row.id === student.id
              ? { id: student.id, fullName: student.fullName, faculty: student.faculty, department: student.department }
              : row)
            : [{ id: student.id, fullName: student.fullName, faculty: student.faculty, department: student.department }, ...rows]);
          if (user?.role === "admin") {
            setStudents(rows => rows.some(row => row.id === student.id)
              ? rows.map(row => row.id === student.id ? student : row)
              : [student, ...rows]);
          }
          void loadFaculties();
        } else {
          repair = await createRepairApi({
            studentRecordId: form.get("studentRecordId"),
            computerRecordId: form.get("computerRecordId"),
            category: form.get("category"),
            issue: form.get("issue"),
            description: form.get("description"),
            accessories,
            technicianUserId: form.get("technicianUserId") || null
          });
        }
        setRepairs(rows => [repair, ...rows]);
        void loadDashboard();
      } catch (error) {
        setRepairsError(error.message);
        return;
      }
    } else if (modal === "Create User") {
      setModalError("");
      try {
        const role = form.get("role");
        const input = role === "customer"
          ? {
            name: form.get("name"),
            username: form.get("username"),
            studentRecordId: form.get("studentRecordId") || null,
            password: form.get("password")
          }
          : {
            name: form.get("name"),
            email: form.get("email"),
            phone: form.get("phone"),
            password: form.get("password")
          };
        const created = role === "customer"
          ? await createCustomerAccountApi(input)
          : await createUserApi({ ...input, role });
        const account = { ...created, accountType: role === "customer" ? "customer" : "staff" };
        setUsers(rows => [...rows, account].sort((a, b) => a.name.localeCompare(b.name)));
        void loadTechnicians();
        if (role === "customer") void loadUsers();
      } catch (error) {
        setModalError(error.message);
        return;
      }
    } else if (modal === "Edit User") {
      setModalError("");
      try {
        const editingSelf = editingItem.accountType === "staff" && editingItem.id === authState?.user?.id;
        const input = editingItem.accountType === "customer" ? {
          name: form.get("name"),
          username: form.get("username"),
          studentRecordId: form.get("studentRecordId") || null,
          active: form.get("active") === "true",
          password: form.get("password") || undefined
        } : {
          name: form.get("name"),
          email: form.get("email"),
          phone: form.get("phone"),
          active: editingSelf ? editingItem.active : form.get("active") === "true",
          password: editingSelf ? undefined : (form.get("password") || undefined)
        };
        if (editingItem.accountType === "staff") {
          input.role = editingSelf ? editingItem.role : form.get("role");
        }
        const updated = editingItem.accountType === "customer"
          ? await updateCustomerAccountApi(editingItem.id, input)
          : await updateUserApi(editingItem.id, input);
        const account = { ...updated, accountType: editingItem.accountType };
        setUsers(rows => rows.map(row => row.id === account.id && row.accountType === account.accountType ? account : row));
        if (editingSelf) setAuthState(state => ({ ...state, user: { ...state.user, ...updated } }));
        if (editingItem.accountType === "staff") void loadTechnicians();
        else void loadUsers();
      } catch (error) {
        setModalError(error.message);
        return;
      }
    } else if (modal === "Add Faculty" || modal === "Edit Faculty") {
      setModalError("");
      try {
        const input = {
          name: form.get("name"),
          active: form.get("active") === "true"
        };
        const saved = editingItem
          ? await updateFaculty(editingItem.id, input)
          : await createFaculty(input);
        setFaculties(rows => editingItem
          ? rows.map(row => row.id === saved.id ? saved : row)
          : [...rows, saved].sort((a, b) => a.name.localeCompare(b.name)));
        void loadDashboard();
      } catch (error) {
        setModalError(error.message);
        return;
      }
    } else if (modal === "Add Department" || modal === "Edit Department") {
      setModalError("");
      try {
        const input = {
          facultyId: editingItem?.facultyId || form.get("facultyId"),
          name: form.get("name"),
          active: form.get("active") === "true"
        };
        const saved = editingItem
          ? await updateDepartment(editingItem.id, input)
          : await createDepartment(input);
        setFaculties(rows => rows.map(faculty => faculty.id === saved.facultyId
          ? { ...faculty, departments: editingItem
            ? faculty.departments.map(department => department.id === saved.id ? saved : department)
            : [...faculty.departments, saved].sort((a, b) => a.name.localeCompare(b.name)) }
          : faculty));
        void loadDashboard();
      } catch (error) {
        setModalError(error.message);
        return;
      }
    } else if (modal === "Register Student" || modal === "Edit Student") {
      setModalError("");
      try {
        const input = {
          studentId: form.get("studentId"),
          fullName: form.get("fullName"),
          facultyId: form.get("facultyId"),
          departmentId: form.get("departmentId"),
          phone: form.get("phone"),
          semester: form.get("semester")
        };
        const saved = editingItem
          ? await updateStudent(editingItem.id, input)
          : await createStudent(input);
        setStudents(rows => editingItem
          ? rows.map(row => row.id === saved.id ? saved : row)
          : [saved, ...rows]);
        void loadDashboard();
      } catch (error) {
        setModalError(error.message);
        return;
      }
    } else if (modal === "Add Computer" || modal === "Edit Computer") {
      setModalError("");
      try {
        if (editingItem) {
          const saved = await updateComputer(editingItem.id, {
            studentId: form.get("studentId"),
            computerType: form.get("computerType"),
            brand: form.get("brand"),
            color: form.get("color")
          });
          setComputers(rows => rows.map(row => row.id === saved.id ? saved : row));
        } else {
          const registration = await registerComputerWithStudent({
            student: {
              studentId: form.get("studentId"),
              fullName: form.get("fullName"),
              facultyId: form.get("facultyId"),
              departmentId: form.get("departmentId"),
              phone: form.get("phone"),
              semester: form.get("semester")
            },
            computer: {
              computerType: form.get("computerType"),
              brand: form.get("brand"),
              color: form.get("color")
            }
          });
          const { student, computer } = registration;
          if (!computer.trackingCode) throw new Error("Computer registered, but no customer tracking ID was returned. Contact an administrator before giving the computer to the customer.");
          completionNotice = {
            text: registration.createdStudent
              ? "Computer registered; the student was automatically added. Customer tracking ID: {code}"
              : "Computer registered and linked to the existing student. Customer tracking ID: {code}",
            values: { code: computer.trackingCode },
            translatedValues: []
          };
          setStudents(rows => rows.some(row => row.id === student.id)
            ? rows.map(row => row.id === student.id ? student : row)
            : [student, ...rows]);
          setComputers(rows => [computer, ...rows]);
          setRepairStudents(rows => rows.some(row => row.id === student.id)
            ? rows.map(row => row.id === student.id
              ? { id: student.id, fullName: student.fullName, faculty: student.faculty, department: student.department }
              : row)
            : [{ id: student.id, fullName: student.fullName, faculty: student.faculty, department: student.department }, ...rows]);
          void loadDashboard();
        }
      } catch (error) {
        setModalError(error.message);
        return;
      }
    }
    notify(completionNotice.text, completionNotice.values, completionNotice.translatedValues);
    setModal("");
  };

  const columns = {
    Repairs: [["ticket", "Ticket #"], ["student", "Student Name"], ["computer", "Device"], ["issue", "Issue"], ["category", "Category"], ["technician", "Assigned staff member"], ["receivedAt", "Received"], ["status", "Status"]],
    Students: [["studentId", "Student ID"], ["fullName", "Full Name"], ["faculty", "Faculty"], ["department", "Department"], ["phone", "Phone"], ["semester", "Semester"]],
    Computers: [["id", "Computer #"], ["computerType", "Type"], ["brand", "Brand"], ["color", "Color"], ["studentName", "Student"]],
    Users: [["name", "Name"], ["email", "Email / username"], ["phone", "Phone number"], ["role", "Role"], ["studentName", "Assigned student"], ["active", "Active"]]
  };
  const rowsForPage = page === "Repairs" ? repairs : page === "Students" ? students : page === "Computers" ? computers : page === "Users" ? users : [];
  const headings = columns[page];
  const user = authState?.user;
  const openRepairDetails = ticket => {
    const repair = repairs.find(row => row.ticket === ticket);
    setSelectedRepair(ticket);
    setSelectedRepairAssigneeId(repair?.technicianUserId ? String(repair.technicianUserId) : "");
    setRepairAssigneeError("");
    if (user?.role === "admin") void loadTechnicians();
  };
  const saveRepairAssignee = async repair => {
    setRepairAssigneeBusy(true);
    setRepairAssigneeError("");
    try {
      const updated = await updateRepairAssigneeApi(repair.ticket, selectedRepairAssigneeId);
      setRepairs(rows => rows.map(row => row.ticket === repair.ticket ? updated : row));
      setSelectedRepairAssigneeId(String(updated.technicianUserId));
      notify("{ticket} assigned to {name}.", { ticket: repair.ticket, name: updated.technician });
    } catch (error) {
      setRepairAssigneeError(error.message);
    } finally {
      setRepairAssigneeBusy(false);
    }
  };
  const canWorkRepairs = user?.role === "admin" || user?.role === "technician";
  const canManageInstitutions = user?.role === "admin";
  const canManageUsers = user?.role === "admin";
  const hasActionsColumn = (page === "Students" && canManageInstitutions)
    || (page === "Computers" && canWorkRepairs)
    || (page === "Repairs" && canManageInstitutions)
    || (page === "Users" && canManageUsers);
  const adminCount = users.filter(account => account.role === "admin").length;
  const editingOwnAccount = editingItem?.accountType === "staff" && editingItem.id === user?.id;
  const assignedStudentIds = new Set(users
    .filter(account => account.accountType === "customer" && account.id !== editingItem?.id && account.studentRecordId)
    .map(account => Number(account.studentRecordId)));
  const availableCustomerStudents = students.filter(student =>
    !assignedStudentIds.has(Number(student.id)) || Number(student.id) === Number(editingItem?.studentRecordId));
  const navigationByRole = {
    admin: navigation,
    technician: navigation.filter(([key]) => ["dashboard", "repairs", "computers"].includes(key)),
    viewer: navigation.filter(([key]) => ["dashboard", "repairs"].includes(key))
  };
  const visibleNavigation = user ? navigationByRole[user.role] || [] : [];
  const filteredRows = page === "Students" || page === "Computers"
    ? rowsForPage.filter(row => Object.values(row)
      .some(value => String(value ?? "").toLowerCase().includes(institutionSearch.toLowerCase())))
    : rowsForPage;
  const modalStudentFaculty = faculties.find(faculty => String(faculty.id) === String(selectedFacultyId));
  const modalDepartments = modalStudentFaculty?.departments
    .filter(department => department.active || department.id === editingItem?.departmentId) || [];
  const modalFaculties = faculties.filter(faculty => faculty.active || faculty.id === editingItem?.facultyId);
  const activeFaculties = faculties.filter(faculty => faculty.active);
  const repairComputers = selectedRepairStudentId
    ? computers.filter(computer => computer.studentId === Number(selectedRepairStudentId))
    : [];
  const selectedRepairComputer = repairComputers.find(computer => computer.id === Number(selectedRepairComputerId));
  const computerInformationFields = <>
    <label>{t("Computer type")}<select name="computerType" required value={selectedComputerType} onChange={event => {
      setSelectedComputerType(event.target.value);
      setSelectedComputerBrand("");
      setCustomComputerBrand("");
    }}>
      <option value="">{t("Select computer type")}</option>
      {computerTypeOptions.map(type => <option key={type} value={type}>{t(type)}</option>)}
      {selectedComputerType && !computerTypeOptions.includes(selectedComputerType) && <option value={selectedComputerType}>{selectedComputerType}</option>}
    </select></label>
    <label>{t("Brand")}<select required disabled={!selectedComputerType} value={selectedComputerBrand} onChange={event => {
      setSelectedComputerBrand(event.target.value);
      setCustomComputerBrand("");
    }}>
      <option value="">{t("Select a brand")}</option>
      {computerBrandOptions.map(brand => <option key={brand} value={brand}>{brand}</option>)}
      <option value="Other">{t("Other")}</option>
    </select></label>
    {selectedComputerBrand === "Other" && <label>{t("Brand name")}<input required maxLength="100" value={customComputerBrand} onChange={event => setCustomComputerBrand(event.target.value)} /></label>}
    <input type="hidden" name="brand" value={selectedComputerBrand === "Other" ? customComputerBrand : selectedComputerBrand} />
    <label>{t("Color")}<select required value={selectedComputerColor} onChange={event => {
      setSelectedComputerColor(event.target.value);
      setCustomComputerColor("");
    }}>
      <option value="">{t("Select a color")}</option>
      {computerColorOptions.map(color => <option key={color} value={color}>{t(color)}</option>)}
      <option value="Other">{t("Other")}</option>
    </select></label>
    {selectedComputerColor === "Other" && <label>{t("Color name")}<input required maxLength="60" value={customComputerColor} onChange={event => setCustomComputerColor(event.target.value)} /></label>}
    <input type="hidden" name="color" value={selectedComputerColor === "Other" ? customComputerColor : selectedComputerColor} />
  </>;
  const recentRepairs = dashboardSummary?.recentRepairs || repairs.slice(0, 7);
  const recentComputers = dashboardSummary?.recentComputers || [];
  const goToPage = target => {
    setPage(target);
    setMenuOpen(false);
    setNotificationsOpen(false);
    if (target === "Dashboard") {
      void loadRepairs();
      void loadDashboard();
    }
    if (target === "Reports" && user?.role === "admin") void loadReports();
    if (target === "Activity Logs" && user?.role === "admin") void loadLoginMonitoring();
    if (target === "Users" && user?.role === "admin") void loadUsers();
    if (target === "Faculties & Departments" && user?.role === "admin") void loadFaculties();
    if (target === "Students" && canManageInstitutions) {
      void loadStudents();
      void loadFaculties();
    }
    if (target === "Computers" && canWorkRepairs) void loadComputers();
  };
  const toggleNotifications = () => {
    const opening = !notificationsOpen;
    setNotificationsOpen(opening);
    if (opening) void Promise.all([loadRepairs(), loadDashboard()]);
  };
  const retryInstitutionData = () => {
    if (modal === "New Repair Ticket") {
      void loadComputers();
      setRepairStudentSearchRetry(value => value + 1);
      void loadTechnicians();
      void loadFaculties();
    } else if (page === "Faculties & Departments") void loadFaculties();
    else if (page === "Students") {
      void loadStudents();
      void loadFaculties();
    } else if (page === "Computers" || modal === "Add Computer" || modal === "Edit Computer") void loadComputers();
    else if (modal === "Register Student" || modal === "Edit Student") void loadFaculties();
  };
  const retrySession = async () => {
    setAuthLoading(true);
    setAuthError("");
    try {
      const state = await getSession();
      setAuthState(state);
      if (state.authenticated && state.user.role !== "customer") {
        await Promise.all([loadRepairs(), loadDashboard()]);
      }
    } catch (error) {
      setAuthError(error.message);
    } finally {
      setAuthLoading(false);
    }
  };
  const initials = user?.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "CA";

  if (authLoading) return <AuthScreen language={language} onLanguageChange={setLanguage} loading busy={false} error={authError} onRetry={retrySession} signup={signupMode} onSignupChange={setSignupMode} />;
  if (!authState) return <AuthScreen language={language} onLanguageChange={setLanguage} setupRequired={null} loading={false} busy={false} error={authError} onRetry={retrySession} signup={signupMode} onSignupChange={setSignupMode} />;
  if (!authState.authenticated || !user) return <AuthScreen language={language} onLanguageChange={setLanguage} setupRequired={authState.setupRequired} loading={false} busy={authBusy} error={authError} signup={signupMode} onSubmit={handleAuthSubmit} onRetry={retrySession} onSignupChange={setSignupMode} />;
  if (user.role === "customer") return <CustomerPortal
    language={language}
    onLanguageChange={setLanguage}
    user={user}
    onLogout={handleLogout}
    onLookup={handleCustomerLookup}
    trackingResult={trackingResult}
    trackingError={trackingError}
    trackingLoading={trackingLoading}
  />;

  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-logo"><Icon name="repair" size={23} /></div><div><strong>Caawiye Room</strong><small>SNU Computer Repair</small></div></div>
      <nav className="side-nav" aria-label={t("Main navigation")}>
        {visibleNavigation.map(([key, label]) => <button key={key} className={`nav-link ${page.toLowerCase() === label.toLowerCase() ? "selected" : ""}`} onClick={() => goToPage(label)}>
          <Icon name={key} /><span>{t(label)}</span>{key === "tracking" && <span className="external">↗</span>}
        </button>)}
      </nav>
      <div className="sidebar-profile"><span className="avatar">{initials}</span><div><strong>{user.name}</strong><small>{t(user.role === "admin" ? "Super Administrator" : user.role)}</small></div></div>
      <span className="version">v1.0.0</span>
    </aside>
    {menuOpen && <button className="mobile-scrim" aria-label={t("Close navigation")} onClick={() => setMenuOpen(false)} />}
    <div className="main-area">
      <header className="topbar">
        <button className="menu-toggle" aria-label={t("Toggle navigation")} onClick={() => setMenuOpen(value => !value)}>☰</button>
        <strong className="top-title">{t(page)}</strong>
        <div className="top-actions">
          <LanguageToggle language={language} onChange={setLanguage} />
          <div className="notifications-wrap">
            <button className="notification-button" aria-label={t("Notifications")} aria-expanded={notificationsOpen} onClick={toggleNotifications}>
              <Icon name="notification" />{notificationItems.length > 0 && <span className="notification-count">{notificationItems.length}</span>}
            </button>
            {notificationsOpen && <section className="notification-panel" aria-label={t("Recent repair updates")}>
              <div className="notification-heading"><h2>{t("Recent repair updates")}</h2><button type="button" aria-label={t("Close")} onClick={() => setNotificationsOpen(false)}>×</button></div>
              {repairsLoading && notificationItems.length === 0
                ? <p className="empty-state">{t("Loading repair tickets…")}</p>
                : notificationItems.length > 0 ? <ul>
                {notificationItems.map(repair => <li key={repair.ticket}>
                  <button type="button" className="notification-item" onClick={() => { openRepairDetails(repair.ticket); setNotificationsOpen(false); }}>
                    <span><strong>{repair.ticket}</strong> · {repair.student}</span>
                    <span className={`status status-${statusClass(repair.status)}`}>{t(repair.status)}</span>
                    <small>{t("Updated {date}", { date: new Date(repair.updatedAt || repair.receivedAt).toLocaleString(locale) })}</small>
                  </button>
                </li>)}
              </ul> : <p className="empty-state">{t("No repair notifications yet.")}</p>}
              <button type="button" className="notification-all" onClick={() => goToPage("Repairs")}>{t("View all repairs")}</button>
            </section>}
          </div>
          <div className="account-button"><span className="avatar">{initials}</span><span><strong>{user.name}</strong><small>{t(user.role === "admin" ? "Super Administrator" : user.role)}</small></span></div>
          <button className="logout-button" onClick={handleLogout}>{t("Sign out")}</button>
        </div>
      </header>
      <main className="content">
        {notice && <div className="notice" role="status">{noticeText}<button onClick={() => setNotice(null)} aria-label={t("Dismiss")}>×</button></div>}
        {authError && <div className="api-error" role="alert">{t(authError)}</div>}
        {page === "Dashboard" && dashboardError && <div className="api-error" role="alert">{t(dashboardError)}<button onClick={loadDashboard}>{t("Retry")}</button></div>}
        {repairsLoading && <div className="notice" role="status">{t("Loading repair tickets…")}</div>}
        {repairsError && <div className="api-error" role="alert">{t(repairsError)}{!modal && <button onClick={loadRepairs}>{t("Retry")}</button>}</div>}
        {page === "Users" && usersError && <div className="api-error" role="alert">{t(usersError)}<button onClick={loadUsers}>{t("Retry")}</button></div>}
        {page === "Users" && usersLoading && <div className="notice" role="status">{t("Loading user accounts…")}</div>}
        {page === "Activity Logs" && loginMonitoringLoading && <div className="notice" role="status">{t("Loading login activity…")}</div>}
        {page === "Activity Logs" && loginMonitoringError && <div className="api-error" role="alert">{t(loginMonitoringError)}<button onClick={loadLoginMonitoring}>{t("Retry")}</button></div>}
        {institutionError && <div className="api-error" role="alert">{t(institutionError)}<button onClick={retryInstitutionData}>{t("Retry")}</button></div>}
        {institutionLoading && <div className="notice" role="status">{t("Loading records…")}</div>}
        {page === "Dashboard" ? <>
          <div className="welcome"><h1>{t("Welcome back, {name}", { name: user.name })} <span aria-hidden="true">👋</span></h1><p>{t("Live totals from the repair center database")}</p></div>
          <section className="stats-grid" aria-label={t("Repair overview")}>
            {[
              ["Total Repairs", counts.total, "repairs", "teal"],
              ["Received", counts.received, "computers", "blue"],
              ["In Progress", counts.progress, "clock", "orange"],
              ["Completed", counts.completed, "check", "green"],
              ["Unrepairable", counts.unrepairable, "trend", "red"]
            ].map(([label, value, icon, color]) => <article className="stat-card" key={label}>
              <span className={`stat-icon ${color}`}><Icon name={icon} /></span><strong className="stat-value">{value}</strong><span className="stat-label">{t(label)}</span>
            </article>)}
          </section>
          <div className="dashboard-grid">
            <section className="panel recent-panel">
              <div className="panel-heading"><h2>{t("Recent Repairs")}</h2><button className="text-link" onClick={() => goToPage("Repairs")}>{t("View All")}</button></div>
              <div className="table-scroll"><table><thead><tr>{["Ticket #", "Student Name", "Faculty", "Category", "Status"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
                <tbody>{recentRepairs.map(row => <tr key={row.ticket}>
                  <td className="ticket-number">{row.ticket}</td><td className="student-name">{row.student}</td><td className="faculty-name">{row.faculty}</td>
                  <td><span className={`category category-${row.category.startsWith("Hardware") ? "hardware" : "software"}`}>{t(row.category)}</span></td>
                  <td><span className={`status status-${statusClass(row.status)}`}>{t(row.status)}</span></td>
                </tr>)}{recentRepairs.length === 0 && !repairsLoading && <tr><td colSpan="5">{t("No repair tickets have been registered.")}</td></tr>}</tbody></table></div>
            </section>
            <aside className="panel quick-panel">
              <h2>{t("Quick Actions")}</h2>
              {canWorkRepairs && <div className="quick-actions">
                <button className="quick-action primary-action" onClick={() => openAction("New Repair Ticket")}><Icon name="plus" />{t("New Repair Ticket")}</button>
                {user.role === "admin" && <button className="quick-action" onClick={() => openAction("Register Student")}><Icon name="students" />{t("Register Student")}</button>}
                {canWorkRepairs && <>
                  <button className="quick-action" onClick={() => openAction("Add Computer")}><Icon name="computers" />{t("Add Computer")}</button>
                </>}
              </div>}
              <div className="month-summary"><h3>{t("DATABASE TOTALS")}</h3>
                <p><i className="dot green-dot" />{t("Registered students")} <strong>{dashboardSummary?.students ?? "—"}</strong></p>
                <p><i className="dot orange-dot" />{t("Registered computers")} <strong>{dashboardSummary?.computers ?? "—"}</strong></p>
                <p><i className="dot gray-dot" />{t("Active faculties")} <strong>{dashboardSummary?.faculties ?? "—"}</strong></p>
              </div>
            </aside>
          </div>
          <section className="panel inventory-panel">
            <div className="panel-heading"><h2>{t("Registered Computers")}</h2>{canWorkRepairs && <button className="text-link" onClick={() => goToPage("Computers")}>{t("View All")}</button>}</div>
            <div className="table-scroll"><table><thead><tr>{["Computer #", "Student", "Type", "Brand", "Color"].map(label => <th key={label}>{t(label)}</th>)}</tr></thead>
              <tbody>{recentComputers.map(computer => <tr key={computer.id}>
                <td className="ticket-number">COMP-{String(computer.id).padStart(4, "0")}</td>
                <td>{computer.studentName || t("Restricted")}</td><td>{computer.computerType}</td><td>{computer.brand}</td><td>{computer.color}</td>
              </tr>)}{recentComputers.length === 0 && !institutionLoading && <tr><td colSpan="5">{t("No computers have been registered.")}</td></tr>}</tbody>
            </table></div>
          </section>
        </> : page === "Reports" && user?.role === "admin" ? <ReportsSection
          report={report}
          loading={reportLoading}
          error={reportError}
          from={reportFrom}
          to={reportTo}
          searches={reportSearches}
          onFromChange={setReportFrom}
          onToChange={setReportTo}
          onSearchChange={(key, value) => setReportSearches(current => ({ ...current, [key]: value }))}
          onSubmit={event => { event.preventDefault(); void loadReports(); }}
          onSearch={loadReports}
          onRetry={loadReports}
          t={t}
          locale={locale}
        /> : page === "Activity Logs" && user?.role === "admin" ? <LoginMonitoringSection
          monitoring={loginMonitoring}
          loading={loginMonitoringLoading}
          t={t}
          locale={locale}
          onRefresh={loadLoginMonitoring}
        /> : page === "Faculties & Departments" ? <section className="panel listing-panel">
          <div className="panel-heading"><h1>{t("Faculties & Departments")}</h1>
            <button className="primary-action small-action" onClick={() => openAction("Add Faculty")}><Icon name="plus" />{t("Add faculty")}</button>
          </div>
          <div className="organization-list">
            {faculties.map(faculty => <article className="organization-card" key={faculty.id}>
              <div className="organization-heading">
                <div><h2>{faculty.name}</h2><span className={`organization-state ${faculty.active ? "active" : ""}`}>{t(faculty.active ? "Active" : "Inactive")}</span></div>
                <div className="organization-actions">
                  <button className="small-action" onClick={() => openAction("Add Department", faculty)}>{t("Add department")}</button>
                  <button className="small-action" onClick={() => openAction("Edit Faculty", faculty)}>{t("Edit faculty")}</button>
                  <button className="small-action danger-action" onClick={() => deleteFacultyRecord(faculty)}>{t("Delete faculty")}</button>
                </div>
              </div>
              {faculty.departments.length > 0 ? <ul className="department-list">
                {faculty.departments.map(department => <li key={department.id}>
                  <span>{department.name}<small className={`organization-state ${department.active ? "active" : ""}`}>{t(department.active ? "Active" : "Inactive")}</small></span>
                  <div className="organization-actions">
                    <button className="small-action" onClick={() => openAction("Edit Department", department)}>{t("Edit")}</button>
                    <button className="small-action danger-action" onClick={() => deleteDepartmentRecord(faculty.id, department)}>{t("Delete")}</button>
                  </div>
                </li>)}
              </ul> : <p className="empty-state">{t("No departments yet.")}</p>}
            </article>)}
            {faculties.length === 0 && !institutionLoading && <p className="empty-state">{t("No faculties have been added. Add a faculty to start registering students.")}</p>}
          </div>
        </section> : headings ? <section className="panel listing-panel">
          <div className="panel-heading"><h1>{t(page)}</h1>
            {(page === "Students" || page === "Computers") && <div className="listing-actions">
              <input className="search-input" type="search" value={institutionSearch} onChange={event => setInstitutionSearch(event.target.value)} placeholder={t(page === "Students" ? "Search students" : "Search computers")} aria-label={t(page === "Students" ? "Search students" : "Search computers")} />
              {(page === "Students" && canManageInstitutions || page === "Computers" && canWorkRepairs) && <button className="primary-action small-action" onClick={() => openAction(page === "Students" ? "Register Student" : "Add Computer")}><Icon name="plus" />{t(page === "Students" ? "Add Student" : "Add Computer")}</button>}
            </div>}
            {page === "Users" && <button className="primary-action small-action" onClick={() => openAction("Create User")}><Icon name="plus" />{t("Add account")}</button>}
            {page === "Repairs" && canWorkRepairs && <button className="primary-action small-action" onClick={() => openAction("New Repair Ticket")}><Icon name="plus" />{t("New Repair Ticket")}</button>}
          </div>
          <div className="table-scroll"><table><thead><tr>{headings.map(([, title]) => <th key={title}>{t(title)}</th>)}{hasActionsColumn && <th>{t("Actions")}</th>}</tr></thead><tbody>
            {filteredRows.map((row, i) => <tr key={row.ticket || `${row.accountType || page}-${row.id || i}`}>{headings.map(([key]) => <td key={key}>
              {key === "ticket" ? <button className="ticket-open" onClick={() => openRepairDetails(row.ticket)}>{row[key]}</button>
                : key === "status" && page === "Repairs" ? <div className="repair-status-cell">
                  <span className={`status status-${statusClass(row[key])}`}>{t(row[key])}</span>
                  {canWorkRepairs && getAllowedStatusTransitions(row.status).length > 0 && <select aria-label={t("Update status for {ticket}", { ticket: row.ticket })} value="" onChange={event => updateRepairStatus(row.ticket, event.target.value)}>
                    <option value="">{t("Move to...")}</option>{getAllowedStatusTransitions(row.status).map(status => <option key={status} value={status}>{t(status)}</option>)}
                  </select>}
                  {canWorkRepairs && ["Completed", "Unrepairable"].includes(row.status) && (row.returnedAt
                    ? <small className="pickup-status">{t("Picked up {date}", { date: new Date(row.returnedAt).toLocaleDateString(locale) })}</small>
                    : <button className="small-action pickup-action" onClick={() => markRepairReturned(row.ticket)}>{t("Record customer pickup")}</button>)}
                </div>
                : key === "status" ? <span className={`status status-${statusClass(row[key])}`}>{t(row[key])}</span>
                : key === "receivedAt" ? new Date(row[key]).toLocaleDateString(locale)
                : key === "id" && page === "Computers" ? `COMP-${String(row.id).padStart(4, "0")}`
                : key === "active" ? t(row[key] ? "Yes" : "No")
                : key === "phone" && page === "Users" ? row.phone || "—"
                : key === "role" ? t(row[key] === "admin" ? "Super Administrator" : row[key])
                : key === "studentName" && page === "Users" ? row[key] || "—"
                : row[key]}</td>)}{(page === "Students" && canManageInstitutions || page === "Computers" && canWorkRepairs) && <td>
                {page === "Students" && <button className="small-action" onClick={() => openAction("Edit Student", row)}>{t("Edit")}</button>}
                  {page === "Students" && <button className="small-action danger-action" onClick={() => deleteStudentRecord(row)}>{t("Delete")}</button>}
                  {page === "Computers" && <>{canManageInstitutions && <button className="small-action" onClick={() => openAction("Edit Computer", row)}>{t("Edit")}</button>}<button className="small-action" onClick={() => issueTrackingId(row)}>{t(row.trackingCodeIssued ? "Reissue tracking ID" : "Issue tracking ID")}</button>{canManageInstitutions && <button className="small-action danger-action" onClick={() => deleteComputerRecord(row)}>{t("Delete")}</button>}</>}
                </td>}
                {page === "Repairs" && canManageInstitutions && <td><button className="small-action danger-action" onClick={() => deleteRepairRecord(row)}>{t("Delete ticket")}</button></td>}
                {page === "Users" && canManageUsers && <td>
                  <button className="small-action" onClick={() => openAction("Edit User", row)}>{t("Manage")}</button>
                  {!(row.accountType === "staff" && row.id === user.id) && <button className="small-action danger-action" onClick={() => deleteAccount(row)}>{t("Delete")}</button>}
                </td>}</tr>)}
            {page === "Repairs" && repairs.length === 0 && !repairsLoading && <tr><td colSpan={headings.length + Number(hasActionsColumn)}>{t("No repair tickets have been registered.")}</td></tr>}
            {page === "Users" && users.length === 0 && !usersLoading && <tr><td colSpan={headings.length + Number(hasActionsColumn)}>{t("No user accounts to display.")}</td></tr>}
            {(page === "Students" || page === "Computers") && filteredRows.length === 0 && !institutionLoading && <tr><td colSpan={headings.length + ((page === "Students" && canManageInstitutions || page === "Computers" && canWorkRepairs) ? 1 : 0)}>{t(institutionSearch ? "No matching records." : page === "Students" ? "No students have been registered." : "No computers have been registered.")}</td></tr>}
          </tbody></table></div>
        </section> : <section className="panel simple-section"><div className="section-icon"><Icon name={navigation.find(([key, label]) => label === page)?.[0] || "about"} size={28} /></div><h1>{t(page)}</h1><p>{t("This section is ready for your repair center records and workflows.")}</p>{page === "Reports" && <div className="report-stats">{[["Repairs recorded", counts.total], ["Students registered", dashboardSummary?.students ?? "—"], ["Computers tracked", dashboardSummary?.computers ?? "—"]].map(([label, value]) => <div key={label}><span>{t(label)}</span><strong>{value}</strong></div>)}</div>}</section>}
      </main>
    </div>
    {modal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setModal(""); }}>
      <form className="modal" onSubmit={submitAction}>
        <div className="modal-heading"><h2>{t(modal)}</h2><button type="button" aria-label={t("Close")} onClick={() => setModal("")}>×</button></div>
        {modal === "New Repair Ticket" ? <>
          <label>{t("Intake type")}<select value={newRepairRegistration ? "new" : "existing"} onChange={event => {
            setNewRepairRegistration(event.target.value === "new");
            setSelectedRepairStudentId("");
            setSelectedRepairStudent(null);
            setSelectedRepairComputerId("");
            setRepairStudentSearch("");
          }}><option value="existing">{t("Use registered student and computer")}</option><option value="new">{t("Register student and computer with repair")}</option></select></label>
          {newRepairRegistration ? <>
            <h3 className="form-section-title">{t("Student information")}</h3>
            <label>{t("Student ID")}<input name="studentId" required maxLength="80" /></label>
            <label>{t("Full name")}<input name="fullName" required maxLength="160" /></label>
            <label>{t("Faculty")}<select name="facultyId" required value={selectedFacultyId} onChange={event => {
              const value = event.target.value;
              setSelectedFacultyId(value);
              setSelectedDepartmentId(value === "__new__" ? "__new__" : "");
            }}><option value="">{t("Select a faculty")}</option>{activeFaculties.map(faculty => <option key={faculty.id} value={faculty.id}>{faculty.name}</option>)}<option value="__new__">{t("+ Add a faculty")}</option></select></label>
            {selectedFacultyId === "__new__" && <label>{t("New faculty name")}<input name="newFacultyName" required maxLength="160" /></label>}
            <label>{t("Department")}<select name="departmentId" required value={selectedDepartmentId} onChange={event => setSelectedDepartmentId(event.target.value)}><option value="">{t("Select a department")}</option>{modalDepartments.filter(department => department.active).map(department => <option key={department.id} value={department.id}>{department.name}</option>)}<option value="__new__">{t("+ Add a department")}</option></select></label>
            {selectedDepartmentId === "__new__" && <label>{t("New department name")}<input name="newDepartmentName" required maxLength="160" /></label>}
            <label>{t("Phone number")}<input name="phone" required maxLength="40" placeholder="+252 ..." /></label>
            <label>{t("Semester")}<input name="semester" required maxLength="80" placeholder={t("e.g. Semester 1")} /></label>
            <h3 className="form-section-title">{t("Computer information")}</h3>
            {computerInformationFields}
          </> : <>
            <div className="repair-student-search">
              <label htmlFor="repair-student-search-input">{t("Student record")}</label>
              {selectedRepairStudent ? <>
                <div className="student-search-selection">
                  <div>
                    <strong>{selectedRepairStudent.fullName}</strong>
                    <span>{t("Student ID")}: {selectedRepairStudent.studentId}</span>
                    <span>{t("College")}: {selectedRepairStudent.faculty} · {t("Department")}: {selectedRepairStudent.department}</span>
                    {selectedRepairStudent.phone && <span>{t("Phone number")}: {selectedRepairStudent.phone}</span>}
                  </div>
                  <button type="button" className="small-action" onClick={() => {
                    setSelectedRepairStudentId("");
                    setSelectedRepairStudent(null);
                    setSelectedRepairComputerId("");
                    setRepairStudentSearch("");
                    setModalError("");
                  }}>{t("Change student")}</button>
                </div>
                <input type="hidden" name="studentRecordId" value={selectedRepairStudentId} />
              </> : <>
                <input
                  id="repair-student-search-input"
                  type="search"
                  autoComplete="off"
                  value={repairStudentSearch}
                  placeholder={t("Search by name, Student ID, or phone")}
                  aria-controls="repair-student-search-results"
                  aria-expanded={repairStudents.length > 0}
                  onChange={event => {
                    setRepairStudentSearch(event.target.value);
                    setModalError("");
                  }}
                />
                {repairStudentSearchLoading && <p className="student-search-status" role="status">{t("Searching students…")}</p>}
                {repairStudentSearchError && <p className="form-error student-search-status" role="alert">
                  {t(repairStudentSearchError)}
                  <button type="button" className="text-link" onClick={() => setRepairStudentSearchRetry(value => value + 1)}>{t("Retry search")}</button>
                </p>}
                {!repairStudentSearch && <small className="password-help">{t("Type a name, Student ID, or phone number to find a registered student.")}</small>}
                {!!repairStudentSearch && !repairStudentSearchLoading && !repairStudentSearchError && repairStudents.length === 0 && <p className="student-search-status">{t("No registered students match your search.")}</p>}
                {repairStudents.length > 0 && <div className="student-search-results" id="repair-student-search-results" role="list">
                  {repairStudents.map(student => <button
                    key={student.id}
                    type="button"
                    className="student-search-result"
                    role="listitem"
                    onClick={() => {
                      setSelectedRepairStudent(student);
                      setSelectedRepairStudentId(String(student.id));
                      setSelectedRepairComputerId("");
                      setRepairStudentSearch("");
                      setModalError("");
                    }}
                  >
                    <strong>{student.fullName}</strong>
                    <span>{t("Student ID")}: {student.studentId} · {t("Phone number")}: {student.phone}</span>
                    <span>{t("College")}: {student.faculty} · {t("Department")}: {student.department}</span>
                  </button>)}
                </div>}
              </>}
            </div>
            <label>{t("Registered computer")}<select
              key={selectedRepairStudentId}
              name="computerRecordId"
              required
              value={selectedRepairComputerId}
              onChange={event => setSelectedRepairComputerId(event.target.value)}
            ><option value="">{t("Select one of this student’s computers")}</option>{repairComputers.map(computer => <option key={computer.id} value={computer.id}>COMP-{String(computer.id).padStart(4, "0")} · {computer.computerType} · {computer.brand}</option>)}</select></label>
            {repairComputers.length === 0 && selectedRepairStudentId && <p className="student-search-status">{t("This student has no registered computers yet. Register a computer before creating a repair ticket.")}</p>}
            {selectedRepairComputer && <div className="student-search-selection repair-computer-summary">
              <div>
                <strong>{t("Computer information")}</strong>
                <span>{t("Computer number")}: COMP-{String(selectedRepairComputerId).padStart(4, "0")}</span>
                <span>{t("Type")}: {selectedRepairComputer.computerType}</span>
                <span>{t("Brand")}: {selectedRepairComputer.brand}</span>
                <span>{t("Color")}: {selectedRepairComputer.color}</span>
              </div>
            </div>}
          </>}
          <label>{t("Repair category")}<select name="category"><option value="Hardware">{t("Hardware")}</option><option value="Software">{t("Software")}</option><option value="Hardware &amp; Software">{t("Hardware & Software")}</option></select></label>
          <label>{t("Issue summary")}<input name="issue" required placeholder={t("Briefly describe the issue")} /></label>
          <label>{t("Issue details")}<textarea name="description" required rows="3" placeholder={t("Describe the reported problem")} /></label>
          <fieldset className="accessory-section">
            <legend>{t("Items brought with computer (optional)")}</legend>
            <p>{t("Select the accessories brought with the computer.")}</p>
            <div className="accessory-options">
              {repairAccessoryOptions.map(accessory => <label key={accessory}>
                <input
                  type="checkbox"
                  checked={repairAccessories.includes(accessory)}
                  onChange={() => setRepairAccessories(items => items.includes(accessory)
                    ? items.filter(item => item !== accessory)
                    : [...items, accessory])}
                />
                {t(accessory)}
              </label>)}
            </div>
            {repairAccessories.includes("Other") && <label>{t("Other accessory details")}<input
              required
              maxLength="73"
              value={otherAccessoryDetails}
              onChange={event => setOtherAccessoryDetails(event.target.value)}
            /></label>}
          </fieldset>
          {user?.role === "admin"
            ? <label>{t("Assigned to")}<select name="technicianUserId" required value={selectedRepairAssigneeId} onChange={event => setSelectedRepairAssigneeId(event.target.value)}>
              <option value="" disabled>{t("Choose an assignee")}</option>
              {technicians.map(assignee => <option key={assignee.id} value={assignee.id}>{assignee.name} · {t(assignee.role === "admin" ? "Administrator" : "technician")}</option>)}
            </select></label>
            : <p className="password-help">{t("This repair will be automatically assigned to you.")}</p>}
        </> : modal === "Add Faculty" || modal === "Edit Faculty" ? <>
          <label>{t("Faculty name")}<input name="name" required maxLength="160" defaultValue={editingItem?.name || ""} /></label>
          {editingItem && <label>{t("Status")}<select name="active" defaultValue={String(editingItem.active)}><option value="true">{t("Active")}</option><option value="false">{t("Inactive")}</option></select></label>}
        </> : modal === "Add Department" || modal === "Edit Department" ? <>
          {!editingItem && <label>{t("Faculty")}<select name="facultyId" required defaultValue={selectedFacultyId}><option value="" disabled>{t("Select a faculty")}</option>{activeFaculties.map(faculty => <option key={faculty.id} value={faculty.id}>{faculty.name}</option>)}</select></label>}
          <label>{t("Department name")}<input name="name" required maxLength="160" defaultValue={editingItem?.name || ""} /></label>
          {editingItem && <label>{t("Status")}<select name="active" defaultValue={String(editingItem.active)}><option value="true">{t("Active")}</option><option value="false">{t("Inactive")}</option></select></label>}
        </> : modal === "Register Student" || modal === "Edit Student" ? <>
          <label>{t("Full name")}<input name="fullName" required maxLength="160" defaultValue={editingItem?.fullName || ""} /></label>
          <label>{t("Student ID")}<input name="studentId" required maxLength="80" defaultValue={editingItem?.studentId || ""} /></label>
          <label>{t("Faculty")}<select name="facultyId" required value={selectedFacultyId} onChange={event => { setSelectedFacultyId(event.target.value); setSelectedDepartmentId(""); }}><option value="">{t("Select a faculty")}</option>{modalFaculties.map(faculty => <option key={faculty.id} value={faculty.id}>{faculty.name}</option>)}</select></label>
          <label>{t("Department")}<select name="departmentId" required value={selectedDepartmentId} onChange={event => setSelectedDepartmentId(event.target.value)}><option value="">{t("Select a department")}</option>{modalDepartments.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
          <label>{t("Phone number")}<input name="phone" required maxLength="40" defaultValue={editingItem?.phone || ""} placeholder="+252 ..." /></label>
          <label>{t("Semester")}<input name="semester" required maxLength="80" defaultValue={editingItem?.semester || ""} placeholder={t("e.g. Semester 1")} /></label>
        </> : modal === "Add Computer" ? <>
          <h3 className="form-section-title">{t("Student information")}</h3>
          <label>{t("Student ID")}<input name="studentId" required maxLength="80" /></label>
          <label>{t("Full name")}<input name="fullName" required maxLength="160" /></label>
          <label>{t("Faculty")}<select name="facultyId" required value={selectedFacultyId} onChange={event => { setSelectedFacultyId(event.target.value); setSelectedDepartmentId(""); }}><option value="">{t("Select a faculty")}</option>{activeFaculties.map(faculty => <option key={faculty.id} value={faculty.id}>{faculty.name}</option>)}</select></label>
          <label>{t("Department")}<select name="departmentId" required value={selectedDepartmentId} onChange={event => setSelectedDepartmentId(event.target.value)}><option value="">{t("Select a department")}</option>{modalDepartments.filter(department => department.active).map(department => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
          <label>{t("Phone number")}<input name="phone" required maxLength="40" placeholder="+252 ..." /></label>
          <label>{t("Semester")}<input name="semester" required maxLength="80" placeholder={t("e.g. Semester 1")} /></label>
          <h3 className="form-section-title">{t("Computer information")}</h3>
          {computerInformationFields}
        </> : modal === "Edit Computer" ? <>
          <label>{t("Student")}<select name="studentId" required value={selectedStudentId} onChange={event => setSelectedStudentId(event.target.value)}><option value="">{t("Select a student")}</option>{students.map(student => <option key={student.id} value={student.id}>{student.fullName} · {student.studentId}</option>)}</select></label>
          {computerInformationFields}
        </> : modal === "Create User" ? <>
          {newAccountRole !== "customer" && <label>{t("Full name")}<input name="name" autoComplete="name" required minLength="2" maxLength="120" /></label>}
          {newAccountRole === "customer"
            ? <>
              <label>{t("Username")}<input name="username" autoComplete="username" required minLength="3" maxLength="254" pattern="\S+" /></label>
              <label>{t("Assigned student")}<select name="studentRecordId" defaultValue=""><option value="">{t("No student assigned")}</option>{availableCustomerStudents.map(student => <option key={student.id} value={student.id}>{student.fullName} · {student.studentId}</option>)}</select></label>
            </>
            : <label>{t("Email")}<input name="email" type="email" autoComplete="username" required maxLength="254" /></label>}
          {newAccountRole !== "customer" && <label>{t("Phone number")}<input name="phone" autoComplete="tel" required={newAccountRole === "admin" || newAccountRole === "technician"} maxLength="40" /></label>}
          <label>{t(newAccountRole === "customer" ? "Four-digit customer PIN" : "Temporary password")}<input
            name="password"
            type="password"
            autoComplete="new-password"
            inputMode={newAccountRole === "customer" ? "numeric" : undefined}
            pattern={newAccountRole === "customer" ? "[0-9]{4}" : undefined}
            placeholder={newAccountRole === "customer" ? "0000" : undefined}
            required
            minLength={newAccountRole === "customer" ? 4 : 12}
            maxLength={newAccountRole === "customer" ? 4 : 128}
          /></label>
          <label>{t("Role")}<select name="role" value={newAccountRole} onChange={event => setNewAccountRole(event.target.value)}>
            <option value="technician">{t("technician")}</option>
            <option value="viewer">{t("Staff viewer")}</option>
            <option value="customer">{t("Customer")}</option>
            {adminCount < 2 && <option value="admin">{t("Super Administrator")}</option>}
          </select></label>
          {newAccountRole === "admin" && <small className="password-help">{t("{count}/2 Super Administrator accounts provisioned.", { count: adminCount })}</small>}
          <small className="password-help">{t(newAccountRole === "customer" ? "Customer accounts sign in with a username and four-digit PIN, then use a tracking code to check repair status." : "Deliver the initial password through a separate secure channel.")}</small>
        </> : modal === "Edit User" ? <>
          <label>{t("Full name")}<input name="name" required minLength="2" maxLength="120" defaultValue={editingItem?.name || ""} /></label>
          {editingItem?.accountType === "customer"
            ? <>
              <label>{t("Username")}<input name="username" required minLength="3" maxLength="254" pattern="\S+" defaultValue={editingItem?.username || editingItem?.email || ""} /></label>
              <label>{t("Assigned student")}<select name="studentRecordId" defaultValue={editingItem?.studentRecordId || ""}><option value="">{t("No student assigned")}</option>{availableCustomerStudents.map(student => <option key={student.id} value={student.id}>{student.fullName} · {student.studentId}</option>)}</select></label>
            </>
            : <>
              <label>{t("Email")}<input name="email" type="email" required maxLength="254" defaultValue={editingItem?.email || ""} /></label>
              <label>{t("Phone number")}<input name="phone" autoComplete="tel" required={editingItem?.role === "admin" || editingItem?.role === "technician"} maxLength="40" defaultValue={editingItem?.phone || ""} /></label>
              {editingOwnAccount
                ? <small className="password-help">{t("Your Super Administrator role and active status are protected to prevent lockout.")}</small>
                : <label>{t("Role")}<select name="role" defaultValue={editingItem?.role || "viewer"}>
                  <option value="technician">{t("technician")}</option>
                  <option value="viewer">{t("Staff viewer")}</option>
                  {(adminCount < 2 || editingItem?.role === "admin") && <option value="admin">{t("Super Administrator")}</option>}
                </select></label>}
            </>}
          {!editingOwnAccount && <label>{t("Account status")}<select name="active" defaultValue={String(editingItem?.active ?? true)}>
            <option value="true">{t("Active")}</option>
            <option value="false">{t("Inactive")}</option>
          </select></label>}
          {!editingOwnAccount && <label>{t(editingItem?.accountType === "customer" ? "New four-digit customer PIN (optional)" : "New password (optional)")}<input
            name="password"
            type="password"
            autoComplete="new-password"
            inputMode={editingItem?.accountType === "customer" ? "numeric" : undefined}
            pattern={editingItem?.accountType === "customer" ? "[0-9]{4}" : undefined}
            minLength={editingItem?.accountType === "customer" ? 4 : 12}
            maxLength={editingItem?.accountType === "customer" ? 4 : 128}
          /></label>}
          {!editingOwnAccount && <small className="password-help">{t("Leave the password blank to keep it unchanged.")}</small>}
        </> : null}
        {modal === "New Repair Ticket" && repairsError && <p className="form-error" role="alert">{t(repairsError)}</p>}
        {modalError && <p className="form-error" role="alert">{t(modalError)}</p>}
        {institutionError && <p className="form-error" role="alert">{t(institutionError)}</p>}
        <div className="modal-actions"><button type="button" className="cancel-button" onClick={() => setModal("")}>{t("Cancel")}</button><button type="submit" className="primary-action">{t("Save")}</button></div>
      </form>
    </div>}
    {selectedRepair && (() => {
      const repair = repairs.find(row => row.ticket === selectedRepair);
      if (!repair) return null;
      return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setSelectedRepair(""); }}>
        <section className="modal detail-modal" role="dialog" aria-modal="true" aria-labelledby="repair-detail-title">
          <div className="modal-heading"><h2 id="repair-detail-title">{repair.ticket}</h2><button type="button" aria-label={t("Close")} onClick={() => setSelectedRepair("")}>×</button></div>
          <dl className="repair-details">
            {[["Student", repair.student], ["Faculty", repair.faculty], ["Computer", repair.computer], ["Items brought", repair.accessories?.length ? repair.accessories.map(item => item.color ? `${item.type} · ${item.color}` : item.type).join(", ") : "None"], ["Category", t(repair.category)], ["Issue", repair.issue], ["Description", repair.description], ["Assigned staff member", repair.technician], ["Staff phone", repair.technicianPhone], ["Received", new Date(repair.receivedAt).toLocaleString(locale)], ["Customer pickup", repair.returnedAt ? new Date(repair.returnedAt).toLocaleString(locale) : "Not recorded"], ["Last updated", new Date(repair.updatedAt).toLocaleString(locale)]].map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{value || "—"}</dd></div>)}
          </dl>
          {canManageInstitutions && <form className="repair-assignment-form" onSubmit={event => {
            event.preventDefault();
            void saveRepairAssignee(repair);
          }}>
            <label>{t("Assign to")}<select required value={selectedRepairAssigneeId} onChange={event => setSelectedRepairAssigneeId(event.target.value)}>
              <option value="">{t("Choose an assignee")}</option>
              {technicians.map(assignee => <option key={assignee.id} value={assignee.id}>{assignee.name} · {t(assignee.role === "admin" ? "Administrator" : "technician")}</option>)}
            </select></label>
            {repairAssigneeError && <p className="form-error" role="alert">{t(repairAssigneeError)}</p>}
            <button className="small-action" type="submit" disabled={repairAssigneeBusy || !selectedRepairAssigneeId}>
              {t(repairAssigneeBusy ? "Saving assignment…" : "Save assignment")}
            </button>
          </form>}
          <div className="history-heading"><h3>{t("Status history")}</h3><span className={`status status-${statusClass(repair.status)}`}>{t(repair.status)}</span></div>
          <ol className="status-history">{repair.statusHistory.map((entry, index) => <li key={`${entry.changedAt}-${index}`}><strong>{t(entry.status)}</strong><time>{new Date(entry.changedAt).toLocaleString(locale)}</time><small>{translateRepairHistoryNote(language, entry.note)}</small></li>)}</ol>
        </section>
      </div>;
    })()}
  </div>;
}

createRoot(document.getElementById("root")).render(<App />);
