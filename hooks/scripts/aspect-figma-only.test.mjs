// 2026-11-29: the layout aspect heights are Figma-only; design-system references/naming.md is the single home.
// Run: node --test hooks/scripts/aspect-figma-only.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");
const HOME = "skills/design-craft/references/jhd-web/naming.md";

test("design-system naming.md states layout aspect heights are Figma-only, once", () => {
  const t = flat(HOME);
  const s = t.slice(t.indexOf("### The house token vocabulary"), t.indexOf("## Code names"));
  for (const x of [
    "Layout aspect heights are Figma-only",
    "`grid/aspect/<family>/col-span-1..12`",
    "`full-width`",
    "never code tokens",
    "`core` aspect variables (`--aspect-*`)",
    "`aspect-ratio`",
    "`--grid-aspect-*` CSS is a defect",
  ]) assert.ok(s.includes(x), x);
  assert.equal(t.split("Layout aspect heights are Figma-only").length - 1, 1);
});

test("capture-figma and handoff-to-code do not restate it", () => {
  for (const p of ["skills/capture-figma/references/READ-STEPS.md", "skills/handoff-to-code/SKILL.md"])
    assert.ok(!flat(p).includes("--grid-aspect-*"), p);
});
