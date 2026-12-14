// DISC-525 (operator 14 Dec 2026, his card "Ship on clean review, tell me after"): routing OPERATOR-REPLIES § What needs
// Jarrad is the only list of his gates. A sentence anywhere else in the plugin that puts a plugin release, product code or a
// reviewed merge behind his go contradicts it (the 21 Dec weekly review would have asked him for a release go). A sentence
// about what the list keeps (a look, a visitor-facing change, a rollback, a Mac step, a destructive step) is not one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LIST = "skills/routing/references/OPERATOR-REPLIES.md";
const GO = /\b(?:typed go|his go|release go|Jarrad's (?:typed )?go|operator's (?:typed )?go|go from (?:him|Jarrad)|needs? (?:a|his) go)\b/i;
const TOPIC = /\b(?:plugin releases?|product code|a release|the release|every release|releases?)\b/i;
const KEPT = /\b(?:visitors?|looks?|SITE_MODE|holding page|public route|roll(?:s|ed)? back|rollback|Mac|laptop|destructive)\b/i;

const files = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  if (statSync(p).isDirectory()) return f === "node_modules" || f === "fixtures" ? [] : files(p);
  return /\.md$/.test(f) || (/\.mjs$/.test(f) && !/\.test\.mjs$/.test(f)) ? [p] : [];
});

const NONE = /\b(?:no|without (?:a|his)) (?:typed )?go\b|\bno go from\b/i;

export function offending(text) {
  return text.split(/(?<=[.;!?])\s+|\n/).filter((s) => GO.test(s) && TOPIC.test(s) && !KEPT.test(s) && !NONE.test(s));
}

test("the check finds a release behind his go and passes what the list keeps", () => {
  assert.equal(offending("The week's fixes ship together (a plugin release needs Jarrad's typed go).").length, 1);
  assert.equal(offending("Its fix PRs wait on the release go with the coordinator.").length, 1);
  assert.equal(offending("A release visitors would see waits for his go in its thread.").length, 0);
  assert.equal(offending("Plugin releases ship on the daily train with no go from him.").length, 0);
});

test("DISC-525: no file outside the one list puts a plugin release or product code behind his go", () => {
  const scan = ["skills", "hooks", "output-styles"].flatMap((d) => files(join(root, d))).concat(["doer-rules.md", "operator-rules.md", "AGENTS.md"].map((f) => join(root, f)));
  const hits = scan.filter((p) => relative(root, p) !== LIST)
    .flatMap((p) => offending(readFileSync(p, "utf8")).map((s) => `${relative(root, p)}: ${s.trim().slice(0, 160)}`));
  assert.deepEqual(hits, [], `point these at ${LIST} § What needs Jarrad instead`);
});
