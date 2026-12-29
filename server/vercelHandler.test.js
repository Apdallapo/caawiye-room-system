import test from "node:test";
import assert from "node:assert/strict";
import { createVercelHandler } from "./vercelHandler.js";

const validEnvironment = {
  DATABASE_URL: "postgresql://user:password@example.test/database",
  SESSION_SECRET: "vercel-test-session-secret-long-enough-123",
  APP_ORIGIN: "https://repair.example.test",
  NODE_ENV: "production"
};

test("Vercel handler validates required production configuration", async () => {
  const missingVariables = [
    ["DATABASE_URL", /DATABASE_URL is required/],
    ["SESSION_SECRET", /SESSION_SECRET of at least 32 characters is required/],
    ["APP_ORIGIN", /APP_ORIGIN is required/]
  ];
  for (const [key, message] of missingVariables) {
    const environment = { ...validEnvironment };
    delete environment[key];
    const handler = createVercelHandler({ environment });
    await assert.rejects(handler({}, {}), message);
  }

  const handler = createVercelHandler({
    environment: { ...validEnvironment, APP_ORIGIN: "http://repair.example.test" }
  });
  await assert.rejects(handler({}, {}), /APP_ORIGIN must be an HTTPS origin/);
});

test("Vercel initializes PostgreSQL once and forwards API requests to the shared Express app", async () => {
  let databaseCreations = 0;
  let migrationRuns = 0;
  const received = [];
  const handler = createVercelHandler({
    environment: validEnvironment,
    createDatabase: (connectionString, options) => {
      databaseCreations += 1;
      assert.equal(connectionString, validEnvironment.DATABASE_URL);
      assert.equal(options.max, 1);
      assert.equal(options.idleTimeoutMillis, 10_000);
      return { close: async () => {} };
    },
    runMigrations: async () => {
      migrationRuns += 1;
    },
    buildApp: (_database, options) => {
      assert.equal(options.sessionSecret, validEnvironment.SESSION_SECRET);
      assert.equal(options.secureCookies, true);
      assert.equal(options.trustProxy, 1);
      assert.equal(options.allowedOrigin, validEnvironment.APP_ORIGIN);
      assert.equal(options.sessionStore.cleanupTimer, null);
      return (request, response) => {
        received.push(request.url);
        response.statusCode = 200;
        response.end("ok");
      };
    }
  });

  for (const path of ["/api/health", "/api/repairs"]) {
    let body = "";
    await handler({ url: path }, {
      end(value) {
        body = value;
      }
    });
    assert.equal(body, "ok");
  }

  assert.deepEqual(received, ["/api/health", "/api/repairs"]);
  assert.equal(databaseCreations, 1);
  assert.equal(migrationRuns, 1);
});
