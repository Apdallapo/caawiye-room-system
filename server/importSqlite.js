import Database from "better-sqlite3";
import { resolve } from "node:path";
import { createPostgresDatabase } from "./postgresDatabase.js";
import { runPostgresMigrations } from "./runMigrations.js";

const sourcePath = process.env.SQLITE_IMPORT_PATH || process.env.DB_PATH;
const connectionString = process.env.DATABASE_URL;
const apply = process.argv.includes("--apply");
const tableNames = [
  "users", "customer_accounts", "faculties", "departments", "students",
  "computers", "repair_tickets", "repair_status_history", "repair_accessories",
  "repair_ticket_counters", "sessions"
];

if (!sourcePath) throw new Error("Set SQLITE_IMPORT_PATH to a consistent SQLite backup file.");
if (!connectionString) throw new Error("DATABASE_URL is required for the PostgreSQL import target.");

const source = new Database(resolve(sourcePath), { readonly: true, fileMustExist: true });
const target = createPostgresDatabase(connectionString);

function sourceTableExists(name) {
  return Boolean(source.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
  ).get(name));
}

function sourceRows(name) {
  return sourceTableExists(name) ? source.prepare(`SELECT * FROM "${name}"`).all() : [];
}

function assertSafeId(id, table) {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
    throw new Error(`Cannot import an invalid or out-of-range identifier from ${table}.`);
  }
}

function bool(value) {
  return Boolean(value);
}

function normalizeRepair(row, history) {
  const normalized = {
    ...row,
    faculty: row.faculty ?? row.college,
    returned_at: row.returned_at ?? null,
    student_record_id: row.student_record_id ?? null,
    computer_record_id: row.computer_record_id ?? null,
    technician_user_id: row.technician_user_id ?? null
  };
  if (normalized.status !== "Returned") return normalized;
  const ticketHistory = history.filter(entry => entry.repair_id === row.id);
  const outcome = ticketHistory
    .filter(entry => ["Completed", "Unrepairable"].includes(entry.status))
    .sort((left, right) => right.id - left.id)[0];
  if (!outcome) {
    throw new Error(`Cannot import repair ${row.id}: returned ticket has no completed outcome in history.`);
  }
  const pickup = ticketHistory
    .filter(entry => entry.status === "Returned")
    .sort((left, right) => right.id - left.id)[0];
  normalized.status = outcome.status;
  normalized.returned_at = normalized.returned_at || pickup?.changed_at || normalized.updated_at;
  return normalized;
}

async function targetHasRecords() {
  const counts = {};
  for (const table of tableNames) {
    const { rows } = await target.query(`SELECT COUNT(*)::integer AS count FROM ${table}`);
    counts[table] = rows[0].count;
  }
  return Object.values(counts).some(count => count > 0);
}

async function insertRows(table, columns, records) {
  for (const record of records) {
    const values = columns.map(column => record[column] ?? null);
    const placeholders = values.map((_, index) => `$${index + 1}`).join(", ");
    const columnList = columns.map(column => `"${column}"`).join(", ");
    await target.query(`INSERT INTO "${table}" (${columnList}) VALUES (${placeholders})`, values);
  }
}

async function setIdentitySequences() {
  for (const table of [
    "users", "customer_accounts", "faculties", "departments", "students",
    "computers", "repair_tickets", "repair_status_history", "repair_accessories"
  ]) {
    await target.query(`
      SELECT setval(
        pg_get_serial_sequence($1, 'id'),
        COALESCE(MAX(id), 1),
        COUNT(*) > 0
      )
      FROM "${table}"
    `, [table]);
  }
}

async function verifyImportedIds(datasets) {
  for (const [table, records] of Object.entries(datasets)) {
    const { rows } = await target.query(`SELECT id FROM "${table}" ORDER BY id`);
    const expectedIds = records.map(record => record.id).sort((left, right) => left - right);
    if (
      rows.length !== expectedIds.length
      || rows.some((row, index) => row.id !== expectedIds[index])
    ) {
      throw new Error(`PostgreSQL import verification failed for ${table} identifiers.`);
    }
  }
}

