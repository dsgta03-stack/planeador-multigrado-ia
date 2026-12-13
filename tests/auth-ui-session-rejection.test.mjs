import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { authFailureDisposition } from "../lib/consolidation-r1/ui/auth-ui.mjs";

test("definitive Auth rejection clears, expired access token refreshes, transient failure preserves", () => {
  assert.equal(authFailureDisposition({ status: 401 }), "clear");
  assert.equal(authFailureDisposition({ status: 403 }), "clear");
  assert.equal(authFailureDisposition({ status: 401, tokenExpired: true }), "refresh");
  assert.equal(authFailureDisposition({ status: 400, code: "invalid_grant" }), "clear");
  assert.equal(authFailureDisposition({ status: 503 }), "preserve");
  assert.equal(authFailureDisposition({ name: "TypeError" }), "preserve");
});

test("Auth UI validates all API routes and limits refresh/validation duplication", async () => {
  const source = await readFile("lib/consolidation-r1/ui/auth-ui.mjs", "utf8");
  assert.match(source, /ensureSession\(\{validate:true\}\)/);
  assert.match(source, /if\(validationPromise\)return validationPromise/);
  assert.match(source, /if\(refreshPromise\)return refreshPromise/);
  assert.match(source, /VALIDATION_CACHE_MS = 15000/);
  assert.match(source, /authFailureDisposition\(e\)/);
  assert.match(source, /saveSession\(null\).*La sesi/);
});
