import { createPostgresDatabase } from "./postgresDatabase.js";
import { runPostgresMigrations } from "./runMigrations.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required to run PostgreSQL migrations.");

const database = createPostgresDatabase(process.env.DATABASE_URL);
try {
  await runPostgresMigrations(database);
  console.log("PostgreSQL migrations are current.");
} finally {
  await database.close();
}
