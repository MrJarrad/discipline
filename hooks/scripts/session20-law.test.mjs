// 1.130.0 (backlog 154): "Needed from you" is scoped to the session's projects.
// Run: node --test hooks/scripts/session20-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");

test("1.130.0 CHANGED entry", () => {
  assert.match(flat("CHANGED.txt"), /1\.130\.0 — `2026-10-11-1130-queue-scope`: backlog 154.*encoded:/);
});
