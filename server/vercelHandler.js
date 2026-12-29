import { createApp } from "./app.js";
import { createPostgresDatabase } from "./postgresDatabase.js";
import { PostgresSessionStore } from "./postgresSessionStore.js";
import { runPostgresMigrations } from "./runMigrations.js";

function getRequiredEnvironment(environment) {
  const databaseUrl = environment.DATABASE_URL;
  const sessionSecret = environment.SESSION_SECRET;
  const appOriginValue = environment.APP_ORIGIN;

  if (!databaseUrl) throw new Error("DATABASE_URL is required for the Vercel API.");
  if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET of at least 32 characters is required for the Vercel API.");
  }
  if (!appOriginValue) throw new Error("APP_ORIGIN is required for the Vercel API.");

  let appOrigin;
  try {
    const parsedOrigin = new URL(appOriginValue);
    if (
      parsedOrigin.protocol !== "https:"
      || parsedOrigin.username
      || parsedOrigin.password
      || parsedOrigin.pathname !== "/"
      || parsedOrigin.search
      || parsedOrigin.hash
    ) {
      throw new Error();
    }
    appOrigin = parsedOrigin.origin;
  } catch {
    throw new Error("APP_ORIGIN must be an HTTPS origin without a path.");
  }

  return { databaseUrl, sessionSecret, appOrigin };
}

export function createVercelHandler({
  environment = process.env,
  createDatabase = createPostgresDatabase,
  runMigrations = runPostgresMigrations,
  buildApp = createApp
} = {}) {
  let appPromise;

  async function initializeApp() {
    const { databaseUrl, sessionSecret, appOrigin } = getRequiredEnvironment(environment);
    const database = createDatabase(databaseUrl, {
      max: 1,
      idleTimeoutMillis: 10_000
    });

    try {
      await runMigrations(database);
      const sessionStore = new PostgresSessionStore(database, { cleanupIntervalMs: 0 });
      return buildApp(database, {
        sessionSecret,
        secureCookies: true,
        trustProxy: 1,
        allowedOrigin: appOrigin,
        sessionStore
      });
    } catch (error) {
      try {
        await database.close();
      } catch (closeError) {
        throw new AggregateError(
          [error, closeError],
          "Vercel API initialization failed and the database pool could not be closed."
        );
      }
      throw error;
    }
  }

  return async function vercelHandler(request, response) {
    if (!appPromise) {
      appPromise = initializeApp().catch(error => {
        appPromise = undefined;
        throw error;
      });
    }
    const app = await appPromise;
    return app(request, response);
  };
}
