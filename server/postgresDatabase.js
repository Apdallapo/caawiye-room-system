import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";

const { Pool } = pg;
const transactionContext = new AsyncLocalStorage();

export function createPostgresDatabase(connectionString, poolOptions = {}) {
  if (!connectionString) throw new Error("DATABASE_URL is required for PostgreSQL.");

  const pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 10_000,
    ...poolOptions
  });
  pool.on("error", error => {
    console.error("Unexpected PostgreSQL pool error.", error);
  });

  let savepointId = 0;
  const database = {
    dialect: "postgres",
    query(text, values = []) {
      const client = transactionContext.getStore();
      return (client || pool).query(text, values);
    },
    async transaction(callback) {
      const currentClient = transactionContext.getStore();
      if (currentClient) {
        const savepoint = `nested_${++savepointId}`;
        await currentClient.query(`SAVEPOINT ${savepoint}`);
        try {
          const result = await callback();
          await currentClient.query(`RELEASE SAVEPOINT ${savepoint}`);
          return result;
        } catch (error) {
          try {
            await currentClient.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
            await currentClient.query(`RELEASE SAVEPOINT ${savepoint}`);
          } catch (rollbackError) {
            throw new AggregateError(
              [error, rollbackError],
              "PostgreSQL nested transaction failed and could not be rolled back."
            );
          }
          throw error;
        }
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await transactionContext.run(client, callback);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            "PostgreSQL transaction failed and could not be rolled back."
          );
        }
        throw error;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
    async withClient(callback) {
      const currentClient = transactionContext.getStore();
      if (currentClient) return callback(currentClient);
      const client = await pool.connect();
      try {
        return await callback(client);
      } finally {
        client.release();
      }
    }
  };

  return database;
}
