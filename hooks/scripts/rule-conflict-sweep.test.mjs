// Lesson intake step 1: a sweep for wording that permits a lesser or interim version (operator 2 Dec 2026).
// Run: node --test hooks/scripts/rule-conflict-sweep.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { sweep, TERMS } from "./rule-conflict-sweep.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("terms catch the wording that allowed a lesser version, and not plain code words", () => {
  for (const t of ["ship a stopgap", "an interim build", "a temporary patch", "labelled temporary", "patch now, rebuild later", "the quick fix first", "use it for now", "until then use the plain text"])
    assert.ok(Object.values(TERMS).some((re) => re.test(t)), t);
  for (const t of ["a fallback parameter", "the root cause", "a temporary file path"]) assert.ok(!Object.values(TERMS).some((re) => re.test(t)), t);
});

test("a sweep reads markdown only and skips tests, CHANGED and archives", () => {
  const d = mkdtempSync(join(tmpdir(), "rcs-"));
  mkdirSync(join(d, "skills", "x"), { recursive: true });
  mkdirSync(join(d, "archive"));
  writeFileSync(join(d, "skills", "x", "SKILL.md"), "ok\nship the quick fix first\n");
  writeFileSync(join(d, "skills", "x", "code.mjs"), "// stopgap\n");
  writeFileSync(join(d, "CHANGED.txt"), "stopgap\n");
  writeFileSync(join(d, "archive", "old.md"), "stopgap\n");
  const hits = sweep([{ dir: d, label: "plugin:" }]);
  assert.deepEqual(hits.map((h) => [h.file, h.line, h.term]), [["plugin:skills/x/SKILL.md", 2, "quick fix"]]);
});

test("the CLI lists matches in the plugin and, with --vault, the vault's briefs and rulings, and always exits 0", () => {
  const plugin = mkdtempSync(join(tmpdir(), "rcs-p-")), vault = mkdtempSync(join(tmpdir(), "rcs-v-"));
  mkdirSync(join(vault, "projects", "portfolio", "decisions"), { recursive: true });
  writeFileSync(join(vault, "projects", "portfolio", "portfolio-brief.md"), "ship a stopgap\n");
  writeFileSync(join(vault, "projects", "portfolio", "decisions", "d.md"), "for now\n");
  writeFileSync(join(plugin, "a.md"), "an interim build\nwork around it\n");
  const run = (...extra) => spawnSync(process.execPath, [join(root, "hooks", "scripts", "rule-conflict-sweep.mjs"), "--plugin", plugin, "--vault", vault, ...extra], { encoding: "utf8" });
  let r = run();
  assert.equal(r.status, 0);
  assert.match(r.stdout, /portfolio-brief\.md:1 \[stopgap\]/);
  assert.match(r.stdout, /plugin:a\.md:1 \[interim\]/);
  assert.doesNotMatch(r.stdout, /decisions|work around/);
  assert.match(r.stdout, /2 matches/);
  r = run("--loose");
  assert.equal(r.status, 0);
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
