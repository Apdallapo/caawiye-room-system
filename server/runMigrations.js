import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const migrationDirectory = join(dirname(fileURLToPath(import.meta.url)), "migrations");
const migrationLock = 719320241;

export async function runPostgresMigrations(database) {
  await database.withClient(async client => {
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock($1)", [migrationLock]);
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      const files = [
        "001_initial_schema.sql",
        "002_customer_student_links.sql",
        "003_staff_phone.sql",
        "004_login_activity.sql"
      ];
      for (const file of files) {
        const alreadyApplied = await client.query(
          "SELECT 1 FROM schema_migrations WHERE version = $1",
          [file]
        );
        if (alreadyApplied.rowCount > 0) continue;

        const migration = await readFile(join(migrationDirectory, file), "utf8");
        await client.query(migration);
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
      }
      await client.query("COMMIT");
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          "PostgreSQL migration failed and could not be rolled back."
        );
      }
      throw error;
    }
  });
}
