import { createHash, randomInt } from "node:crypto";

const codeSpaceSize = 10_000;

export function trackingCodeHash(value) {
  if (typeof value !== "string") return null;
  const normalized = value.toUpperCase().replace(/[-\s]/g, "");
  if (!/^\d{4}$/.test(normalized) && !/^CRW[0-9A-F]{32}$/.test(normalized)) return null;
  return createHash("sha256").update(normalized).digest("hex");
}

export function createTrackingCode(usedHashes) {
  const start = randomInt(codeSpaceSize);
  for (let offset = 0; offset < codeSpaceSize; offset++) {
    const code = String((start + offset) % codeSpaceSize).padStart(4, "0");
    if (!usedHashes.has(trackingCodeHash(code))) return code;
  }
  return null;
}
