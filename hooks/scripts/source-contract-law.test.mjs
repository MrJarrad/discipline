// Tests for the 1.73.0 law text carried by the shipped skills and agents:
// the source contract (A1), mechanism named + crop check (A2), the reviewer's
// Structure check (A3), the State section / fresh-means-fresh / fences / ports
// (A4), and the lesson ledger (A5) — plus the 1.74.0 handoff-to-code law (D).
//
// Same principle as dispatch-law.test.mjs and review-loop.test.mjs: the law's
// WORDS are its interface — a coordinator only obeys what the file says — so
// every operator-ratified sentence is asserted verbatim here rather than
// trusted to review.
// Run: node --test scripts/source-contract-law.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readLoaded } from "./skill-text.mjs"; // a SKILL.md path reads as the loaded skill: body + linked references

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readLoaded(repo, p);

const dispatchBrief = read("skills/dispatch-brief/SKILL.md");
const doerRules = read("doer-rules.md");
const promptCraft = read("skills/prompt-craft/SKILL.md");
const engineer = read("skills/quality/references/BUILD-JOB.md");
const reviewer = read("skills/merge-review/SKILL.md");
const uxDesigner = read("skills/design-craft/references/DESIGN-JOB.md");
const issueTriage = read("skills/issue-triage/SKILL.md");
const grilling = read("skills/grilling/SKILL.md");
const captureFigma = read("skills/capture-figma/SKILL.md");
// handoff-to-code's rules live in SKILL.md and, moved verbatim since the DISC-351 s8 split, references/steps.md.
const handoffSteps = read("skills/handoff-to-code/references/steps.md");
const handoffToCode = read("skills/handoff-to-code/SKILL.md") + "\n" + handoffSteps;
const auditBuild = read("skills/audit-build/SKILL.md");
const modelRouting = read("skills/model-routing/SKILL.md");
const routing = read("skills/routing/SKILL.md");
const webappTesting = read("skills/webapp-testing/SKILL.md");
const releasePath = read("skills/release-deploy/references/RELEASE-PATH.md");
const vaultWrite = read("skills/vault-write/SKILL.md");
const skillAuthoring = read("skills/skill-authoring/SKILL.md");
const releaseDeploy = read("skills/release-deploy/SKILL.md");
const deployChecklist = read("skills/release-deploy/references/DEPLOY-CHECKLIST.md");
const disciplineStyle = read("skills/routing/references/OPERATOR-REPLIES.md");

// The job write-ups moved out of agents/ when roles were retired.
const JOB_FILES = ["skills/quality/references/BUILD-JOB.md", "skills/design-craft/references/DESIGN-JOB.md", "skills/research-synthesis/references/RESEARCH-JOB.md", "skills/release-deploy/references/RELEASE-GATE.md", "skills/issue-triage/references/BRIEF-SETUP.md", "skills/merge-review/SKILL.md"];

