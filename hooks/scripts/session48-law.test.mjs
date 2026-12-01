// 1.159.0: DISC-211 — helper and wrapped-parent sessions are archived by a sweep at session
// start and at wrap, not only by the parent that dispatched them.
// Run: node --test hooks/scripts/session48-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const flat = (p) => read(p).replace(/\s+/g, " ");

test("release: 1.159.0 has its CHANGED.txt entry with the encoded line", () => {
  const entry = read("CHANGED.txt").split("\n\n").find((e) => e.startsWith("1.159.0 — "));
  assert.ok(entry);
  assert.ok(entry.includes("encoded: 1.159.0 — backlog DISC-211"));
});
