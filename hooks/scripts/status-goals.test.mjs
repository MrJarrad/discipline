// DISC-411 (Status item has no state line) and DISC-415 (Goals first): layoutPlan and formatItem on small fixtures.
// Run: node --test hooks/scripts/status-goals.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { layoutPlan, parseGoals } from "./status-layout.mjs";
import { formatItem, syncPlan } from "./queue-page-sync.mjs";
import { layoutDoc } from "./fixtures/status-doc-live.mjs";

const BASE = "https://example.test/blob/main";
const FM = (px, kind) => `---\nname: x\nkind: ${kind}\nprefix: ${px}\n---\n`;
const BRIEF = (goals) => `---\nkind: brief\n---\n# Brief\n\n**What it is.** A thing.\n\n**Goals.** (accepted)\n${goals}\n\n**Never contradict.**\n- x\n`;
function vault({ pf, disc } = {}) {
  const v = mkdtempSync(join(tmpdir(), "sg-"));
  const put = (p, t) => { mkdirSync(join(v, p, ".."), { recursive: true }); writeFileSync(join(v, p), t); };
  const Q = "| # | Needed | Where | Why | Recommended |\n| - | - | - | - | - |\n";
  put("projects/portfolio/portfolio-queue.md", FM("PF", "queue") + Q);
  put("projects/portfolio/portfolio-backlog.md", FM("PF", "backlog") + "## Open\n\n| # | Item | Raised | Status |\n| - | --- | --- | --- |\n");
  put("projects/jhd-discipline/jhd-discipline-queue.md", FM("DISC", "queue") + Q);
  put("projects/jhd-discipline/jhd-discipline-backlog.md", FM("DISC", "backlog") + "## Open\n\n| # | Item | Raised | Status |\n| - | --- | --- | --- |\n");
  if (pf) put("projects/portfolio/portfolio-brief.md", BRIEF(pf));
  if (disc) put("projects/jhd-discipline/jhd-discipline-brief.md", BRIEF(disc));
  return v;
}
const PF = "1. **Launch jarrad.design.** Target: every line in groups 1-4 of [[portfolio-go-live]] ticked (0 open). Number now: 12 open of 53 lines (41 ticked). Lifting Coming Soon is Jarrad's call.";
const DISC = "1. **Fewer rules, not more.** Target: fewer rules than today: a new rule retires one. Number now: 26 numbered rules at release 1.216.0 (29 Nov).";
const plan = (v, docXml) => layoutPlan({ vault: v, prefixes: ["PF", "DISC"], docXml, today: "2026-11-12", base: BASE });
const ops = (p, name) => p.ops.filter((o) => o.op === name);
const GOALS_PARA = (t, id = "g1") => `<paragraph id='${id}'><text id='${id}t'><bold>${t}</bold></text><text id='${id}u'> Target: x.</text></paragraph>`;
const withGoals = (xml, ...paras) => xml.replace(/(<paragraph id='h\d+' heading='2'><text id='t\d+'>Ready for you)/, `<paragraph id='gh' heading='2'><text id='ght'>Goals</text></paragraph>${paras.join("")}$1`);

test("DISC-411: no item the emitter writes carries a state line", () => {
  assert.equal(formatItem({ id: "PF-8", needed: "Idea" }), "- [ ] **(PF-8) Idea.**\n  - Needs your answer.");
  assert.match(formatItem({ id: "PF-7", needed: "Pick the hero crop", recommended: "Crop A. Alternative: Crop B." }), /^- \[ \] \*\*\(PF-7\) Pick the hero crop\.\*\*\n  - \*\*Decision:\*\*/);
  assert.match(formatItem({ id: "PF-9", needed: "Look at footer https://p.example/r1" }), /^- \[ \] \*\*\(PF-9\) Look at footer\.\*\*\n  - \*\*Look:\*\*/);
  for (const t of [formatItem({ id: "PF-1", needed: "x" }), formatItem({ id: "PF-2", needed: "Look https://p.example/a" })]) assert.doesNotMatch(t, /Waiting on you|Ready for your look|Needs your decision/);
});

test("DISC-411: an item still ending in an old state line is listed handWritten; the new shape is not", () => {
  const v = vault();
  const old = plan(v, layoutDoc({ base: BASE, sections: { "Ready for you": { Portfolio: [{ id: "a", chip: 0, text: "(PF-5) Look at footer. Waiting on you." }] } } }));
  const fresh = plan(v, layoutDoc({ base: BASE, sections: { "Ready for you": { Portfolio: [{ id: "a", chip: 0, text: "(PF-5) Look at footer." }] } } }));
  assert.deepEqual(old.handWritten.map((h) => h.rowId), ["PF-5"]);
  assert.deepEqual(fresh.handWritten, []);
});