// Every agent-consumed doc the plugin ships — used for the stale-law sweep.
const shippedDocs = () => [
  ...JOB_FILES,
  ...readdirSync(join(repo, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => `skills/${d.name}/SKILL.md`)
    .filter((rel) => existsSync(join(repo, rel))),
  ...readdirSync(join(repo, "output-styles"))
    .filter((f) => f.endsWith(".md"))
    .map((f) => `output-styles/${f}`),
  "operator-rules.md",
  "doer-rules.md",
  "README.md",
];

// A doc's sentences survive line wrapping, so every verbatim assertion is made
// against the whole file with single-spaced newlines — the same
// newline-tolerance review-loop.test.mjs uses.
const flat = (text) => text.replace(/\s+/g, " ");
const carries = (text, sentence, why) =>
  assert.ok(flat(text).includes(flat(sentence)), why || `missing verbatim: ${sentence.slice(0, 70)}…`);

// --- A1: the source contract ---------------------------------------------

test("dispatch-brief carries the source-contract rule verbatim", () => {
  carries(dispatchBrief, "When a Design Handoff export exists, the export is the contract — whole.");
  carries(dispatchBrief, "The brief names the export path, the node ids it covers, and the companion export's schema + generated stamp");
  carries(dispatchBrief, "build every node, token, copy string and annotation in the file; list every deviation as a defect.");
  carries(dispatchBrief, "The brief never re-describes the file.");
  carries(dispatchBrief, "Lock rows carry only what the file cannot: blend, behaviour, links, copy overrides.");
  carries(dispatchBrief, "A brief that paraphrases the export instead of pointing at it is malformed — do not `Agent`.");
});

test("dispatch-brief ships the Source contract brief-template field", () => {
  carries(dispatchBrief, "- Export: <abs path> · nodes: <#id, #id> · companion: <schema N, generated <stamp>>");
  carries(dispatchBrief, "- AC-S: every node, token, copy string and annotation in the export is built; deviations listed as defects");
});

test("the source contract sits above the lock table, which becomes rulings on top", () => {
  assert.ok(
    dispatchBrief.indexOf("## Source contract") <
      dispatchBrief.indexOf("## Locked decisions"),
    "the Source contract section precedes Locked decisions",
  );
  carries(dispatchBrief, "Under a Source contract the export is the spec and the lock table is the operator's rulings on top; both are copied whole.");
});

test("AC-S is one AC, never expanded per node", () => {
  carries(dispatchBrief, "plus **AC-S** when a Source contract exists — never expanded into per-node ACs");
  const checklist = dispatchBrief.slice(dispatchBrief.indexOf("## Before you dispatch"));
  assert.match(checklist, /Contract pointed at/);
});

// 1.85.0 (`accuracy-before-the-link`): the deviation table became the coverage
// ledger and generalised past the export — the assertion moves with the law.
test("the engineer returns a coverage ledger under a Source contract", () => {
  carries(doerRules, "Every job also returns a **coverage ledger** — one row per item in its contract");
  carries(engineer, "one row per node id in scope plus one per lock row");
});

test("capture-figma's rung 0 names the Design Handoff export", () => {
  carries(captureFigma, "0. **A Design Handoff export (Layer Brief), when one exists for the target");
});

test("the output style glosses the export-is-the-contract rule", () => {
  carries(disciplineStyle, "when a Design Handoff export exists, the export is the contract, whole — the brief points at it, the build returns a coverage ledger, the reviewer checks node by node.");
});

// --- A2: mechanism named + crop check ------------------------------------

test("prompt-craft carries the mechanism-named rule verbatim", () => {
  carries(promptCraft, "A brief states how each locked value is produced, not only what it measures.");
  carries(promptCraft, "a grid — `display: grid` container and children placed by `grid-column`, never col-span arithmetic");
  carries(promptCraft, "frame dimensions — the sizing token, never a literal");
  carries(promptCraft, "a repeated part — the component instance, never inline markup");
  carries(promptCraft, "blend — which node carries `mix-blend-mode` and whether it is absolute or fixed");
  carries(promptCraft, '"On the grid" without the container is a steer to arithmetic (portfolio nav, 2026-09-10).');
});

test("the mechanism rule ships with a DO/DON'T pair", () => {
  const mech = promptCraft.slice(promptCraft.indexOf("## Mechanism named"));
  assert.match(mech, /\*\*DO:\*\*/);
  assert.match(mech, /\*\*DON'T:\*\*/);
});

test("issue-triage reproduces the operator's framing before a job opens", () => {
  carries(issueTriage, "Before a feedback row opens a job, reproduce the operator's framing — crop, viewport, lighting mode — and name the part visible in it.");
  carries(issueTriage, "When an ask can move two mechanisms with different costs, the row names both and the operator picks.");
  assert.match(issueTriage, /One ask may be two levers/);
});

test("grilling's assumption gate covers direction and mechanism", () => {
  const gate = grilling.slice(grilling.indexOf("## Assumption gate"));
  carries(gate, "the direction of a change, the mechanism that produces a value");
});

// --- A3: the reviewer's Structure check ----------------------------------

test("reviewer carries the Structure check rule verbatim", () => {
  carries(reviewer, "**Structure check — how the value is produced.** Pixel-identical is necessary, not sufficient.");
  carries(reviewer, "For each locked value and each export node: grid container vs arithmetic, token vs literal, component instance vs inline, blend node placement, and names against the export.");
  carries(reviewer, 'A right number by the wrong mechanism is a red finding — **"mechanism mismatch"**.');
  carries(reviewer, "Under a Source contract, walk the export node by node against the built page; the engineer's coverage ledger is input, never the walk.");
});

test("the Structure check lives inside the Spec axis", () => {
  const spec = reviewer.slice(reviewer.indexOf("### Spec axis"));
  assert.ok(spec.includes("### Structure check"), "Structure check is a Spec-axis section");
});

test("reviewer reproduces the operator's framing before grading a visual complaint", () => {
  carries(reviewer, "**Before grading any visual complaint, reproduce the operator's framing** and add a row that is red at that framing before the fix; rows that pass elsewhere graded the wrong surface.");
});

test("look stays the operator's while file parity is the reviewer's", () => {
  assert.match(reviewer, /## Look is the operator's; parity is yours/);
  assert.match(reviewer, /never evaluates? look/i, "the reviewer still never evaluates look");
  carries(reviewer, "Copy strings, node presence, token names and annotations are read off the source and compared character by character");
  carries(reviewer, "a mismatch is **red-able**");
  carries(reviewer, "**Parity is a file check, and file checks are yours.**");
});

test("the reviewer proves pre-existing against main and never shares the build's constant", () => {
  carries(reviewer, '**"Pre-existing" is proven against `main`**, never against a branch ancestor');
  carries(reviewer, "**A probe never shares the build's constant.**");
});

test("audit-build is on the reviewer's stack and its mechanism section is the Structure check", () => {
  assert.match(reviewer, /Skills to invoke for this work:[^\n]*`audit-build` when UI is touched/);
  assert.match(routing, /\| Review \|[^\n]*`audit-build`/);
  carries(auditBuild, '**The reviewer runs this section and "Names are audited too" on every UI review**');
});

test("copy is no longer the engineer's taste carve-out", () => {
  assert.doesNotMatch(engineer, /visual taste \(copy/, "copy is a file check, not taste");
  carries(engineer, "copy is a file check against the source, not taste");
});

// --- A4: State section, sizing, fresh means fresh, fences, ports ---------

test("dispatch-brief carries the State-section rule verbatim", () => {
  carries(dispatchBrief, "**Every continuation or slice brief carries `## State (untrusted draft; verify)`.**");
  carries(dispatchBrief, "It lists what prior slices claim landed — sha, mechanism, values — marked as claims.");
  // 1.92.0 Change 3: re-verification is now runtime proof, not a code re-read.
  carries(dispatchBrief, "Prior-slice implementation choices are never passed forward as fact: the doer reproduces each");
  carries(dispatchBrief, "never by reading the code");
  carries(dispatchBrief, "A wrong mechanism inherited from slice 1 is slice 2's red finding, not its baseline.");
  assert.match(dispatchBrief, /## State \(untrusted draft; verify\)/);
});

// 1.85.0: one component per brief became one CONTRACT UNIT per lane, and a wide
// brief is no longer an escalation to opus — it is malformed at any model.
test("one contract unit per job, in both the brief skill and model-routing", () => {
  carries(modelRouting, "**one contract unit per job, always**");
  carries(dispatchBrief, "**One contract unit per job, always**");
});

test("fresh means fresh: a clean rebuild names the export and the wiring loci only", () => {
  carries(issueTriage, "built fresh from the Design Handoff export + read sequence");
  carries(issueTriage, "**Fresh means fresh:** the brief names the export and the wiring loci only; it never names the existing component as the file to start from, and a rebuild that edits that file in place is not a rebuild.");
});

test("the scope fence carries the fixture/golden-path repoint exception", () => {
  carries(doerRules, '**"Never edit tests" carries one exception: repointing a fixture or golden path** the change deliberately moves.');
  carries(doerRules, "Weakening, deleting, or skipping an assertion is never the exception.");
});

test("doer ports are :3220 and up, with both reserved ports named", () => {
  carries(doerRules, "Doers run verification servers on `:3220` and up.");
  carries(doerRules, "**`:3210` the operator's live dev server** and **`:3211` the hoverboard viewer**");
});

// 1.79.0: the port assignment is DEFINED once, in doer-rules § Ports. The two docs
// that used to restate it now point at it — a pointer keeps the reader one hop from
// the live numbers instead of one hop from a stale copy.
test("routing and webapp-testing point at the Ports section rather than restating it", () => {
  assert.match(routing, /own build on its own port \(`doer-rules\.md` § Ports\) is \*\*not\*\* machine-bound/);
  assert.match(webappTesting, /`doer-rules\.md` § Ports/);
  assert.doesNotMatch(webappTesting, /:3220\+ doer servers/);
});

test("no shipped doc still sends a doer to :3211", () => {
  // :3211 may only appear as a RESERVED port now — never as the doer range.
  for (const rel of shippedDocs()) {
    const text = read(rel);
    assert.doesNotMatch(text, /:3211\s*\+|:3211 and up/, `${rel} still points doers at :3211`);
  }
});

// --- D: handoff-to-code, the export pair as the contract (1.74.0) --------

test("handoff-to-code carries the contract sentence verbatim", () => {
  carries(handoffToCode, "The handoff pair is the contract: every node, token, copy string and annotation in it is built — never source-design pixels, never inferred values.");
});

test("handoff-to-code states the deviation table's columns and its status enum", () => {
  carries(handoffToCode, "| element | Source binding | token used | value | status | ruling ref |");
  for (const status of ["match", "resolved-to-export", "unflagged-viewport", "hand-authored-override"]) {
    carries(handoffToCode, `**${status}**`, `deviation status missing: ${status}`);
  }
  // Resolved-to-export: the pair and prior code disagreed on a value; the export wins without asking.
  carries(handoffToCode, "the pair and prior code disagreed on a value; the export wins\nwithout asking.");
  carries(handoffToCode, "An empty `ruling ref`\non a non-match row is an unauthorised deviation.");
});

test("handoff-to-code makes an unmapped binding a defect, never a guess", () => {
  carries(handoffToCode, "### 3. Map every binding to `codeSyntax.WEB` — an unmapped binding is a defect");
  carries(handoffToCode, "**No emitted token is a defect, not a guess.**");
  carries(handoffToCode, "Do not inline the value the\nexport happens to show, and do not invent a token name for it.");
  // The handoff's own name, not a legacy alias that happens to exist in the stylesheet.
  carries(handoffToCode, "**An alias is not the name.**");
});

test("handoff-to-code makes a flagged placeholder a defect and the newest pair the winner", () => {
  carries(handoffToCode, "**`⚠ placeholder` is a defect, not a guess.**");
  carries(handoffToCode, "**The newest pair wins over any prior record.**");
});

test("handoff-to-code names the generator warnings it must not build around", () => {
  for (const code of [
    "VIEWPORT_UNFLAGGED",
    "VIEWPORT_OUTSIDE_GROUPS",
    "VIEWPORT_CLASS_WITHOUT_FRACTION",
    "VIEWPORT_FRACTION_DISAGREES",
    "BUILD_CELL_CONTRADICTORY",
  ]) {
    carries(handoffToCode, `\`${code}\``, `warning code missing: ${code}`);
  }
  carries(handoffToCode, "A warning you build *around* is drift.");
});

test("handoff-to-code carries Build standards 1-5 as the mechanism rules", () => {
  const step = handoffSteps.slice(
    handoffSteps.indexOf("### 4. Implement against tokens only"),
    handoffSteps.indexOf("### 5. Copy is a job"),
  );
  assert.ok(step.length > 0, "handoff-to-code must carry the Build standards step");
  carries(step, "A right number produced by the wrong mechanism is a defect.");
  // The law is the five standards' substance, not a `| N — ` table layout —
  // each is asserted by a stable phrase from its own text so the byte-mirror
  // from handoff-css survives a table-vs-list formatting change.
  const buildStandards = [
    "Repeated property combinations", // 1
    "content *is* what the element says", // 2
    "Token-first values", // 3
    "Component boundaries match the design", // 4
    "frames are CSS Grid containers", // 5
  ];
  buildStandards.forEach((phrase, i) => {
    carries(step, phrase, `Build standard ${i + 1} is not named`);
  });
  carries(step, "`col-span(N/M)` maps directly. Widths computed from column maths are a defect");
});

test("handoff-to-code reads standalone — no vault paths, house names only under At JHD", () => {
  assert.doesNotMatch(handoffToCode, /~\/JHD|\/Users\//, "handoff-to-code must carry no machine-local or vault paths");
  const houseFree = handoffToCode.slice(0, handoffToCode.indexOf("## At JHD"));
  assert.ok(houseFree.length > 0, "handoff-to-code must carry an At JHD example block");
  assert.doesNotMatch(houseFree, /jhd-design-system/, "house names belong under At JHD only");
});

test("capture-figma hands token consumption to handoff-to-code", () => {
  carries(captureFigma, "## Export shape — read it in `handoff-to-code`");
  carries(captureFigma, "the values pass is not run here at all — load `handoff-to-code`");
  // The lanes capture-figma keeps.
  for (const kept of [
    "## Read order — the law, before any other step",
    "## Job choice — three jobs, one hierarchy",
    "## Copy job — mandatory, equal to variables and geometry",
    "## Template-layout job — read layouts, not just component inventories",
    "## Recapture and change tracking",
  ]) {
    carries(captureFigma, kept, `capture-figma must keep: ${kept}`);
  }
});

test("the Source contract names handoff-to-code as the doer's skill", () => {
  carries(dispatchBrief, "The doer loads **`handoff-to-code`** under a Source contract");
  carries(engineer, "`handoff-to-code` when a Design Handoff export pair is the Source contract");
  carries(engineer, "`node id · binding ·\ntoken/class (codeSyntax.WEB) · built at file:line · measured value · status`");
});

// --- A5: the lesson ledger ----------------------------------------------

test("RELEASE-PATH carries lessons-ship-or-say-why-not and the release checklist", () => {
  carries(releasePath, "**Lessons ship or say why not.**");
  carries(releasePath, "Every file in `fleet/lessons/` and `fleet/rulings/` carries `encoded: <semver> | pre-1.73.0 | queued | skipped(<reason>)`.");
  carries(releasePath, "a lesson with no `encoded:` field is a close-out failure");
  carries(releasePath, "the commit gate refuses a `plugin.json` bump while any lesson or ruling is still `queued`, and `CHANGED.txt` names the lessons this version encoded.");
});

test("vault-write's frontmatter template carries the encoded field and the index exemption", () => {
  carries(vaultWrite, "**`fleet/lessons/` and `fleet/rulings/` carry one more mandatory key: `encoded:`**");
  carries(
    vaultWrite,
    "a file whose stem equals its folder (`fleet/lessons/lessons.md`) or its `fleet-` form " +
      "(`fleet/lessons/fleet-lessons.md`), plus any file whose frontmatter carries `kind: index`",
  );
  assert.match(vaultWrite, /encoded: 1\.73\.0/);
});

test("skill-authoring's Lesson intake makes room through the budget test, and records the lesson", () => {
  const intake = skillAuthoring.slice(
    skillAuthoring.indexOf("## Lesson intake"),
    skillAuthoring.indexOf("## Checklist before shipping a skill"),
  );
  assert.ok(intake.length > 0, "skill-authoring must carry a Lesson intake section");
  const budgets = intake.match(/`([a-z-]+\.test\.mjs)`/)?.[1];
  assert.ok(budgets && existsSync(join(repo, "hooks/scripts", budgets)), "the intake names the budget test that makes room, and it exists");
  assert.match(intake, /CHANGED\.txt/);
  assert.match(intake, /`encoded: <ver>`/);
  assert.match(skillAuthoring.slice(skillAuthoring.indexOf("## Checklist before shipping a skill")), /Lesson intake/);
});

// --- Rule length: the plan's ratified texts, verbatim --------------------

// The house bar is a rule short enough to read at the acting moment. Two of
// the 1.73.0 texts are longer than 80 words as the operator ratified them
// (source contract 87, mechanism named 108) — verbatim wins over the word
// count, so length is asserted as "no longer than ratified" rather than as a
// hard 80: a later edit that pads a rule fails here.
test("the ratified rule texts have not grown past their ratified length", () => {
  const paragraph = (text, anchor) =>
    text.split(/\n\s*\n/).find((para) => flat(para).includes(flat(anchor)));
  const bars = [
    ["source contract", dispatchBrief, "When a Design Handoff export exists", 87],
    ["mechanism named", promptCraft, "A brief states how each locked value is produced", 108],
    ["structure check", reviewer, "Pixel-identical is necessary, not sufficient", 80],
    ["crop before job", issueTriage, "Before a feedback row opens a job", 50],
  ];
  for (const [name, text, anchor, bar] of bars) {
    const para = paragraph(text, anchor);
    assert.ok(para, `${name}: paragraph not found`);
    const count = flat(para).split(" ").filter(Boolean).length;
    assert.ok(count <= bar, `${name} rule is ${count} words — ratified length is ${bar}`);
  }
});

// --- E — 1.75.0: pnpm file: sibling lesson encoded -------------------------

test("dispatch-brief carries the pnpm file: sibling lesson verbatim", () => {
  const sentence =
    "A consumer of a `file:` sibling dependency runs `pnpm install --force` first and " +
    "asserts the installed copy's identity (a header stamp or one token grep under " +
    "`node_modules/<pkg>/`) before any gate or deploy — pnpm copies `file:` deps into " +
    "its store, so a plain install is a no-op.";
  carries(doerRules, sentence, "doer-rules missing the pnpm file: lesson sentence");
  carries(
    deployChecklist,
    "[ ] `file:` sibling consumers run `pnpm install --force` and assert the installed copy before any gate or deploy; deploys verify the deployed artifact.",
    "DEPLOY-CHECKLIST.md missing the file: sibling checklist line",
  );
});

test("the release-deploy checklist and SKILL.md carry the pnpm file: sibling rule", () => {
  carries(
    deployChecklist,
    "[ ] `file:` sibling consumers run `pnpm install --force` and assert the installed copy before any gate or deploy; deploys verify the deployed artifact.",
    "DEPLOY-CHECKLIST.md missing the file: sibling checklist line",
  );
  carries(
    releaseDeploy,
    "A `file:` sibling consumer runs `pnpm install --force` and asserts the installed copy before " +
    "any gate or deploy — pnpm copies `file:` deps into its store, so a plain install is a no-op.",
    "release-deploy/SKILL.md missing the mirroring pnpm file: sentence",
  );
});

// --- F — 1.76.0: status is done or not done; continuation-slice trigger ---

test("the output style carries the status-is-done-or-not-done law verbatim", () => {
  // DISC-351 step 4: the rule stays in the style; its word list moved to routing.
  const voice = read("output-styles/discipline.md");
  carries(voice, "**Status is done or not done.**");
  carries(
    disciplineStyle,
    "The words *blocking*, *blocker*, *nothing blocks*, *not a blocker*, *unblocked* never appear " +
    "in operator-facing text",
  );
  carries(
    voice,
    "**Third state** — *\"nothing blocking\"* read as *\"done.\"* Status is binary; report the " +
    "count remaining instead.",
  );
});

test("the Fixed evidence return bans 'nothing blocking' at its one home", () => {
  const sentence = "The `Open gaps` field is \"none\" or a list — never \"nothing blocking.\"";
  carries(doerRules, sentence, "doer-rules Fixed evidence return missing the banned-word sentence");
});

// 1.79.0: engineer.md and reviewer.md carried a verbatim copy of the sentence above.
// A copied law drifts silently; a pointer cannot. Both now point, and the pointer
// itself is pinned so a future edit cannot quietly drop the reference.
test("the agent evidence-return sections point at doer-rules for the Open gaps wording", () => {
  const pointer = "see `doer-rules.md` § Fixed evidence return";
  for (const [name, text] of [["engineer", engineer], ["reviewer", reviewer], ["ux-designer", uxDesigner]]) {
    carries(text, pointer, `${name}.md must point at the Fixed evidence return section`);
  }
});

test("dispatch-brief carries the continuation-slice trigger verbatim", () => {
  carries(
    dispatchBrief,
    "**Lock widened, doer unreachable → continuation slice, not a new job.** When the lock " +
    "widens mid-flight and the running doer cannot be reached, let the job land, then brief a " +
    "continuation slice on the same branch carrying the widened rows; review once, after the " +
    "last slice.",
  );
});

test("no operator-facing doc says 'nothing blocking' outside the banned-word example", () => {
  // Two sanctioned citations of the literal phrase, both naming it only to ban it: the
  // output style's "Third state" example, and the "never nothing blocking" evidence-return
  // sentence repeated in engineer.md and reviewer.md. Strip those, then the phrase must not
  // survive anywhere else in an operator-facing file.
  const exceptions = [
    '**Third state** — *"nothing blocking"* read as *"done."*',
    'The `Open gaps` field is "none" or a list — never "nothing blocking."',
  ];
  const operatorFacing = [
    ...readdirSync(join(repo, "output-styles"))
      .filter((f) => f.endsWith(".md"))
      .map((f) => `output-styles/${f}`),
    ...JOB_FILES,
  ];
  for (const rel of operatorFacing) {
    let text = read(rel);
    for (const exception of exceptions) text = text.split(exception).join("");
    assert.doesNotMatch(flat(text), /nothing blocking/i, `${rel} still uses "nothing blocking"`);
  }
});

// --- G — 1.79.0: evidence and probes never live in a product repo ---------
// W3c's standing process has a repo side (scripts/evidence-archive.mjs, a law
// test, .gitignore) and a plugin side: the two skills that run at the moments
// evidence piles up must say where it goes, or the repo side is the only thing
// holding the line and it only fires after the fact.

test("present-for-review and the thread close-out both send round evidence to the vault captures", () => {
  const presentForReview = read("skills/present-for-review/SKILL.md");
  carries(presentForReview, "**Evidence never lands in the product repo.**");
  assert.match(read("skills/routing/SKILL.md"), /archive round\s+evidence to the vault captures[^.]*`scripts\/evidence-archive\.mjs`/);
  for (const [name, text] of [["present-for-review", presentForReview]]) {
    assert.match(
      text,
      /~\/JHD\/vault\/main\/estate\/captures\/<product>-evidence\//,
      `${name} must name the archive path`,
    );
    assert.match(text, /scripts\/evidence-archive\.mjs/, `${name} must name the mover`);
    assert.match(text, /manifest/i, `${name} must require the manifest row`);
  }
});

// --- H — 1.79.0: Cursor is retired as a surface (operator ruling) ----------
// The corpus-drift test and every "Cursor snapshot tree" instruction are gone.
// `.cursor/rules/` stays: that path is where the always-on layer lives in a
// product repo regardless of editor, and the docs now say so rather than
// leaving the directory name reading as an editor dependency.

test("no shipped doc names Cursor as a surface or the retired sibling repo", () => {
  for (const rel of shippedDocs()) {
    const text = read(rel);
    assert.doesNotMatch(text, /discipline-cursor/, `${rel} still names the retired repo`);
    assert.doesNotMatch(text, /jhd-cursor-discipline/, `${rel} still names the retired remote`);
    assert.doesNotMatch(text, /sync-discipline-into-product/, `${rel} still names the retired sync script path`);
    // "Cursor" as a product name, not "cursor" the pointer or the `.cursor/` path.
    const surfaceMentions = (flat(text).match(/Cursor/g) || []).length;
    assert.equal(surfaceMentions, 0, `${rel} still names Cursor as a surface`);
  }
});

test("the .cursor/rules path survives, and says why the name is historical", () => {
  assert.match(read("AGENTS.md"), /`\.cursor\/rules\/` is\s+the always-on layer's path regardless of editor/);
  assert.match(read("hooks/scripts/sync-doer-rules.mjs"), /regardless of editor/);
});
