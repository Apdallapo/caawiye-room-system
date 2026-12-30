import test from "node:test";
import assert from "node:assert/strict";
import { createApiEntryPoint } from "./index.js";

test("Vercel API entry restores the captured route and preserves request query", async () => {
  let receivedUrl;
  const handler = createApiEntryPoint(request => {
    receivedUrl = request.url;
  });
  const request = { url: "/api/index?apiPath=auth%2Fsession&filter=active" };

  await handler(request, {});

  assert.equal(receivedUrl, "/api/auth/session?filter=active");
});

test("Vercel API entry forwards requests without a captured route unchanged", async () => {
  let receivedUrl;
  const handler = createApiEntryPoint(request => {
    receivedUrl = request.url;
  });
  const request = { url: "/api/index?filter=active" };

  await handler(request, {});

  assert.equal(receivedUrl, "/api/index?filter=active");
});