test("DISC-415: parseGoals reads the brief's numbered Goals block; 'None written yet' reads as none", () => {
  const g = parseGoals(BRIEF(PF));
  assert.deepEqual(g, [{ name: "Launch jarrad.design", target: "every line in groups 1-4 of portfolio-go-live ticked (0 open)", now: "12 open of 53 lines (41 ticked)" }]);
  assert.deepEqual(parseGoals("# B\n\n**Goals.** None written yet. A goal's definition lives here.\n\n**Never contradict.**\n"), []);
  assert.equal(parseGoals(BRIEF(`${PF}\n2. **Second.** Target: 0 left. Now: 3.`)).length, 2);
});

test("DISC-415: a doc with no Goals section gets it first, ahead of Ready for you, with each goal in neutral wording", () => {
  const p = plan(vault({ pf: PF, disc: DISC }), layoutDoc({ base: BASE }));
  const ins = ops(p, "insertSection");
  assert.equal(ins[0].name, "Goals");
  assert.equal(ins[0].afterSection, null);
  assert.deepEqual(ops(p, "insertGoal").map((o) => [o.project, o.name, o.markdown]), [
    ["Discipline", "Fewer rules, not more", "**Fewer rules, not more.** Target: fewer rules than today: a new rule retires one. Now: 26 numbered rules at release 1.216.0 (29 Nov)."],
    ["Portfolio", "Launch jarrad.design", "**Launch jarrad.design.** Target: every line in groups 1-4 of portfolio-go-live ticked (0 open). Now: 12 open of 53 lines (41 ticked)."],
  ]);
  assert.deepEqual(p.goals.map((g) => g.onDoc), [false, false]);
});

test("DISC-415: a goal already on the doc (by name, or by its target when the heading was re-worded) is not added twice", () => {
  const xml = withGoals(layoutDoc({ base: BASE }), GOALS_PARA("Design system: Launch jarrad.design.", "g1"), `<paragraph id='g2'><text id='g2t'><bold>Discipline: fewer rules.</bold></text><text id='g2u'> Target: fewer rules than today: x.</text></paragraph>`);
  const p = plan(vault({ pf: PF, disc: DISC }), xml);
  assert.deepEqual(ops(p, "insertGoal"), []);
  assert.deepEqual(ops(p, "insertSection").filter((o) => o.name === "Goals"), []);
  assert.deepEqual(p.goals.map((g) => g.onDoc), [true, true]);
});

test("DISC-415: a Goals section that is not first is moved to the front; one in place, with every goal shown, leaves no ops", () => {
  const xml = withGoals(layoutDoc({ base: BASE }), GOALS_PARA("Launch jarrad.design."));
  const ok = plan(vault({ pf: PF }), xml);
  assert.deepEqual(ops(ok, "moveSection").concat(ops(ok, "insertGoal"), ops(ok, "insertSection").filter((o) => o.name === "Goals")), []);
  const late = xml.replace(/(<paragraph id='gh'.*?<\/paragraph>)(<paragraph id='g1'.*?<\/paragraph>)/, "").replace(/(<paragraph id='h\d+' heading='2'><text id='t\d+'>Backlogs)/, `<paragraph id='gh' heading='2'><text id='ght'>Goals</text></paragraph>${GOALS_PARA("Launch jarrad.design.")}$1`);
  const moved = ops(plan(vault({ pf: PF }), late), "moveSection");
  assert.equal(moved.length, 1);
  assert.equal(moved[0].to, "first");
});

test("DISC-415: with no goals written anywhere and no Goals section, the plan adds nothing", () => {
  const p = plan(vault({ pf: "None written yet." }), layoutDoc({ base: BASE }));
  assert.deepEqual(p.goals, []);
  assert.deepEqual(ops(p, "insertSection").filter((o) => o.name === "Goals"), []);
});

test("DISC-415: the row-level sync ignores the Goals section and its goal paragraphs", () => {
  const v = vault();
  const doc = "# Status\n\n## Goals\n\n**Launch jarrad.design.** Target: 0 open. Now: 12.\n\n## Ready for you\n";
  const p = syncPlan({ vault: v, prefixes: ["PF"], docText: doc });
  assert.deepEqual([p.toAdd, p.toTick, p.answered, p.clearAtWrap], [[], [], [], []]);
});

test("DISC-415: the Goals ops converge: apply them to a doc, plan again, and no goal op remains", async () => {
  const { applyToXml } = await import("./fixtures/status-doc-apply.mjs");
  const v = vault({ pf: PF, disc: DISC });
  const first = plan(v, layoutDoc({ base: BASE }));
  const next = applyToXml(layoutDoc({ base: BASE }), first.ops.filter((o) => ["insertSection", "insertGoal", "moveSection"].includes(o.op) && (o.name === "Goals" || o.section === "Goals")));
  const again = plan(v, next);
  assert.deepEqual(again.ops.filter((o) => o.op === "insertGoal" || o.op === "moveSection" || (o.op === "insertSection" && o.name === "Goals")), []);
  assert.deepEqual(again.goals.map((g) => g.onDoc), [true, true]);
});
