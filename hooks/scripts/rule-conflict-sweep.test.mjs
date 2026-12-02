// Lesson intake step 1: a sweep for wording that permits a lesser or interim version (operator 2 Dec 2026).
// Run: node --test hooks/scripts/rule-conflict-sweep.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { sweep, classify, stale, TERMS } from "./rule-conflict-sweep.mjs";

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
  assert.equal(classify(hits, [{ path: "plugin:skills/x/SKILL.md", term: "*", match: "ship the quick fix first", reason: "r" }]).open.length, 0);
});

test("an entry excuses one line only: another line in the same file stays open, and a pin on an edited line goes stale", () => {
  const d = mkdtempSync(join(tmpdir(), "rcs-"));
  writeFileSync(join(d, "a.md"), "this describes the old interim state\nship an interim build\n");
  const hits = sweep([{ dir: d, label: "plugin:" }]);
  const allow = [{ path: "plugin:a.md", term: "*", match: "this describes the old interim state", reason: "r" }];
  assert.deepEqual(classify(hits, allow).open.map((h) => h.line), [2]);
  assert.equal(stale(hits, allow, ["plugin:"]).length, 0);
  writeFileSync(join(d, "a.md"), "this describes the old interim state, but an interim build may ship\nship an interim build\n");
  assert.equal(classify(sweep([{ dir: d, label: "plugin:" }]), allow).open.length, 2, "an appended clause on a pinned line is a new hit");
  writeFileSync(join(d, "a.md"), "rewritten\n");
  assert.equal(stale(sweep([{ dir: d, label: "plugin:" }]), allow, ["plugin:"]).length, 1);
});

test("--vault reads rulings, coordinator docs, CLAUDE.md and every project brief, and exits 1 on an open hit", () => {
  const plugin = mkdtempSync(join(tmpdir(), "rcs-p-")), vault = mkdtempSync(join(tmpdir(), "rcs-v-"));
  mkdirSync(join(vault, "projects", "portfolio"), { recursive: true });
  mkdirSync(join(vault, "projects", "portfolio", "decisions"));
  writeFileSync(join(vault, "projects", "portfolio", "portfolio-brief.md"), "ship a stopgap\n");
  writeFileSync(join(vault, "projects", "portfolio", "decisions", "d.md"), "for now\n");
  const run = () => spawnSync(process.execPath, [join(root, "hooks", "scripts", "rule-conflict-sweep.mjs"), "--plugin", plugin, "--vault", vault], { encoding: "utf8" });
  let r = run();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /portfolio-brief\.md:1 \[stopgap\]/);
  assert.doesNotMatch(r.stdout, /decisions/);
  writeFileSync(join(vault, "projects", "portfolio", "portfolio-brief.md"), "ok\n");
  r = run();
  assert.equal(r.status, 0, r.stdout);
});

test("the plugin itself has no unsettled hit, and every allowlist entry names a reason", () => {
  const allow = JSON.parse(readFileSync(join(root, "meta", "rule-sweep-allow.json"), "utf8")).allow;
  for (const a of allow) assert.ok(a.path && a.term && a.match && a.reason, `an entry pins a line: ${JSON.stringify(a)}`);
  const hits = sweep([{ dir: root, label: "plugin:" }]);
  assert.deepEqual(stale(hits, allow, ["plugin:"]).map((a) => `${a.path} ${a.match}`), [], "an allowlist entry pins a line that is gone: remove or re-pin it");
  const { open } = classify(hits, allow);
  assert.deepEqual(open.map((h) => `${h.file}:${h.line} [${h.term}]`), [], "settle each hit in the edit that caused it, or record it in meta/rule-sweep-allow.json with its reason");
});

test("a phrase wrapped across two lines is one hit, at its first line; 'named gap' counts", () => {
  const d = mkdtempSync(join(tmpdir(), "rcs-"));
  writeFileSync(join(d, "a.md"), "attach numbers or name the\ngap; field budgets stay\nthe named gap is shipped\n");
  assert.deepEqual(sweep([{ dir: d, label: "plugin:" }]).map((h) => [h.line, h.term]), [[1, "name the gap"], [3, "name the gap"]]);
});

test("the gap family is caught in any word order: the gap named, name the gaps, flag the gap, naming the gap", () => {
  for (const t of ["or the gap named.", "name the gaps and carry on", "flag the gap and ship", "naming the gap is enough", "surfaced with the gap flagged", "the gap is named", "flagging the gap", "list each gap", "state the gap"])
    assert.ok(TERMS["name the gap"].test(t), t);
  for (const t of ["a gap in the wall", "the namespace gap analysis table"]) assert.ok(!TERMS["name the gap"].test(t), t);
});
