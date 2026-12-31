import test from "node:test";
import assert from "node:assert/strict";
import { createTrackingCode, trackingCodeHash } from "./trackingCodes.js";

test("tracking codes are four digits and skip codes already in use", () => {
  const usedHashes = new Set([trackingCodeHash("0042")]);
  const code = createTrackingCode(usedHashes);

  assert.match(code, /^\d{4}$/);
  assert.notEqual(code, "0042");
});

test("tracking code allocation reports when the four-digit space is full", () => {
  const usedHashes = new Set(
    Array.from({ length: 10_000 }, (_value, index) =>
      trackingCodeHash(String(index).padStart(4, "0")))
  );

  assert.equal(createTrackingCode(usedHashes), null);
});

test("tracking code hashes accept existing long codes during the transition", () => {
  const legacyCode = "CRW-0123-4567-89AB-CDEF-0123-4567-89AB-CDEF";

  assert.equal(trackingCodeHash(legacyCode), trackingCodeHash(legacyCode.toLowerCase().replace(/-/g, "")));
  assert.equal(trackingCodeHash("CRW-INVALID"), null);
});
