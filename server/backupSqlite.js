import Database from "better-sqlite3";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const sourcePath = process.env.DB_PATH;
const backupPath = process.env.SQLITE_BACKUP_PATH;
if (!sourcePath) throw new Error("Set DB_PATH to the SQLite database to back up.");
if (!backupPath) throw new Error("Set SQLITE_BACKUP_PATH to a new backup file path.");

const source = new Database(resolve(sourcePath), { readonly: true, fileMustExist: true });
const destinationPath = resolve(backupPath);
if (destinationPath === resolve(sourcePath)) {
  source.close();
  throw new Error("The backup destination must differ from the source database.");
}
if (existsSync(destinationPath)) {
  source.close();
  throw new Error("The backup destination already exists; choose a new path.");
}

mkdirSync(dirname(destinationPath), { recursive: true });
try {
  await source.backup(destinationPath);
  const verification = new Database(destinationPath, { readonly: true, fileMustExist: true });
  try {
    const result = verification.pragma("quick_check");
    if (result.length !== 1 || result[0].quick_check !== "ok") {
      throw new Error("SQLite backup failed its quick integrity check.");
    }
  } finally {
    verification.close();
  }
  console.log("SQLite online backup created.");
} finally {
  source.close();
}
