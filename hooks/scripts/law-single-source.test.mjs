// One home per law. Before 1.79.0 the same five laws were restated across up to
// eight files each — "NEVER call `Agent`" in doer-rules, three agent charters and
// four places in routing. A copied law drifts silently: the copy an agent happens
// to read wins, and nobody notices the two disagree. Each law below is DEFINED in
// exactly one shipped doc and pointed at everywhere else.
//
// Adding a sixth copy of any of these fails here. To move a law, change its `home`
// — do not relax the sweep.
// Run: node --test hooks/scripts/law-single-source.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const flat = (text) => text.replace(/\s+/g, " ");

// The job write-ups moved out of agents/ when roles were retired.
const JOB_FILES = ["skills/quality/references/BUILD-JOB.md", "skills/design-craft/references/DESIGN-JOB.md", "skills/research-synthesis/references/RESEARCH-JOB.md", "skills/release-deploy/references/RELEASE-GATE.md", "skills/issue-triage/references/BRIEF-SETUP.md", "skills/merge-review/SKILL.md"];

// Every agent-consumed doc the plugin ships — the law's blast radius. CHANGED.txt
// is the release log, not an agent-consumed doc, so it is not swept.
const shippedDocs = () => [
  ...JOB_FILES,
  ...readdirSync(join(repo, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => `skills/${d.name}/SKILL.md`)
    .filter((rel) => existsSync(join(repo, rel))),
  ...readdirSync(join(repo, "output-styles")).filter((f) => f.endsWith(".md")).map((f) => `output-styles/${f}`),
  "operator-rules.md",
  "doer-rules.md",
  "AGENTS.md",
  "README.md",
];

const LAWS = [
  {
    law: "the `Agent` prohibition on doers",
    home: "doer-rules.md",
    // Definition sentence, asserted verbatim at the home.
    definition: "Execute inline; your final message is the deliverable. **NEVER call `Agent`.**",
    // Any restatement anywhere else — the shape a sixth copy would take.
    elsewhere: /NEVER call\s+\*{0,2}`?Agent/i,
    pointer: "`doer-rules.md` § You are the doer",
    pointedFrom: ["skills/quality/references/BUILD-JOB.md", "skills/merge-review/SKILL.md", "skills/design-craft/references/DESIGN-JOB.md", "skills/routing/SKILL.md"],
  },
  {
    law: "the Open gaps wording",
    home: "doer-rules.md",
    definition: 'The `Open gaps` field is "none" or a list — never "nothing blocking."',
    elsewhere: /`Open gaps` field is "none" or a list/i,
    pointer: "see `doer-rules.md` § Fixed evidence return",
    pointedFrom: ["skills/quality/references/BUILD-JOB.md", "skills/merge-review/SKILL.md", "skills/design-craft/references/DESIGN-JOB.md"],
  },
  {
    law: "operator-facing status vocabulary",
    home: "output-styles/discipline.md",
    definition: "**Status is done or not done.**",
    elsewhere: /\*\*Status is done or not done\.\*\*/,
    pointer: "`output-styles/discipline.md` § Status is done or not done",
    pointedFrom: ["doer-rules.md"],
  },
  {
    law: "the doer port range",
    home: "doer-rules.md",
    definition: "Doers run verification servers on `:3220` and up.",
    elsewhere: /verification servers on `?:3220`? and up|:3220\+ doer servers/i,
    pointer: "`doer-rules.md` § Ports",
    pointedFrom: ["skills/routing/SKILL.md", "skills/webapp-testing/SKILL.md"],
  },
  {
    // 1.81.0: the cap dropped from three rounds to one-plus-a-red-round
    // (`lean-lane-cadence-2026-09-16`). The law moved value, not home.
    law: "the review round cap",
    home: "skills/merge-review/SKILL.md",
    definition: "**One review round is the default; hard\ncap: 2 review rounds per change.**",
    elsewhere: /hard cap: \d+ review rounds|there is no round [34]/i,
    pointer: "`skills/merge-review/SKILL.md` § Round cap",
    pointedFrom: ["skills/quality/references/BUILD-JOB.md", "skills/routing/references/OPERATOR-REPLIES.md", "skills/routing/references/BATON.md", "skills/wrap/SKILL.md", "skills/dispatch-brief/references/REVIEWER-BRIEF.md"],
  },
  {
    law: "the operator queue printed in full on every status",
    home: "skills/routing/references/OPERATOR-REPLIES.md",
    definition: '**Every status reply ends with "Needed from you" — this turn\'s new asks plus one link line to the Status doc, where the operator queue lives, in full, for this session\'s projects**',
    elsewhere: /every status reply ends with "Needed from you"/i,
    pointer: "needed-from-you.mjs --projects",
    pointedFrom: ["skills/wrap/SKILL.md", "skills/pause-resume/SKILL.md", "skills/present-for-review/SKILL.md", "skills/routing/references/BATON.md"],
  },
  {
    law: "the operator is the cheapest visual gate",
    home: "doer-rules.md",
    definition: "**The operator is the cheapest visual gate.**",
    elsewhere: /\*\*The operator is the cheapest visual gate\.\*\*/,
    pointer: "the operator is the cheapest visual gate",
    pointedFrom: ["skills/dispatch-brief/SKILL.md", "skills/prototype/SKILL.md", "skills/present-for-review/SKILL.md"],
  },
  {
    law: "one worktree name per lane",
    home: "doer-rules.md",
    definition: "**One worktree name per lane, and you remove only your own.**",
    elsewhere: /one worktree name per lane/i,
    pointer: "lane-named worktree",
    pointedFrom: ["skills/dispatch-brief/SKILL.md"],
  },
  {
    law: "touched gates per row, one full suite per lane",
    home: "doer-rules.md",
    definition: "**Touched gates per row; one full suite per lane.**",
    elsewhere: /touched gates per row/i,
    pointer: "`doer-rules.md` § Repo and safety",
    pointedFrom: ["skills/quality/references/BUILD-JOB.md"],
  },
  {
    law: "gate tiering (per-commit vs full-suite)",
    home: "skills/quality/SKILL.md",
    definition: "**Per commit, run typecheck plus the tests the change touches** — not the full suite.",
    elsewhere: /per commit,? run typecheck plus the tests the change touches/i,
    pointer: "`skills/quality/SKILL.md` § Gate tiering",
    pointedFrom: ["doer-rules.md"],
  },
  {
    law: "never end a turn waiting on a background gate",
    home: "doer-rules.md",
    definition: "**Never end a turn waiting on a background run.** Run gates in the foreground, or poll a\n  background run with a bounded wait inside the same turn",
    elsewhere: /never end a turn waiting on a background run/i,
    pointer: "`doer-rules.md` § You are the doer",
    pointedFrom: [],
  },
  {
    law: "engineer's own lock-row count before next: reviewer",
    home: "doer-rules.md",
    definition: "**Before `next: reviewer`, count the lock rows against your own per-criterion table**",
    elsewhere: /count the lock rows against (your own|the) per-criterion table/i,
    pointer: "`doer-rules.md` § Fixed evidence return",
    pointedFrom: [],
  },
  {
    law: "never kill, restart, or reuse a process you did not start",
    home: "doer-rules.md",
    definition: "**Never kill, restart, or reuse a process or port you did not start**",
    elsewhere: /never kill, restart,? or reuse a process/i,
    pointer: "`doer-rules.md` § Ports",
    pointedFrom: [],
  },
  {
    law: "a SendMessage from the parent is a legitimate continuation",
    home: "doer-rules.md",
    definition: "**A `SendMessage` from the parent session is a legitimate continuation of the brief**",
    elsewhere: /`SendMessage` from the parent session is a legitimate continuation/i,
    pointer: "`doer-rules.md` § You are the doer",
    pointedFrom: [],
  },
  {
    law: "build-identity proof runs a real install in a scratch tree",
    home: "skills/merge-review/references/reviewer-evidence-and-floor.md",
    definition: "**A build-identity proof runs each arm in its own scratch tree with a real package install**",
    elsewhere: /build-identity proof runs each arm in its own scratch tree with a real package install/i,
    pointer: "`skills/merge-review/references/reviewer-evidence-and-floor.md` § Evidence",
    pointedFrom: [],
  },
];

for (const { law, home, definition, elsewhere, pointer, pointedFrom } of LAWS) {
  test(`${law} is defined verbatim at its one home (${home})`, () => {
    assert.ok(
      flat(read(home)).includes(flat(definition)),
      `${home} no longer carries the definition verbatim: ${definition}`,
    );
  });

  test(`${law} is restated nowhere but ${home}`, () => {
    const copies = shippedDocs()
      .filter((rel) => rel !== home)
      .filter((rel) => elsewhere.test(flat(read(rel))));
    assert.deepEqual(copies, [], `${law} is duplicated in: ${copies.join(", ")} — point at ${home} instead`);
  });

  test(`${law} is pointed at from every site that used to restate it`, () => {
    const missing = pointedFrom.filter((rel) => !flat(read(rel)).includes(flat(pointer)));
    assert.deepEqual(missing, [], `missing the pointer "${pointer}": ${missing.join(", ")}`);
  });
}
