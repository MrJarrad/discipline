// 1.141.0: DISC-178 release follows merge, DISC-179 status/Drop/wake checks. Run: node --test hooks/scripts/session27-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readLoaded(root, p).replace(/\s+/g, " ");

test("DISC-178: baton row and RELEASE-PATH carry release-follows-merge with the operator-owned exceptions", () => {
  assert.match(flat("skills/routing/SKILL.md"), /Merged main changes unreleased\*\* \| \*\*Thread\*\* releases.*no operator row/);
  const t = flat("skills/release-deploy/references/RELEASE-PATH.md");
  assert.match(t, /Release follows merge.*thread starts the release without asking.*never a `Needed from you` row/);
  assert.match(t, /Still the operator's:.*SITE_MODE holding -> live.*new public route.*removing the holding page.*auto-roll back twice/);
});
