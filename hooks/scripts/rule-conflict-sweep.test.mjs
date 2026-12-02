// Lesson intake step 1: a sweep for wording that permits a lesser or interim version (operator 2 Dec 2026).
// Run: node --test hooks/scripts/rule-conflict-sweep.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { sweep, classify, TERMS } from "./rule-conflict-sweep.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("terms catch the wording that allowed a lesser version, and not plain code words", () => {
  for (const t of ["ship a stopgap", "an interim build", "a temporary patch", "labelled temporary", "patch now, rebuild later", "the quick fix first", "use it for now", "until then use the plain text"])
    assert.ok(Object.values(TERMS).some((re) => re.test(t)), t);
  for (const t of ["a fallback parameter", "the root cause", "a temporary file path"]) assert.ok(!Object.values(TERMS).some((re) => re.test(t)), t);
});

test("a sweep reads markdown only, skips tests, CHANGED and archives, and classify applies the allowlist", () => {
  const d = mkdtempSync(join(tmpdir(), "rcs-"));
  mkdirSync(join(d, "skills", "x"), { recursive: true });
  mkdirSync(join(d, "archive"));
  writeFileSync(join(d, "skills", "x", "SKILL.md"), "ok\nship the quick fix first\n");
  writeFileSync(join(d, "skills", "x", "code.mjs"), "// stopgap\n");
  writeFileSync(join(d, "CHANGED.txt"), "stopgap\n");
  writeFileSync(join(d, "archive", "old.md"), "stopgap\n");
  const hits = sweep([{ dir: d, label: "plugin:" }]);
  assert.deepEqual(hits.map((h) => [h.file, h.line, h.term]), [["plugin:skills/x/SKILL.md", 2, "quick fix"]]);
  assert.equal(classify(hits, []).open.length, 1);
  assert.equal(classify(hits, [{ path: "plugin:skills/x/", term: "*", reason: "r" }]).open.length, 0);
});

test("the plugin itself has no unsettled hit, and every allowlist entry names a reason", () => {
  const allow = JSON.parse(readFileSync(join(root, "meta", "rule-sweep-allow.json"), "utf8")).allow;
  for (const a of allow) assert.ok(a.path && a.term && a.reason, JSON.stringify(a));
  const { open } = classify(sweep([{ dir: root, label: "plugin:" }]), allow);
  assert.deepEqual(open.map((h) => `${h.file}:${h.line} [${h.term}]`), [], "settle each hit in the edit that caused it, or record it in meta/rule-sweep-allow.json with its reason");
});
