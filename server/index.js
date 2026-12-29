import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initialRepairs } from "../src/repairFixtures.js";
import { createApp } from "./app.js";
import { createRepairRepository, removeFixtureRepairs } from "./repairRepository.js";
import { createPostgresDatabase } from "./postgresDatabase.js";
import { runPostgresMigrations } from "./runMigrations.js";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const production = process.env.NODE_ENV === "production";
const usePostgres = Boolean(process.env.DATABASE_URL);
if (production && !usePostgres) {
  throw new Error("DATABASE_URL is required in production; SQLite fallback is disabled.");
}
if (production && !process.env.APP_ORIGIN) {
  throw new Error("APP_ORIGIN is required in production for same-origin request validation.");
}

function getAppOrigin() {
  if (!process.env.APP_ORIGIN) return undefined;
  const origin = new URL(process.env.APP_ORIGIN);
  if (
    production
    && (origin.protocol !== "https:"
      || origin.username
      || origin.password
      || origin.pathname !== "/"
      || origin.search
      || origin.hash)
  ) {
    throw new Error("APP_ORIGIN must be an HTTPS origin without a path in production.");
  }
  return origin.origin;
}

const appOrigin = getAppOrigin();
const trustProxyHops = production ? Number(process.env.TRUST_PROXY_HOPS || 1) : false;
if (production && (!Number.isInteger(trustProxyHops) || trustProxyHops < 1 || trustProxyHops > 5)) {
  throw new Error("TRUST_PROXY_HOPS must be an integer from 1 to 5 in production.");
}
if ((production || usePostgres)
  && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
  throw new Error("SESSION_SECRET of at least 32 characters is required for PostgreSQL and production.");
}

function getSessionSecret(databasePath) {
  if (process.env.SESSION_SECRET) {
    if (process.env.SESSION_SECRET.length < 32) {
      throw new Error("SESSION_SECRET must contain at least 32 characters.");
    }
    return process.env.SESSION_SECRET;
  }
  if (production || !databasePath) {
    throw new Error("SESSION_SECRET is required when PostgreSQL or production is enabled.");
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

let database;
let databasePath = null;
if (usePostgres) {
  database = createPostgresDatabase(process.env.DATABASE_URL);
  await runPostgresMigrations(database);
} else {
  databasePath = process.env.DB_PATH
    ? resolve(process.env.DB_PATH)
    : resolve(projectRoot, "data", "repair-center.sqlite");
  mkdirSync(dirname(databasePath), { recursive: true });
  database = new Database(databasePath);
  database.pragma("journal_mode = WAL");
  createRepairRepository(database);
  const removedDemoRepairs = removeFixtureRepairs(database, initialRepairs);
  if (removedDemoRepairs > 0) {
    console.log(`Removed ${removedDemoRepairs} known demo repair tickets.`);
  }
}

const app = createApp(database, {
  sessionSecret: getSessionSecret(databasePath),
  secureCookies: production,
  trustProxy: trustProxyHops,
  allowedOrigin: appOrigin
});

const port = Number(process.env.PORT || 3001);
const host = production ? "0.0.0.0" : "127.0.0.1";
const server = app.listen(port, host, () => {
  console.log(`Repair API listening on port ${port}`);
  console.log(usePostgres ? "PostgreSQL database ready." : `SQLite database: ${databasePath}`);
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(async error => {
    if (error) {
      console.error("Could not close the HTTP server cleanly.", error);
      process.exitCode = 1;
    }
    try {
      app.locals.sessionStore.close?.();
      await database.close();
    } catch (closeError) {
      console.error("Could not close the database cleanly.", closeError);
      process.exitCode = 1;
    }
    process.exit();
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
