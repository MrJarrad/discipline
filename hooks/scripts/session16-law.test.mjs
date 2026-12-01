// The 1.122.0 and 1.123.0 items (link-first-look-rounds, 2026-10-09). Run: node --test hooks/scripts/session16-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);
const flat = (p) => read(p).replace(/\s+/g, " ");

test("link-first: doer-rules look thread done-when is the preview opening; proof, audits, sweeps follow the yes", () => {
  const d = flat("doer-rules.md");
  assert.match(d, /A look thread's done-when is the preview built, published and opening/);
  assert.match(d, /loads hydrated with no error — then the link goes to the operator/);
  assert.match(d, /run \*\*after his yes\*\*/);
  assert.match(d, /\*\*Pixel proof follows the yes\.\*\*/);
  assert.doesNotMatch(d, /link goes out only after the doer's own repro/);
});

test("link-first: gates sized to the diff, one heavy job per cloud container", () => {
  const d = flat("doer-rules.md");
  assert.match(d, /Gates are sized to the diff/);
  assert.match(d, /docs, workflow or config-only change skips the suite/);
  assert.match(d, /One heavy job at a time per cloud container/);
  assert.match(flat("skills/quality/SKILL.md"), /Gates are sized to the diff/);
});

test("link-first: dispatch-brief done-when, present-for-review, routing baton, qa-acceptance, output style, engineer agree", () => {
  assert.match(flat("skills/dispatch-brief/SKILL.md"), /the preview built, published, opening hydrated, no error, link sent/);
  assert.match(flat("skills/dispatch-brief/references/ACCURACY.md"), /run \*\*after the operator's yes\*\*/);
  assert.match(flat("skills/routing/SKILL.md"), /link when preview opens \(`link-first-look-rounds`\); his yes is the merge go/);
  assert.match(flat("skills/qa-acceptance/SKILL.md"), /pixel proof run after the operator's yes/);
  assert.match(flat("skills/routing/references/OPERATOR-REPLIES.md"), /never waits on review or pixel proof/);
  assert.match(flat("skills/quality/references/BUILD-JOB.md"), /that proof runs after the operator's yes/);
  assert.match(flat("skills/routing/references/GATE-AND-HOOKS.md"), /never waits on review or proof/);
});

test("link-first: reviewer-after-yes is unchanged", () => {
  assert.match(flat("skills/routing/references/OPERATOR-REPLIES.md"), /on a look thread, the operator's yes precedes the review/);
  assert.match(flat("doer-rules.md"), /review still trails the yes/);
});

test("link-first: 1.122.0 has a CHANGED entry", () => {
  assert.match(read("CHANGED.txt"), /^1\.122\.0 — .*link-first/m);
});

test("ambers: the driven-row check is an after-yes proof", () => {
  const p = flat("skills/present-for-review/SKILL.md");
  assert.match(p, /\*\*The driven-row check follows the yes\*\*/);
  assert.doesNotMatch(p, /never presents UI whose controls were not operated/);
});

test("1.123.0: CHANGED entry", () => {
  assert.match(read("CHANGED.txt"), /^1\.123\.0 — .*wrap-70-quiet/m);
});

test("1.124.0: CHANGED entry", () => {
  assert.match(read("CHANGED.txt"), /^1\.124\.0 — .*standdown-ambers/m);
});

test("1.125.0: CHANGED entry", () => {
  assert.match(read("CHANGED.txt"), /^1\.125\.0 — .*wrapped-stays-quiet/m);
});
