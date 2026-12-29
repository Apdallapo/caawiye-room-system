import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initialRepairs } from "../src/repairFixtures.js";
import { createApp } from "./app.js";
import { createRepairRepository, removeFixtureRepairs } from "./repairRepository.js";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const databasePath = process.env.DB_PATH
  ? resolve(process.env.DB_PATH)
  : resolve(projectRoot, "data", "repair-center.sqlite");
mkdirSync(dirname(databasePath), { recursive: true });

function getSessionSecret() {
  if (process.env.SESSION_SECRET) {
    if (process.env.SESSION_SECRET.length < 32) {
      throw new Error("SESSION_SECRET must contain at least 32 characters.");
    }
    return process.env.SESSION_SECRET;
  }
  const secretPath = `${databasePath}.session-secret`;
  if (existsSync(secretPath)) return readFileSync(secretPath, "utf8").trim();
  const secret = randomBytes(48).toString("hex");
  try {
    writeFileSync(secretPath, secret, { encoding: "utf8", flag: "wx", mode: 0o600 });
    return secret;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    return readFileSync(secretPath, "utf8").trim();
  }
}

const database = new Database(databasePath);
database.pragma("journal_mode = WAL");
createRepairRepository(database);
const removedDemoRepairs = removeFixtureRepairs(database, initialRepairs);
if (removedDemoRepairs > 0) {
  console.log(`Removed ${removedDemoRepairs} known demo repair tickets.`);
}
const app = createApp(database, {
  sessionSecret: getSessionSecret(),
  secureCookies: process.env.NODE_ENV === "production"
});

const port = Number(process.env.PORT || 3001);
const server = app.listen(port, "127.0.0.1", () => {
  console.log(`Repair API listening on http://127.0.0.1:${port}`);
  console.log(`SQLite database: ${databasePath}`);
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