try {
  const integrity = source.pragma("quick_check");
  if (integrity.length !== 1 || integrity[0].quick_check !== "ok") {
    throw new Error("SQLite source backup failed its quick integrity check.");
  }
  if (!sourceTableExists("repair_tickets")) {
    throw new Error("SQLite source does not contain the repair ticket schema.");
  }
  await runPostgresMigrations(target);

  const facultyTable = sourceTableExists("faculties") ? "faculties" : "colleges";
  const faculties = sourceRows(facultyTable).map(row => ({
    id: row.id,
    name: row.name,
    active: bool(row.active ?? 1),
    created_at: row.created_at
  }));
  const departments = sourceRows("departments").map(row => ({
    id: row.id,
    faculty_id: row.faculty_id ?? row.college_id,
    name: row.name,
    active: bool(row.active ?? 1),
    created_at: row.created_at
  }));
  const students = sourceRows("students").map(row => ({
    id: row.id,
    student_id: row.student_id,
    full_name: row.full_name,
    faculty_id: row.faculty_id ?? row.college_id,
    department_id: row.department_id,
    phone: row.phone,
    semester: row.semester,
    created_at: row.created_at
  }));
  const computers = sourceRows("computers").map(row => ({
    id: row.id,
    student_id: row.student_id,
    computer_type: row.computer_type,
    brand: row.brand,
    color: row.color,
    created_at: row.created_at,
    tracking_code_hash: row.tracking_code_hash ?? null
  }));
  const users = sourceRows("users").map(row => ({
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone ?? "",
    password_hash: row.password_hash,
    role: row.role,
    active: bool(row.active ?? 1),
    created_at: row.created_at
  }));
  const customers = sourceRows("customer_accounts").map(row => ({
    id: row.id,
    name: row.name,
    email: row.email,
    password_hash: row.password_hash,
    active: bool(row.active ?? 1),
    created_at: row.created_at
  }));
  const history = sourceRows("repair_status_history");
  const repairs = sourceRows("repair_tickets").map(row => normalizeRepair(row, history));
  const accessories = sourceRows("repair_accessories");
  const datasets = {
    users,
    customer_accounts: customers,
    faculties,
    departments,
    students,
    computers,
    repair_tickets: repairs,
    repair_status_history: history,
    repair_accessories: accessories
  };

  for (const [table, records] of Object.entries(datasets)) {
    for (const record of records) assertSafeId(record.id, table);
  }
  const counts = Object.fromEntries(Object.entries(datasets).map(([table, records]) => [table, records.length]));
  if (await targetHasRecords()) {
    throw new Error("Import target is not empty. Import only into a clean PostgreSQL database.");
  }
  console.log(`${apply ? "Import preflight" : "Dry run"} record counts:`, counts);
  console.log("Existing sessions are intentionally not copied; users will sign in again.");

  if (!apply) {
    console.log("No records were imported. Review the counts, then rerun with --apply to import into an empty target.");
  } else {
    await target.transaction(async () => {
      await insertRows("users",
        ["id", "name", "email", "phone", "password_hash", "role", "active", "created_at"], users);
      await insertRows("customer_accounts",
        ["id", "name", "email", "password_hash", "active", "created_at"], customers);
      await insertRows("faculties", ["id", "name", "active", "created_at"], faculties);
      await insertRows("departments",
        ["id", "faculty_id", "name", "active", "created_at"], departments);
      await insertRows("students",
        ["id", "student_id", "full_name", "faculty_id", "department_id", "phone", "semester", "created_at"], students);
      await insertRows("computers",
        ["id", "student_id", "computer_type", "brand", "color", "created_at", "tracking_code_hash"], computers);
      await insertRows("repair_tickets", [
        "id", "ticket", "student", "faculty", "computer", "category", "issue", "description",
        "technician", "status", "received_at", "updated_at", "returned_at", "student_record_id",
        "computer_record_id", "technician_user_id"
      ], repairs);
      await insertRows("repair_status_history",
        ["id", "repair_id", "status", "changed_at", "note"], history);
      await insertRows("repair_accessories",
        ["id", "repair_id", "type", "color"], accessories);
      const years = new Map();
      for (const repair of repairs) {
        const match = /^CR-(\d{4})-(\d+)$/.exec(repair.ticket);
        if (!match) continue;
        const year = Number(match[1]);
        const number = Number(match[2]);
        years.set(year, Math.max(years.get(year) || 0, number));
      }
      for (const [year, currentValue] of years) {
        await target.query(`
          INSERT INTO repair_ticket_counters (year, current_value) VALUES ($1, $2)
        `, [year, currentValue]);
      }
      await verifyImportedIds(datasets);
      await setIdentitySequences();
    });
    console.log("Import completed. Verify PostgreSQL counts and application behavior before cutover.");
  }
} finally {
  source.close();
  await target.close();
}
