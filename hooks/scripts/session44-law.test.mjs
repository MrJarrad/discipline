// 1.155.0: DISC-216 — a helper session's return reaches its parent.
// Run: node --test hooks/scripts/session44-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const flat = (p) => read(p).replace(/\s+/g, " ");
const HR = "skills/routing/references/HARD-RULES.md";

test("release: 1.155.0 has its CHANGED.txt entry with the encoded line", () => {
  const entry = read("CHANGED.txt").split("\n\n").find((e) => e.startsWith("1.155.0 — "));
  assert.ok(entry);
  assert.match(entry, /\nencoded: 1\.155\.0 — /);
});
