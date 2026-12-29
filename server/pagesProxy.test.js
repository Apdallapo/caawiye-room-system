import test from "node:test";
import assert from "node:assert/strict";
import { onRequest } from "../functions/api/[[path]].js";

test("Pages API proxy forwards the browser request and upstream session cookie", async t => {
  const originalFetch = globalThis.fetch;
  let forwardedRequest;
  globalThis.fetch = async request => {
    forwardedRequest = request;
    return new Response("{}", {
      status: 200,
      headers: { "set-cookie": "caawiye.sid=test; Secure; HttpOnly; SameSite=Lax" }
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const request = new Request("https://repair.example.test/api/repairs?q=1", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: "caawiye.sid=browser-cookie",
      "cf-connecting-ip": "192.0.2.10"
    },
    body: JSON.stringify({ issue: "screen" })
  });
  const response = await onRequest({
    request,
    env: { RENDER_API_ORIGIN: "https://caawiye-api.onrender.com" }
  });

  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /Secure/i);
  assert.equal(forwardedRequest.url, "https://caawiye-api.onrender.com/api/repairs?q=1");
  assert.equal(forwardedRequest.headers.get("cookie"), "caawiye.sid=browser-cookie");
  assert.equal(forwardedRequest.headers.get("x-forwarded-host"), "repair.example.test");
  assert.equal(forwardedRequest.headers.get("x-forwarded-for"), "192.0.2.10");
  assert.deepEqual(await forwardedRequest.json(), { issue: "screen" });
});

test("Pages API proxy rejects unconfigured or unsafe upstream origins", async () => {
  const request = new Request("https://repair.example.test/api/health");
  const missing = await onRequest({ request, env: {} });
  assert.equal(missing.status, 503);
  const unsafe = await onRequest({
    request,
    env: { RENDER_API_ORIGIN: "http://localhost:3001" }
  });
  assert.equal(unsafe.status, 500);
});
