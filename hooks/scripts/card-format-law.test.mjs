// 2026-11-29 (DISC-413): one "Communication forms" section is the home for cards, charts and preview cards.
// Run: node --test hooks/scripts/card-format-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flat = (p) => readFileSync(join(root, p), "utf8").replace(/\s+/g, " ");
const HOME = "skills/routing/references/OPERATOR-REPLIES.md";
const section = () => {
  const t = flat(HOME);
  const i = t.indexOf("## Communication forms");
  return t.slice(i, t.indexOf(" ## ", i + 5));
};

test("Communication forms: every form maps to its richest native card", () => {
  const s = section();
  for (const x of [
    "richest native form that fits; plain text only for one short sentence",
    'decision card, recommended option first, plus "Something else"',
    "no second where the tool adds one",
    'ONE link-preview card "Preview ready: <page>", a Review button, merge / change / something-else options',
    "text carries `[Open preview](url)`, never a bare URL",
    "chart with one line of context",
    "comparison card",
    "step card",
    "editable draft",
    "one action card, goal progress bars, a chart, a Needs-you table with buttons",
    "custom SVG or HTML visual, or whiteboard",
    "live artifact page or doc",
  ]) assert.ok(s.includes(x), x);
});

test("duplicates are gone: other files point at the section and never restate it", () => {
  const r = flat("skills/routing/references/HARD-RULES.md");
  const rule = r.slice(r.indexOf("25. **Goal-led coordination**"), r.indexOf("26. **"));
  assert.ok(rule.includes("§ Communication forms"));
  assert.ok(!rule.includes("as a chart"), "the charts sentence moved to the section");
  assert.ok(!rule.includes("as a card"), "the card sentence moved to the section");
  const baton = flat("skills/routing/references/BATON.md");
  assert.ok(baton.includes("§ Communication forms"));
  assert.ok(!baton.includes("one recommended option, one named alternative"));
  const rp = flat("skills/release-deploy/references/RELEASE-PATH.md");
  assert.ok(rp.includes("preview-ready card (`OPERATOR-REPLIES.md` § Communication forms)"));
  assert.ok(!rp.includes("one decision card (link to that page"));
  const pfr = flat("skills/present-for-review/SKILL.md");
  assert.ok(pfr.includes("one** markdown hyperlink (§ Communication forms)"));
  assert.ok(!pfr.includes("Preview ready:"), "the card text lives only in the section");
  assert.ok(pfr.includes("merge when green"), "unrelated lines are not retired");
  assert.ok(pfr.includes("ask for a hard refresh"));
  assert.ok(flat(HOME).includes("## Credits"));
});

test("the card strings live in one file only", () => {
  const hits = [];
  const walk = (d) => {
    for (const n of readdirSync(join(root, d))) {
      const rel = join(d, n);
      if (statSync(join(root, rel)).isDirectory()) { if (!["node_modules", ".git"].includes(n)) walk(rel); continue; }
      if (!/\.(md|mjs|json)$/.test(n) || n.endsWith(".test.mjs") || n === "CHANGED.txt") continue;
      const t = readFileSync(join(root, rel), "utf8");
      if (t.includes("Preview ready: <page>") || t.includes('plus "Something else"')) hits.push(rel);
    }
  };
  for (const d of ["skills", "agents", "hooks", "output-styles"]) walk(d);
  assert.deepEqual(hits, [HOME]);
});
