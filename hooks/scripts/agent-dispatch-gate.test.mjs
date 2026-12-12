// Tests for the Agent dispatch gate. Outcome checks refuse (explicit model,
// local justification, Figma resolve result, and the Bash kill/force-push/Mac-job
// checks); form checks fix or warn (DISC-351 step 5): the description label and
// the Bash agent label are rebuilt, {HOUSE} is filled, a component/system brief
// gets a progress path, and the Skills line, Source-contract lock rows and a line
// brief's read-back ask warn. There is no word cap. All are asserted here against
// the fixtures the dispatch brief named: malformed and well-formed, plus
// per-check fixtures for the newer checks. The fixtures are exported so the
// runtime dry-run in the evidence return drives the same objects the unit
// tests do, rather than a hand-typed approximation.
// Run: node --test hooks/scripts/agent-dispatch-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { readFileSync, readdirSync, realpathSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  checkAgentDispatch,
  checkSkillsNamed,
  checkUnfilledPlaceholders,
  checkSourceContractLockRows,
  checkComponentSystemProgress,
  registerLaneFromPrompt,
  normaliseDescription,
  fillPlaceholders,
  fillProgressPath,
  defaultProgressPath,
  formatNotes,
  houseRulesBlock,
  EXEMPT_SUBAGENTS,
  SOURCE_CONTRACT_CELLS,
  findRepoContext,
  otherSessionsOnRepo,
  activeSiblingWorktrees,
  buildActiveWorkWarning,
  activeWorkWarning,
  loadWarning,
  checkBashAgentLabel,
  checkBashKillByName,
  killsByName,
  launchesAgent,
} from "../bin/agent-dispatch-gate.mjs";
import { loadRegistry, saveRegistry, withRegistryLock } from "../bin/progress-registry.mjs";

// The host load must never change what a test sees: pin a calm source for every spawned gate.
process.env.DISCIPLINE_LOADAVG = "0,4";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const gate = join(repo, "hooks", "bin", "agent-dispatch-gate.mjs");

function tempRegistryPath() {
  return join(mkdtempSync(join(tmpdir(), "dispatch-gate-registry-")), "registry.json");
}

// --- Fixtures -------------------------------------------------------------

export const WELL_FORMED = {
  description: "cloud — engineer (sonnet): rebind the nav tokens",
  model: "sonnet",
  subagent_type: "engineer",
  prompt: [
    "You are the Engineer.",
    "",
    "**Goal.** The nav row binds every dimension through the export's token names.",
    // A path with no real repo behind it — the active-work check (below)
    // fails closed to nothing-to-warn-about for a repo it can't `git` against,
    // which keeps this fixture's "prints nothing" test meaningful without
    // depending on any real machine's actual worktree state.
    "**Context.** Contract: the design-handoff pair at the path below; repo ~/JHD/no-such-fixture-repo/main, branch chore/foundations.",
    "**Constraints.** Standing rules: doer-rules.md.",
    "Skills: quality, test-first, handoff-to-code",
    "**Done-when.** unbound-custom-props and the checksum test are green.",
    "",
    "## Locked decisions",
    "| # | Operator said (verbatim) | Means technically |",
    "| - | --- | --- |",
    '| 1 | "on the grid" | display:grid container, children placed by grid-column |',
  ].join("\n"),
};

export const MALFORMED = {
  // No surface prefix, no parenthesised model, and `model` unset.
  description: "Fix the nav",
  subagent_type: "engineer",
  prompt: "Have a look at the nav and sort out whatever looks off.",
};

// --- Description shape ----------------------------------------------------

test("the well-formed fixture passes every check", () => {
  assert.deepEqual(checkAgentDispatch(WELL_FORMED), { ok: true });
});

test("the malformed fixture (no model) is refused on the model, the outcome check", () => {
  const verdict = checkAgentDispatch(MALFORMED);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.item, "model");
  assert.match(verdict.reason, /model:/);
});

test("a malformed label with a model set is rebuilt, never refused", () => {
  const verdict = checkAgentDispatch({ ...MALFORMED, model: "sonnet" });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.input.description, "cloud — engineer (sonnet): Fix the nav");
  assert.deepEqual(verdict.notes.filter((n) => n.item === "description").map((n) => n.kind), ["fixed"]);
});

test("label fixes: dash, missing surface, missing or wrong model, persona from subagent_type", () => {
  const cases = [
    ["cloud - engineer (sonnet): x", "cloud — engineer (sonnet): x"],
    ["cloud – engineer (sonnet): x", "cloud — engineer (sonnet): x"],
    ["local -- reviewer (sonnet): x", "local — reviewer (sonnet): x"],
    ["engineer (sonnet): x", "cloud — engineer (sonnet): x"],
    ["cloud — engineer: x", "cloud — engineer (sonnet): x"],
    ["cloud — engineer (): x", "cloud — engineer (sonnet): x"],
    ["cloud — engineer (opus): x", "cloud — engineer (sonnet): x"],
    ["cloud — (opus): x", "cloud — engineer (sonnet): x"],
    ["Fix the nav", "cloud — engineer (sonnet): Fix the nav"],
  ];
  for (const [given, want] of cases) {
    assert.equal(normaliseDescription(given, { model: "sonnet", job: "engineer" }).description, want, given);
  }
});

test("label warnings: an unknown surface or an empty task is left as written and the dispatch runs", () => {
  for (const bad of ["remote — engineer (sonnet): x", "cloud — engineer (sonnet):"]) {
    const verdict = checkAgentDispatch({ ...WELL_FORMED, description: bad });
    assert.equal(verdict.ok, true, bad);
    assert.equal(verdict.input, undefined, "nothing to rewrite");
    assert.equal(verdict.notes.find((n) => n.item === "description").kind, "warning", bad);
  }
});

test("the brief's Job: line names the label; the agent type is only the fallback", () => {
  const v = checkAgentDispatch({ ...WELL_FORMED, subagent_type: "general-purpose", description: "check the build", prompt: `Job: review\n${WELL_FORMED.prompt}` });
  assert.equal(v.input.description, "cloud — review (sonnet): check the build");
});

test("the persona comes from a plugin-scoped subagent_type without its prefix", () => {
  const v = checkAgentDispatch({ ...WELL_FORMED, subagent_type: "discipline:reviewer", description: "check the build" });
  assert.equal(v.input.description, "cloud — reviewer (sonnet): check the build");
});

// --- Model ----------------------------------------------------------------

test("an unset or blank model is blocked and the message names the model", () => {
  for (const model of [undefined, "", "   "]) {
    const verdict = checkAgentDispatch({ ...WELL_FORMED, model });
    assert.equal(verdict.item, "model", `model=${JSON.stringify(model)}`);
    assert.match(verdict.reason, /model:/);
    assert.match(verdict.reason, /inherits the parent's/);
    assert.equal(checkAgentDispatch({ ...MALFORMED, model }).item, "model", "the label is no excuse");
  }
});

// --- No word cap (DISC-351 step 5: "Remove the word cap") -----------------

test("a long brief is never refused or warned for its length", () => {
  const prompt = WELL_FORMED.prompt + "\n" + "word ".repeat(5000);
  assert.deepEqual(checkAgentDispatch({ ...WELL_FORMED, prompt }), { ok: true });
});

// --- Exemptions -----------------------------------------------------------

test("Explore, Plan and the built-in utility agents are exempt — not job dispatches", () => {
  for (const subagent_type of EXEMPT_SUBAGENTS) {
    const verdict = checkAgentDispatch({ ...MALFORMED, subagent_type });
    assert.equal(verdict.ok, true, subagent_type);
    assert.equal(verdict.exempt, subagent_type);
  }
});

test("the exemption is exactly five named subagents, not every unnamed one", () => {
  assert.deepEqual([...EXEMPT_SUBAGENTS].sort(), ["Explore", "Plan", "claude-code-guide", "statusline-setup", "web-fetch"]);
  assert.equal(checkAgentDispatch({ ...MALFORMED, subagent_type: "general-purpose" }).ok, false);
});

// --- The hook process itself ---------------------------------------------

const run = (payload) =>
  spawnSync(process.execPath, [gate], { input: JSON.stringify(payload), encoding: "utf8" });

test("the hook process denies the malformed dispatch with a PreToolUse deny", () => {
  const result = run({ tool_name: "Agent", tool_input: MALFORMED });
  assert.equal(result.status, 0, "a hook always exits 0; the verdict rides in stdout");
  const out = JSON.parse(result.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /model:/);
});

test("the hook process allows a fixable dispatch with the repaired input and says what it fixed", () => {
  const result = run({ tool_name: "Agent", tool_input: { ...MALFORMED, model: "sonnet", prompt: "Skills: quality.\n{HOUSE}" } });
  const out = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, "allow");
  assert.equal(out.updatedInput.description, "cloud — engineer (sonnet): Fix the nav");
  assert.equal(out.updatedInput.model, "sonnet", "updatedInput replaces the whole input, so unchanged fields are kept");
  assert.equal(out.updatedInput.subagent_type, "engineer");
  assert.ok(out.updatedInput.prompt.includes(houseRulesBlock().trim().split("\n")[0]), "{HOUSE} filled from HOUSE-RULES.md");
  assert.match(out.additionalContext, /Dispatch gate fixed description/);
  assert.match(out.additionalContext, /Dispatch gate fixed placeholder/);
});

test("the hook process allows a warn-only dispatch with no updatedInput", () => {
  const prompt = WELL_FORMED.prompt.replace(/^Skills:.*\n/m, "");
  const out = JSON.parse(run({ tool_name: "Agent", tool_input: { ...WELL_FORMED, prompt } }).stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, "allow");
  assert.equal(out.updatedInput, undefined);
  assert.match(out.additionalContext, /Dispatch gate warning — skills/);
});

test("the hook process passes the well-formed dispatch silently", () => {
  const result = run({ tool_name: "Agent", tool_input: WELL_FORMED });
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), "", "an allowed dispatch prints nothing");
});

test("input the gate cannot read is allowed, never denied on its own confusion", () => {
  for (const input of ["", "not json", "{}", '{"tool_name":"Agent"}']) {
    const result = spawnSync(process.execPath, [gate], { input, encoding: "utf8" });
    assert.equal(result.status, 0);
    assert.equal(result.stdout.trim(), "", JSON.stringify(input));
  }
});

// --- Skills named (1.92.0, every persona) ----------------------------------

test("a prompt with no Skills: line warns for every persona, not just build verbs, and still runs", () => {
  for (const persona of ["engineer", "ux-designer", "reviewer", "researcher", "releaseops"]) {
    const verdict = checkAgentDispatch({
      ...WELL_FORMED,
      subagent_type: persona,
      prompt: WELL_FORMED.prompt.replace(/^Skills:.*\n/m, ""),
    });
    assert.equal(verdict.ok, true, persona);
    const note = verdict.notes.find((n) => n.item === "skills");
    assert.equal(note.kind, "warning", persona);
    assert.match(note.text, /`Skills:` line/);
    assert.match(note.text, /`Skills: none`/);
  }
});

test("a line-start Skills: line naming at least one real skill passes: bare, comma list, plugin:skill, bold", () => {
  for (const line of [
    "Skills: quality",
    "Skills: quality, test-first, handoff-to-code",
    "Skills: quality; test-first.",
    "Skills: discipline:test-first",
    "Skills: `quality`, `motion`",
    "**Skills:** quality",
    "Skills: not-a-skill-anywhere, quality", // at least one exists
    "Skills: quality (the done bar), test-first (red first)", // a gloss after the name
  ]) assert.equal(checkSkillsNamed(`Job: build\n${line}\n## Goal\nx`), null, line);
  assert.equal(checkSkillsNamed("Skills: quality"), null, "no Job: line is needed when a skill is named");
});

test("every skill folder in the plugin is a name the line may carry", () => {
  for (const name of readdirSync(join(repo, "skills"))) assert.equal(checkSkillsNamed(`Skills: ${name}`), null, name);
});

test("a Skills: line that names no real skill, or sits mid-sentence, warns", () => {
  for (const prompt of [
    "Job: build\nSkills: none to load (read-only audit)", // slipped: read as a name (findings D-15)
    "Job: build\nThis needs design skills: be careful.", // slipped: no Skills line at all
    "Job: build\nConstraints. Skills: quality.", // mid-line
    "Job: build\nskill: motion, capture-figma.",
    "Job: build\nSkills: .",
    "Job: build\nSkills:",
    "Job: build\nSkills: be careful",
    "Job: build\nSkills: not-a-skill-anywhere",
    "Job: build\nSkills: :quality",
    "No skills line at all.",
  ]) assert.equal(checkSkillsNamed(prompt)?.item, "skills", prompt);
});

test("the literal `Skills: none` passes only on a brief that has its Job: line", () => {
  assert.equal(checkSkillsNamed("Job: review\nSkills: none\n## Goal\nx"), null);
  assert.equal(checkSkillsNamed("**Job:** research\nSkills: none"), null);
  assert.equal(checkSkillsNamed("Skills: none\n## Goal\nx")?.item, "skills", "no Job: line");
  assert.equal(checkSkillsNamed("Job: review\nSkills: None")?.item, "skills");
  assert.equal(checkSkillsNamed("Job: review\nSkills: none needed")?.item, "skills");
});

// --- Source-contract lock rows (1.92.0, Change 1) --------------------------

const SOURCE_CONTRACT_WELL_FORMED = {
  ...WELL_FORMED,
  prompt: [
    "You are the Engineer.",
    "## Source contract",
    "- Export: /abs/design-handoff-nav.md · nodes: #12, #14",
    "Skills: quality, handoff-to-code",
    "",
    "## Locked decisions",
    "| # | Operator said (verbatim) | Source |",
    "| - | --- | --- |",
    '| 1 | "the custom cursor stays" | operator-round |',
    '| 2 | "export is silent on hover blur" | export-silent |',
  ].join("\n"),
};

test("a well-formed Source-contract brief passes", () => {
  assert.equal(checkSourceContractLockRows(SOURCE_CONTRACT_WELL_FORMED.prompt), null);
  assert.ok(checkAgentDispatch(SOURCE_CONTRACT_WELL_FORMED).ok);
});

test("a Source-contract brief using 'Means technically' instead of Source is blocked", () => {
  const prompt = SOURCE_CONTRACT_WELL_FORMED.prompt.replace("Source |", "Means technically |");
  const verdict = checkSourceContractLockRows(prompt);
  assert.equal(verdict.item, "lock-rows");
  assert.match(verdict.reason, /Means technically/);
});

test("a Source-contract lock row with a free-text source cell is blocked", () => {
  const prompt = SOURCE_CONTRACT_WELL_FORMED.prompt.replace(
    '"the custom cursor stays" | operator-round |',
    '"the custom cursor stays" | recommended |',
  );
  const verdict = checkSourceContractLockRows(prompt);
  assert.equal(verdict.item, "lock-rows");
  assert.match(verdict.reason, /export-silent \| export-vs-ruling \| operator-round/);
});

test("a Source-contract lock row whose quote carries a backticked token is blocked", () => {
  const prompt = SOURCE_CONTRACT_WELL_FORMED.prompt.replace(
    '"the custom cursor stays" | operator-round |',
    '"use `--cursor-size-md` for the cursor" | operator-round |',
  );
  const verdict = checkSourceContractLockRows(prompt);
  assert.equal(verdict.item, "lock-rows");
  assert.match(verdict.reason, /backticked/);
});

test("a Source-contract lock row whose quote carries a function call is blocked", () => {
  const prompt = SOURCE_CONTRACT_WELL_FORMED.prompt.replace(
    '"the custom cursor stays" | operator-round |',
    '"wire it through `riseOrder()`" | operator-round |',
  );
  assert.equal(checkSourceContractLockRows(prompt).item, "lock-rows");
});

test("a Source-contract lock row whose quote carries an easing curve is blocked", () => {
  const prompt = SOURCE_CONTRACT_WELL_FORMED.prompt.replace(
    '"the custom cursor stays" | operator-round |',
    '"use `cubic-bezier(0.23,1,0.32,1)`" | operator-round |',
  );
  assert.equal(checkSourceContractLockRows(prompt).item, "lock-rows");
});

test("a bad lock row warns on the dispatch and never refuses it", () => {
  for (const bad of ['"x" | recommended |', '"use `--cursor-size-md`" | operator-round |']) {
    const prompt = SOURCE_CONTRACT_WELL_FORMED.prompt.replace('"the custom cursor stays" | operator-round |', bad);
    const v = checkAgentDispatch({ ...SOURCE_CONTRACT_WELL_FORMED, prompt });
    assert.equal(v.ok, true, bad);
    assert.equal(v.notes.find((n) => n.item === "lock-rows").kind, "warning", bad);
    assert.equal(v.input, undefined, "a warning never rewrites the brief");
  }
  const header = SOURCE_CONTRACT_WELL_FORMED.prompt.replace("Source |", "Means technically |");
  assert.equal(checkAgentDispatch({ ...SOURCE_CONTRACT_WELL_FORMED, prompt: header }).notes[0].item, "lock-rows");
});

test("a prompt with no ## Source contract heading skips the lock-row check entirely", () => {
  assert.equal(checkSourceContractLockRows(WELL_FORMED.prompt), null);
});

test("the three legal Source cells are exactly export-silent | export-vs-ruling | operator-round", () => {
  assert.deepEqual([...SOURCE_CONTRACT_CELLS].sort(), ["export-silent", "export-vs-ruling", "operator-round"]);
});

// --- Component/system briefs name a progress path (1.95.0) ----------------

const COMPONENT_WITH_PROGRESS = {
  ...WELL_FORMED,
  prompt: WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress\n`/Users/x/vault/main/projects/p/evidence/2026-09-25/progress.md`\n\n**Done-when.**",
  ),
};

test("a component brief with a ## Progress path passes", () => {
  assert.equal(checkComponentSystemProgress(COMPONENT_WITH_PROGRESS.prompt), null);
  assert.ok(checkAgentDispatch(COMPONENT_WITH_PROGRESS).ok);
});

test("a component brief with no ## Progress heading is blocked", () => {
  const prompt = WELL_FORMED.prompt.replace("**Done-when.**", "Size: component.\n\n**Done-when.**");
  const verdict = checkComponentSystemProgress(prompt);
  assert.equal(verdict.item, "progress-path");
  assert.match(verdict.reason, /progress-path:/);
  const v = checkAgentDispatch({ ...WELL_FORMED, prompt }, { now: Date.UTC(2026, 10, 23, 8, 30) });
  assert.equal(v.ok, true, "a missing progress path is fixed, not refused");
  assert.equal(findProgressPathOf(v.input.prompt), "~/.claude/progress/20261123-0830-rebind-the-nav-tokens-progress.md");
  assert.equal(v.notes.find((n) => n.item === "progress-path").kind, "fixed");
});

const findProgressPathOf = (prompt) => (checkComponentSystemProgress(prompt) ? null : /`([^`]*progress\.md)`/.exec(prompt.slice(prompt.search(/^## Progress/m)))?.[1]);

test("a ## Progress heading with prose only gets the path on its next line, the prose kept", () => {
  const prompt = "Size: system\nSkills: quality\n\n## Progress\nper doer-rules.md\n\n## Done-when\nGreen.";
  const { prompt: out, path } = fillProgressPath(prompt, "cloud — engineer (sonnet): Build It", Date.UTC(2026, 0, 2, 3, 4));
  assert.equal(path, "~/.claude/progress/20260102-0304-build-it-progress.md");
  assert.match(out, /## Progress\n`~\/\.claude\/progress\/20260102-0304-build-it-progress\.md`\nper doer-rules\.md/);
  assert.equal(checkComponentSystemProgress(out), null, "the fixed brief passes the detector");
});

test("the fixed progress path is registered as the lane's, so the progress floor watches it", () => {
  const registryPath = tempRegistryPath();
  const prompt = WELL_FORMED.prompt.replace("**Done-when.**", "Size: component.\n\n**Done-when.**");
  const result = spawnSync(process.execPath, [gate], {
    input: JSON.stringify({ tool_name: "Agent", session_id: "s-fix", tool_input: { ...WELL_FORMED, prompt } }),
    encoding: "utf8",
    env: { ...process.env, DISCIPLINE_PROGRESS_REGISTRY: registryPath },
  });
  const out = JSON.parse(result.stdout).hookSpecificOutput;
  const lanes = loadRegistry(registryPath);
  assert.equal(lanes.length, 1);
  assert.ok(lanes[0].path.endsWith("-rebind-the-nav-tokens-progress.md"), lanes[0].path);
  assert.ok(out.updatedInput.prompt.includes("## Progress"));
});

test("a system brief with no ## Progress heading is blocked too", () => {
  const prompt = WELL_FORMED.prompt.replace("**Done-when.**", "Size: system.\n\n**Done-when.**");
  assert.equal(checkComponentSystemProgress(prompt).item, "progress-path");
});

test("a component brief with a ## Progress heading but no path is blocked", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress\n\n## Interrogated\ninline, clear.\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(prompt).item, "progress-path");
});

test("a line brief carries no progress-path requirement — stays exempt", () => {
  const prompt = WELL_FORMED.prompt.replace("**Done-when.**", "Size: line.\n\n**Done-when.**");
  assert.equal(checkComponentSystemProgress(prompt), null);
  assert.ok(checkAgentDispatch({ ...WELL_FORMED, prompt }).ok);
});

test("a prompt naming no Size: class at all is not scoped by this check", () => {
  assert.equal(checkComponentSystemProgress(WELL_FORMED.prompt), null);
});

// A red finding on this check: any non-heading text after `## Progress` was
// accepted as "a path" — `## Progress\nAppend one line per milestone as you
// go, per doer-rules.md.` passed even though it names no path. The check must
// require the Progress section to actually carry a path (absolute, `~/`, or
// backticked, ending in a file name), not merely non-empty prose.
test("prose-only — a Progress section naming a filename in a sentence, not a path, is refused", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress\nAppend one line per milestone as you go, per doer-rules.md.\n\n**Done-when.**",
  );
  const verdict = checkComponentSystemProgress(prompt);
  assert.equal(verdict.item, "progress-path");
  assert.match(verdict.reason, /progress-path:/);
  assert.match(verdict.reason, /naming a progress-file path/);
});

test("absolute path — an unbacktick'd absolute path under the heading passes", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress\nAppend one line per milestone at /Users/x/vault/main/projects/p/evidence/progress.md as you go.\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(prompt), null);
});

test("backticked path — a `~/…` path in backticks under the heading passes", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: system.\n\n## Progress\nAppend a line per milestone to `~/JHD/vault/main/projects/p/evidence/progress.md`.\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(prompt), null);
});

test("path on the heading line — the path can sit on the `## Progress` line itself", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress: /Users/x/vault/main/projects/p/evidence/progress.md\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(prompt), null);
});

// Re-run every real brief shape already exercised above, so the tightened
// path rule does not regress a passing/blocked fixture it was not meant to
// touch.
test("re-run: every existing progress-path fixture still resolves the same way under the tightened rule", () => {
  assert.equal(checkComponentSystemProgress(COMPONENT_WITH_PROGRESS.prompt), null, "backticked absolute path fixture");
  assert.ok(checkAgentDispatch(COMPONENT_WITH_PROGRESS).ok, "backticked absolute path fixture, full dispatch");

  const noHeading = WELL_FORMED.prompt.replace("**Done-when.**", "Size: component.\n\n**Done-when.**");
  assert.equal(checkComponentSystemProgress(noHeading).item, "progress-path", "no heading at all");

  const systemNoHeading = WELL_FORMED.prompt.replace("**Done-when.**", "Size: system.\n\n**Done-when.**");
  assert.equal(checkComponentSystemProgress(systemNoHeading).item, "progress-path", "system, no heading");

  const headingNoPath = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress\n\n## Interrogated\ninline, clear.\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(headingNoPath).item, "progress-path", "heading present, no path, no prose");

  const line = WELL_FORMED.prompt.replace("**Done-when.**", "Size: line.\n\n**Done-when.**");
  assert.equal(checkComponentSystemProgress(line), null, "line stays exempt");

  assert.equal(checkComponentSystemProgress(WELL_FORMED.prompt), null, "no Size: class at all — unscoped");
});

// A red finding on this check: any real path was accepted as "the" progress
// path, even a path to an unrelated file the brief points at for some other
// reason (e.g. a style guide read for tone). The path's own file name must
// contain "progress" — a real, well-formed, backticked path to a file that
// is not a progress file is refused the same as prose naming no path at all.
test("unrelated path — a real backticked path to a non-progress file is refused", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress\nSee `/Users/x/vault/main/references/style-guide.md` for tone before you begin.\n\n**Done-when.**",
  );
  const verdict = checkComponentSystemProgress(prompt);
  assert.equal(verdict.item, "progress-path");
  assert.match(verdict.reason, /progress-path:/);
});

test("progress path — absolute, unbacktick'd, passes", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress\nAppend one line per milestone at /Users/x/vault/main/projects/p/evidence/progress.md as you go.\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(prompt), null);
});

test("progress path — `~/…`, backticked, passes", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: system.\n\n## Progress\nAppend a line per milestone to `~/JHD/vault/main/projects/p/evidence/progress.md`.\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(prompt), null);
});

test("progress path — backticked absolute path, passes", () => {
  assert.equal(checkComponentSystemProgress(COMPONENT_WITH_PROGRESS.prompt), null);
});

test("progress path — on the `## Progress` heading's own line, passes", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress: /Users/x/vault/main/projects/p/evidence/progress.md\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(prompt), null);
});

test("prose still refused — a Progress section naming no path at all", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n## Progress\nAppend one line per milestone as you go, per doer-rules.md.\n\n**Done-when.**",
  );
  const verdict = checkComponentSystemProgress(prompt);
  assert.equal(verdict.item, "progress-path");
  assert.match(verdict.reason, /progress-path:/);
});

// A red finding: the gate refused a brief whose Context bullet quoted the
// progress heading in backticks before the real heading — `.search()` with
// no line anchor matched the first mention of "## Progress" anywhere in the
// prompt, backticked or not, so the quoted mention (with no path after it)
// was taken for the section and the real heading below it, path and all,
// was never read. Only a heading at the true start of a line counts.
test("a Context bullet quoting `## Progress` in backticks before the real heading still passes", () => {
  const prompt = WELL_FORMED.prompt.replace(
    "**Done-when.**",
    "Size: component.\n\n" +
      "**Context.** Write to `## Progress` every 10 minutes per doer-rules.md.\n\n" +
      "## Progress\n`/Users/x/vault/main/projects/p/evidence/progress.md`\n\n**Done-when.**",
  );
  assert.equal(checkComponentSystemProgress(prompt), null);
  assert.ok(checkAgentDispatch({ ...WELL_FORMED, prompt }).ok);
});

// --- Lane registry (progress-hooks fix round, 2026-09-27: "make it need no
// memory") --------------------------------------------------------------

test("registerLaneFromPrompt writes a lane entry for a real ## Progress path, stamped with the session id", () => {
  const registryPath = tempRegistryPath();
  process.env.DISCIPLINE_PROGRESS_REGISTRY = registryPath;
  try {
    registerLaneFromPrompt(COMPONENT_WITH_PROGRESS.prompt, "parent-session-abc", 1000);
    const entries = loadRegistry(registryPath);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].path, "/Users/x/vault/main/projects/p/evidence/2026-09-25/progress.md");
    assert.equal(entries[0].sessionId, "parent-session-abc");
    assert.equal(entries[0].dispatchedAt, 1000);
    assert.deepEqual(Object.keys(entries[0]).sort(), ["dispatchedAt", "path", "repo", "sessionId"], "the row carries only fields something reads");
    assert.equal(entries[0].repo, null, "no Worktree: line, so no repo is guessed from the brief's prose");
  } finally {
    delete process.env.DISCIPLINE_PROGRESS_REGISTRY;
  }
});

test("registerLaneFromPrompt stamps null when no session id is on the hook input", () => {
  const registryPath = tempRegistryPath();
  process.env.DISCIPLINE_PROGRESS_REGISTRY = registryPath;
  try {
    registerLaneFromPrompt(COMPONENT_WITH_PROGRESS.prompt, undefined, 1000);
    assert.equal(loadRegistry(registryPath)[0].sessionId, null);
  } finally {
    delete process.env.DISCIPLINE_PROGRESS_REGISTRY;
  }
});

test("registerLaneFromPrompt registers nothing for a line lane (no ## Progress)", () => {
  const registryPath = tempRegistryPath();
  process.env.DISCIPLINE_PROGRESS_REGISTRY = registryPath;
  try {
    registerLaneFromPrompt(WELL_FORMED.prompt, "parent-session-abc");
    assert.deepEqual(loadRegistry(registryPath), []);
  } finally {
    delete process.env.DISCIPLINE_PROGRESS_REGISTRY;
  }
});

test("the hook process registers a lane for a well-formed component dispatch, stamped with session_id off the hook input", () => {
  const registryPath = tempRegistryPath();
  const result = spawnSync(process.execPath, [gate], {
    input: JSON.stringify({ tool_name: "Agent", tool_input: COMPONENT_WITH_PROGRESS, session_id: "parent-session-xyz" }),
    encoding: "utf8",
    env: { ...process.env, DISCIPLINE_PROGRESS_REGISTRY: registryPath },
  });
  assert.equal(result.status, 0);
  const entries = loadRegistry(registryPath);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].path, "/Users/x/vault/main/projects/p/evidence/2026-09-25/progress.md");
  assert.equal(entries[0].sessionId, "parent-session-xyz");
});

test("the hook process registers nothing for an Explore/Plan exemption", () => {
  const registryPath = tempRegistryPath();
  const result = spawnSync(process.execPath, [gate], {
    input: JSON.stringify({ tool_name: "Agent", tool_input: { ...MALFORMED, subagent_type: "Explore" } }),
    encoding: "utf8",
    env: { ...process.env, DISCIPLINE_PROGRESS_REGISTRY: registryPath },
  });
  assert.equal(result.status, 0);
  assert.deepEqual(loadRegistry(registryPath), []);
});

test("the hook process registers nothing for a denied (malformed) dispatch", () => {
  const registryPath = tempRegistryPath();
  const result = spawnSync(process.execPath, [gate], {
    input: JSON.stringify({ tool_name: "Agent", tool_input: MALFORMED }),
    encoding: "utf8",
    env: { ...process.env, DISCIPLINE_PROGRESS_REGISTRY: registryPath },
  });
  assert.equal(result.status, 0);
  assert.deepEqual(loadRegistry(registryPath), []);
});

// --- Wiring ---------------------------------------------------------------

test("hooks.json fires the gate on Agent dispatches", () => {
  const hooks = JSON.parse(readFileSync(join(repo, "hooks", "hooks.json"), "utf8"));
  const pre = hooks.hooks.PreToolUse;
  const entry = pre.find((h) => /Agent/.test(h.matcher));
  assert.ok(entry, "no PreToolUse entry matching Agent");
  assert.match(entry.hooks[0].command, /agent-dispatch-gate\.mjs/);
  assert.match(entry.hooks[0].command, /\$\{CLAUDE_PLUGIN_ROOT\}/);
});

// --- Active-work warning (operator-approved scope add, 2026-09-28 — warn
// before dispatching into a repo that may already have work in flight;
// never a deny) ------------------------------------------------------------

test("findRepoContext reads the line-start Worktree: path, bare or as the Source contract's list item, and nothing else", () => {
  for (const [prompt, want] of [
    ["## Context\nWorktree: /home/user/wt/a\n", "/home/user/wt/a"],
    ["## Source contract\n- Export: /x/e.md\n- Worktree: /home/user/wt/b · the doer quotes the companion it read\n", "/home/user/wt/b"],
    ["Worktree: `/home/user/wt/c`\n", "/home/user/wt/c"],
    ["Worktree: ~/JHD/portfolio/worktrees/fix-1", `${process.env.HOME}/JHD/portfolio/worktrees/fix-1`],
    ["**Worktree:** /home/user/wt/d", "/home/user/wt/d"],
    ["Worktree: /home/user/wt/e.\n", "/home/user/wt/e"],
    ["Worktree: /home/user/wt/first\nWorktree: /home/user/wt/second", "/home/user/wt/first"],
  ]) assert.equal(findRepoContext(prompt)?.worktreePath, want, prompt);
});

test("findRepoContext reads no path out of prose: sentences that name a repo or a worktree are not the line", () => {
  for (const prompt of [
    "Do not touch the repo /home/user/jhd-vault. Work in a worktree, never a root clone.", // read the vault as repo and worktree (findings D-06)
    "do not write to either repo (use a copy under /tmp/x/d-work/ if unsure)", // filed d-work as the repo
    "Repository: /home/user/wt/a\nCheckout: /home/user/wt/a",
    "## Context\n- Repo `~/JHD/portfolio`, worktree `worktrees/fix-1f8b8b4-nav`.\n",
    "Context: repo ~/JHD/portfolio/main, branch chore/foundations.",
    "The Worktree: /home/user/wt/a is ready.", // mid-line
    "Worktree: worktrees/fix-1", // not an absolute path
    "Worktree:",
    "Fix the thing, no path mentioned.",
  ]) assert.equal(findRepoContext(prompt), null, prompt);
});

test("findRepoContext names the repo the worktree belongs to, from git; a path with no checkout behind it has none", () => {
  const repoDir = realpathSync(makeScratchRepo());
  const wt = join(realpathSync(tempDir("dispatch-gate-wt-")), "lane");
  execFileSync("git", ["-C", repoDir, "worktree", "add", "-q", wt, "-b", "lane-branch"]);
  try {
    assert.deepEqual(findRepoContext(`Worktree: ${wt}\n`), { repoPath: repoDir, worktreePath: wt });
    assert.deepEqual(findRepoContext(`Worktree: ${repoDir}\n`), { repoPath: repoDir, worktreePath: repoDir }, "the root clone names itself");
    assert.deepEqual(findRepoContext("Worktree: /no/such/checkout\n"), { repoPath: null, worktreePath: "/no/such/checkout" });
  } finally {
    execFileSync("git", ["-C", repoDir, "worktree", "remove", "--force", wt]);
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test("a build brief above line with no Worktree: line is warned and still runs; with the line, or as another job or a line brief, it is not", () => {
  const brief = (lines) => ({ ...WELL_FORMED, prompt: ["Job: build", "Size: component", "Skills: quality", ...lines, "## Progress", "`/v/p/evidence/progress.md`"].join("\n") });
  const worktreeNote = (input) => { const v = checkAgentDispatch(input); assert.equal(v.ok, true); return (v.notes || []).find((n) => n.item === "worktree"); };
  const missing = worktreeNote(brief(["Work in the portfolio repo /home/user/jhd-portfolio, in a worktree."]));
  assert.equal(missing.kind, "warning");
  assert.match(missing.text, /`Worktree: <absolute path>`/);
  assert.equal(worktreeNote(brief(["Worktree: /home/user/wt/a"])), undefined);
  assert.equal(worktreeNote(brief(["## Source contract", "- Worktree: /home/user/wt/a · the doer quotes the companion"])), undefined);
  assert.equal(worktreeNote({ ...WELL_FORMED, prompt: "Job: build\nSize: system\nSkills: quality\n## Progress\n`/v/p/progress.md`" }).kind, "warning", "system");
  assert.equal(worktreeNote({ ...WELL_FORMED, prompt: "Job: build\nSize: line\nSkills: quality" }), undefined, "a line brief");
  assert.equal(worktreeNote({ ...WELL_FORMED, prompt: "Job: research\nSize: component\nSkills: quality\n## Progress\n`/v/p/progress.md`" }), undefined, "not a build");
  assert.equal(worktreeNote(WELL_FORMED), undefined, "no Job: or Size: line");
});

test("otherSessionsOnRepo: a different session's row on the same repo is returned; this session's own row and other repos are not", () => {
  const entries = [
    { path: "/a/progress.md", sessionId: "other-session", repo: "/repo/x" },
    { path: "/b/progress.md", sessionId: "this-session", repo: "/repo/x" },
    { path: "/c/progress.md", sessionId: "other-session", repo: "/repo/y" },
    { path: "/d/progress.md", sessionId: null, repo: "/repo/x" }, // unresolved — never reported
  ];
  const result = otherSessionsOnRepo(entries, "/repo/x", "this-session");
  assert.equal(result.length, 1);
  assert.equal(result[0].path, "/a/progress.md");
});

test("otherSessionsOnRepo returns [] when repoPath is null (brief named no repo)", () => {
  assert.deepEqual(otherSessionsOnRepo([{ path: "/a", sessionId: "s", repo: "/repo/x" }], null, "this-session"), []);
});

test("activeSiblingWorktrees: dirty or recently-changed worktrees are flagged; this lane's own is excluded even if dirty", () => {
  const now = Date.now();
  const statuses = [
    { path: "/repo/own-worktree", dirty: true, changedAt: now },
    { path: "/repo/other-dirty", dirty: true, changedAt: null },
    { path: "/repo/other-recent", dirty: false, changedAt: now - 5 * 60 * 1000 },
    { path: "/repo/other-stale", dirty: false, changedAt: now - 45 * 60 * 1000 },
    { path: "/repo/other-clean-no-commits", dirty: false, changedAt: null },
  ];
  const result = activeSiblingWorktrees(statuses, "/repo/own-worktree", now);
  assert.deepEqual(
    result.map((r) => r.path).sort(),
    ["/repo/other-dirty", "/repo/other-recent"],
  );
});

test("activeSiblingWorktrees with no own worktree named excludes nothing by path", () => {
  const now = Date.now();
  const statuses = [{ path: "/repo/a", dirty: true, changedAt: null }];
  assert.equal(activeSiblingWorktrees(statuses, null, now).length, 1);
});

test("buildActiveWorkWarning returns null when both signals are empty", () => {
  assert.equal(buildActiveWorkWarning({ otherSessions: [], activeWorktrees: [], repoPath: "/repo/x" }), null);
});

test("buildActiveWorkWarning names the other session and its progress file", () => {
  const msg = buildActiveWorkWarning({
    otherSessions: [{ path: "/other/progress.md", sessionId: "sess-2" }],
    activeWorktrees: [],
    repoPath: "/repo/x",
  });
  assert.match(msg, /sess-2/);
  assert.match(msg, /\/other\/progress\.md/);
  assert.match(msg, /warning, not a block/);
});

test("buildActiveWorkWarning names a dirty worktree and a recently-changed one distinctly", () => {
  const msg = buildActiveWorkWarning({
    otherSessions: [],
    activeWorktrees: [
      { path: "/repo/dirty-one", dirty: true, changedAt: null },
      { path: "/repo/recent-one", dirty: false, changedAt: Date.now() },
    ],
    repoPath: "/repo/x",
  });
  assert.match(msg, /\/repo\/dirty-one has uncommitted changes/);
  assert.match(msg, /\/repo\/recent-one changed in the last 30 minutes/);
});

// --- activeWorkWarning end-to-end: real registry + real scratch git repos --

function tempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function makeScratchRepo() {
  const dir = tempDir("dispatch-gate-activework-repo-");
  execFileSync("git", ["init", "-q", dir]);
  execFileSync("git", ["-C", dir, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", dir, "config", "user.name", "test"]);
  writeFileSync(join(dir, "f.txt"), "1\n");
  execFileSync("git", ["-C", dir, "add", "."]);
  execFileSync("git", ["-C", dir, "commit", "-q", "-m", "init"]);
  return dir;
}

test("activeWorkWarning: another session's registry row on the same repo produces a warning", () => {
  const registryPath = join(tempDir("dispatch-gate-registry-"), "registry.json");
  const repoDir = makeScratchRepo();
  process.env.DISCIPLINE_PROGRESS_REGISTRY = registryPath;
  try {
    saveRegistry([{ path: "/other/progress.md", sessionId: "other-session", dispatchedAt: 1, repo: repoDir }], registryPath);
    const prompt = `## Context\nWorktree: ${repoDir}\n`;
    const warning = activeWorkWarning(prompt, "this-session");
    assert.match(warning, /other-session/);
    assert.match(warning, /\/other\/progress\.md/);
  } finally {
    delete process.env.DISCIPLINE_PROGRESS_REGISTRY;
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test("activeWorkWarning: a dirty sibling worktree in the target repo produces a warning", () => {
  const registryPath = join(tempDir("dispatch-gate-registry-"), "registry.json");
  const repoDir = makeScratchRepo();
  const siblingWorktree = join(tempDir("dispatch-gate-sibling-"), "sibling");
  execFileSync("git", ["-C", repoDir, "worktree", "add", siblingWorktree, "-b", "sibling-branch"]);
  writeFileSync(join(siblingWorktree, "f.txt"), "dirty\n"); // uncommitted change
  process.env.DISCIPLINE_PROGRESS_REGISTRY = registryPath;
  try {
    const prompt = `## Context\nWorktree: ${repoDir}\n`;
    const warning = activeWorkWarning(prompt, "this-session");
    assert.match(warning, new RegExp(siblingWorktree.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(warning, /uncommitted changes/);
  } finally {
    delete process.env.DISCIPLINE_PROGRESS_REGISTRY;
    execFileSync("git", ["-C", repoDir, "worktree", "remove", "--force", siblingWorktree]).toString();
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test("activeWorkWarning: no-warning case — clean repo, no other sessions, dispatch's own worktree excluded even though it's the one that exists", () => {
  const registryPath = join(tempDir("dispatch-gate-registry-"), "registry.json");
  const repoDir = makeScratchRepo(); // repoDir itself is the only worktree, clean, just committed
  process.env.DISCIPLINE_PROGRESS_REGISTRY = registryPath;
  try {
    const prompt = `## Context\nWorktree: ${repoDir}\n`;
    const warning = activeWorkWarning(prompt, "this-session");
    assert.equal(warning, null, "the only worktree is this dispatch's own (named explicitly) — nothing to warn about");
  } finally {
    delete process.env.DISCIPLINE_PROGRESS_REGISTRY;
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test("activeWorkWarning returns null for a brief with no Worktree: line, and for a worktree path with no checkout behind it", () => {
  assert.equal(activeWorkWarning("Fix the thing.", "this-session"), null);
  assert.equal(activeWorkWarning("Worktree: /does/not/exist", "this-session"), null);
});

test("the hook process's PreToolUse allow carries the active-work warning as additionalContext, never denies", () => {
  const registryPath = join(tempDir("dispatch-gate-registry-"), "registry.json");
  const repoDir = makeScratchRepo();
  saveRegistry([{ path: "/other/progress.md", sessionId: "other-session-live", dispatchedAt: 1, repo: repoDir }], registryPath);
  const prompt = `${COMPONENT_WITH_PROGRESS.prompt}\nWorktree: ${repoDir}`;
  const result = spawnSync(process.execPath, [gate], {
    input: JSON.stringify({ tool_name: "Agent", tool_input: { ...COMPONENT_WITH_PROGRESS, prompt }, session_id: "this-session-live" }),
    encoding: "utf8",
    env: { ...process.env, DISCIPLINE_PROGRESS_REGISTRY: registryPath },
  });
  try {
    assert.equal(result.status, 0, "a warning must never deny the dispatch");
    const out = JSON.parse(result.stdout);
    assert.equal(out.hookSpecificOutput.permissionDecision, "allow");
    assert.match(out.hookSpecificOutput.additionalContext, /other-session-live/);
  } finally {
    rmSync(repoDir, { recursive: true, force: true });
  }
});

test("loadWarning: silent at or below one task per core; above it names the figure and rule 15", () => {
  assert.equal(loadWarning(4, 4), null);
  assert.equal(loadWarning(0.5, 4), null);
  const w = loadWarning(42.3, 4);
  assert.match(w, /42\.3/);
  assert.match(w, /4 cores/);
  assert.match(w, /rule 15/);
  assert.match(w, /wait for the running heavy step/);
  assert.match(w, /not a block/);
});

test("the hook warns on load through additionalContext and still allows", () => {
  const result = spawnSync(process.execPath, [gate], {
    input: JSON.stringify({ tool_name: "Agent", tool_input: COMPONENT_WITH_PROGRESS, session_id: "load-session" }),
    encoding: "utf8",
    env: { ...process.env, DISCIPLINE_LOADAVG: "42.3,4", DISCIPLINE_PROGRESS_REGISTRY: join(tempDir("dispatch-gate-registry-"), "registry.json") },
  });
  assert.equal(result.status, 0);
  const out = JSON.parse(result.stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, "allow");
  assert.match(out.hookSpecificOutput.additionalContext, /Load warning.*42\.3.*rule 15/s);
});

// --- Local agents launched from Bash carry the dispatch label (1.102.0) -----
// Operator, 2026-10-01: "Ideally, the local agent bash uses the same naming
// conventions as other agents, e.g (local) sonnet etc." The background-task
// list shows a Bash call's `description`, so an agent launched through Bash is
// labelled in the same shape as an Agent dispatch — and only agent launches are
// gated: a dev server or a watcher is not an agent.

const LABELLED = "local — Engineer (sonnet): lesson rollout";

test("commands that launch an agent are recognised; plain commands are not", () => {
  for (const command of [
    "claude -p 'do the job' --permission-mode auto",
    "cd ~/x && claude --print < brief.md",
    "claude --cloud 'task'",
    "node hooks/scripts/workflow.mjs spec.json",
    "~/p/hooks/scripts/workflow.mjs spec.json",
    "bash estate/mac-queue/run.sh",
    "git add queue/mac/pending/job.md && git commit -m job",
  ]) {
    assert.equal(launchesAgent(command), true, command);
  }
  for (const command of [
    "npm run dev",
    "node --test hooks",
    "git commit -m 'document claude -p labels'",
    "cat hooks/scripts/workflow.mjs",
    "grep -n claude --cloud notes.md",
    "claude --version",
  ]) {
    assert.equal(launchesAgent(command), false, command);
  }
});

test("a Bash agent launch with a fixable label is rebuilt; an unfixable one warns; neither is refused", () => {
  const fixed = checkBashAgentLabel({ command: "claude -p 'x'", run_in_background: true, description: "local - Engineer (sonnet): x" });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.input.description, "local — Engineer (sonnet): x");
  assert.equal(fixed.input.command, "claude -p 'x'", "the whole input is kept");
  assert.equal(fixed.notes[0].kind, "fixed");
  for (const description of ["", "run the job", "Run claude", "cloud — Engineer: x"]) {
    const verdict = checkBashAgentLabel({ command: "claude -p 'x'", run_in_background: true, description });
    assert.equal(verdict.ok, true, JSON.stringify(description));
    assert.equal(verdict.input, undefined);
    assert.equal(verdict.notes[0].kind, "warning");
    assert.equal(verdict.notes[0].item, "bash-description");
    assert.match(verdict.notes[0].text, /job \(model\): task/);
  }
});

test("a labelled Bash agent launch passes, background or not", () => {
  for (const run_in_background of [true, false]) {
    assert.equal(checkBashAgentLabel({ command: "claude -p 'x'", run_in_background, description: LABELLED }).ok, true);
  }
  assert.equal(checkBashAgentLabel({ command: "node hooks/scripts/workflow.mjs s.json", description: "cloud — Reviewer (opus): sweep" }).ok, true);
});

test("plain Bash — a dev server, a watcher, anything not an agent — is never gated", () => {
  for (const input of [
    { command: "npm run dev", run_in_background: true },
    { command: "git ls-remote --exit-code origin b", run_in_background: true, description: "watch" },
    { command: "ls" },
  ]) {
    assert.equal(checkBashAgentLabel(input).ok, true, JSON.stringify(input));
  }
});

test("the hook process warns on an unlabelled Bash agent launch and passes the labelled one silently", () => {
  const warned = JSON.parse(run({ tool_name: "Bash", tool_input: { command: "claude -p 'x'", run_in_background: true } }).stdout);
  assert.equal(warned.hookSpecificOutput.permissionDecision, "allow");
  assert.match(warned.hookSpecificOutput.additionalContext, /bash-description/);
  const fixed = JSON.parse(run({ tool_name: "Bash", tool_input: { command: "claude -p 'x'", description: "cloud - Engineer (sonnet): x" } }).stdout);
  assert.equal(fixed.hookSpecificOutput.updatedInput.description, "cloud — Engineer (sonnet): x");
  const ok = run({ tool_name: "Bash", tool_input: { command: "claude -p 'x'", description: LABELLED } });
  assert.equal(ok.stdout.trim(), "");
  assert.equal(run({ tool_name: "Bash", tool_input: { command: "npm run dev", run_in_background: true } }).stdout.trim(), "");
});

test("hooks.json routes Bash through the dispatch gate as well as the commit gate", () => {
  const hooks = JSON.parse(readFileSync(join(repo, "hooks", "hooks.json"), "utf8")).hooks.PreToolUse;
  const matching = hooks.filter((h) => /\bBash\b/.test(h.matcher)).flatMap((h) => h.hooks.map((x) => x.command));
  assert.ok(matching.some((c) => c.includes("agent-dispatch-gate.mjs")), "Bash must reach agent-dispatch-gate.mjs");
  assert.ok(matching.some((c) => c.includes("commit-gate.mjs")), "commit-gate keeps its Bash matcher");
});

// --- Round 2 (reviewer R1): prose that merely mentions a launch is never gated ---

test("heredoc bodies, quoted spans and quoted git-add text never count as an agent launch", () => {
  const negatives = {
    "commit heredoc body line starts claude -p": "git commit -F - <<'EOF'\nfix the gate\nclaude -p 'x' is now labelled\nEOF",
    "README heredoc with a claude -p code line": "cat > README.md <<'EOF'\n## Usage\nclaude -p 'task'\nEOF",
    "notes heredoc line running workflow.mjs": "cat >> notes.md <<EOF\nnode hooks/scripts/workflow.mjs spec.json\nEOF",
    "commit -m with an embedded newline then claude --print": 'git commit -m "gate\nclaude --print is covered"',
    "gh pr create --body with an embedded newline then claude -p": 'gh pr create --title t --body "summary\nclaude -p x"',
    "commit message mentioning git add queue/mac/pending/": 'git commit -m "chore: git add queue/mac/pending/ job"',
    "grep for the git-add text": 'grep "git add queue/mac/pending/" CHANGED.txt',
    "python heredoc editing the gate test": "python3 - <<'E'\ns = \"claude -p 'x'\"\nopen(p,'w').write(s)\nnode workflow.mjs\nE",
    "single-quoted newline span": "echo 'a\nclaude --cloud b'",
  };
  for (const [name, command] of Object.entries(negatives)) {
    assert.equal(launchesAgent(command), false, name);
    assert.equal(checkBashAgentLabel({ command }).ok, true, name);
  }
});

test("true positives still deny after stripping: real newline segments, launch after a heredoc, quoted task text", () => {
  for (const command of [
    "cd x\nclaude -p 'do it'",
    "cat <<'EOF' > brief.md\nbody\nEOF\nclaude --print < brief.md",
    "claude -p \"quoted task\" --permission-mode auto",
    "echo job > queue/mac/pending/job.md",
    "git add queue/mac/pending/job.md",
    "cd repo && git add queue/mac/pending/job.md",
    "cat x | tee queue/mac/pending/job.md",
  ]) {
    assert.equal(launchesAgent(command), true, command);
  }
});

test("kill-by-name: pkill/killall as the command is blocked; the word as text is not (1.113.0)", () => {
  for (const c of ["pkill chrome-headless-shell", "killall node", "cd x && pkill -f vite", "sudo killall -9 node", "ls | xargs pkill", "/usr/bin/pkill foo"])
    assert.equal(checkBashKillByName({ command: c }).ok, false, c);
  for (const c of ["grep pkill doer-rules.md", 'echo "pkill x"', "git commit -m 'gate pkill and killall'", "kill 4242", "cat <<'EOF'\npkill x\nEOF"])
    assert.equal(killsByName(c), false, c);
  assert.match(checkBashKillByName({ command: "pkill x" }).reason, /kill <pid>/);
});

// --- Unfilled template placeholders (DISC-170) -----------------------------

test("a brief carrying an unfilled {HOUSE} slot is filled from HOUSE-RULES.md, never refused", () => {
  const input = { ...WELL_FORMED, prompt: WELL_FORMED.prompt + "\n\n{HOUSE}\n" };
  const v = checkAgentDispatch(input);
  assert.equal(v.ok, true);
  assert.equal(v.notes.find((n) => n.item === "placeholder").kind, "fixed");
  assert.ok(v.input.prompt.includes(houseRulesBlock().trim()), "the whole block from its one source");
  assert.equal(checkUnfilledPlaceholders(v.input.prompt), null);
});

test("a {HOUSE} quoted in code stays as written while the bare slot is filled", () => {
  const prompt = "Skills: quality.\nThe slot `{HOUSE}` is filled below.\n{HOUSE}\n";
  const out = fillPlaceholders(prompt, { house: "HOUSE BODY" }).prompt;
  assert.equal(out, "Skills: quality.\nThe slot `{HOUSE}` is filled below.\nHOUSE BODY\n");
});

test("an unreadable HOUSE-RULES.md leaves {HOUSE} in place with a warning; the dispatch still runs", () => {
  const v = checkAgentDispatch({ ...WELL_FORMED, prompt: WELL_FORMED.prompt + "\n{HOUSE}" }, { house: null });
  assert.equal(v.ok, true);
  assert.equal(v.input, undefined);
  assert.equal(v.notes.find((n) => n.item === "placeholder").kind, "warning");
});

test("code, mustache, path templates, regex quantifiers and other brace text are not unfilled slots", () => {
  const pass = [
    "quote:\n```\n{HOUSE}\n```\nend",
    "quote:\n~~~\n{HOUSE}\n~~~\nend",
    "quote:\n\n    {HOUSE}\n\nend",
    "quote:\n\n\t{HOUSE}\n\nend",
    "inline `{HOUSE}` and ${HOUSE} and {{HOUSE}}",
    "evidence/{DATE}/progress.md and {SLUG} and {CLAUDE_SKILL_DIR}",
    "regex a{N} and \\d{3} and {1} and {} and {house}",
  ];
  for (const p of pass) assert.equal(checkUnfilledPlaceholders(p), null, p);
  assert.deepEqual(checkAgentDispatch(WELL_FORMED), { ok: true });
});

test("an unfilled {HOUSE} is still caught beside fenced or indented quotes of it", () => {
  const v = checkUnfilledPlaceholders("```\n{HOUSE}\n```\n\n{HOUSE}\n");
  assert.equal(v.item, "placeholder");
  assert.match(v.reason, /\{HOUSE\}/);
});

// DISC-232: the cloud default bites. A `local —` Agent dispatch names which of routing rule 9's three
// local needs it has, on a `Local because: (a|b|c)` line; without one it is refused.
test("DISC-232: a local dispatch with no Local because line is refused, naming the three needs", () => {
  const v = checkAgentDispatch({ ...WELL_FORMED, description: "local — researcher (sonnet): read the docs", model: "sonnet" });
  assert.equal(v.ok, false);
  assert.equal(v.item, "local-justification");
  assert.match(v.reason, /Local because: \(a\)/);
  assert.match(v.reason, /HARD-RULES 9/);
});
test("DISC-232: each of the three needs passes; a cloud dispatch needs none", () => {
  for (const c of ["(a) presenting the deployed preview", "(b) machine-bound: the :4411 capture listener", "(c) this machine's own state"])
    assert.ok(checkAgentDispatch({ ...WELL_FORMED, description: "local — engineer (sonnet): x", model: "sonnet", prompt: `${WELL_FORMED.prompt}\nLocal because: ${c}` }).ok, c);
  assert.ok(checkAgentDispatch({ ...WELL_FORMED, description: "cloud — engineer (sonnet): x", model: "sonnet" }).ok);
  assert.equal(checkAgentDispatch({ ...WELL_FORMED, description: "local — engineer (sonnet): x", model: "sonnet", prompt: `${WELL_FORMED.prompt}\nLocal because: it is quicker` }).ok, false, "a reason outside the three is refused");
});

// --- #238 review ambers ------------------------------------------------------

test("amber 1: a label with no surface takes local from a Local because line, not the cloud default", () => {
  const v = checkAgentDispatch({ ...WELL_FORMED, description: "engineer (sonnet): x", prompt: `${WELL_FORMED.prompt}\nLocal because: (b) the machine-bound stack.` });
  assert.equal(v.ok, true);
  assert.equal(v.input.description, "local — engineer (sonnet): x");
  assert.equal(checkAgentDispatch({ ...WELL_FORMED, description: "engineer (sonnet): x" }).input.description, "cloud — engineer (sonnet): x", "no Local because line: cloud stays the default");
  assert.equal(checkAgentDispatch({ ...WELL_FORMED, description: "cloud — engineer (sonnet): x", prompt: `${WELL_FORMED.prompt}\nLocal because: (b) x.` }).input, undefined, "a written surface is never overridden");
});

test("amber 2: a surface word with no separator is read as the surface, not folded into the persona", () => {
  assert.equal(normaliseDescription("cloud engineer: x", { model: "sonnet" }).description, "cloud — engineer (sonnet): x");
  assert.equal(normaliseDescription("local reviewer (opus): y", { model: "opus" }).description, "local — reviewer (opus): y");
  assert.equal(normaliseDescription("cloudy engineer: x", { model: "sonnet" }).description, "cloud — cloudy engineer (sonnet): x", "only the whole word");
});

test("amber 3: a {HOUSE} written mid-line is placed as its own block, never mid-sentence", () => {
  assert.equal(fillPlaceholders("Do the thing. {HOUSE} Then go.", { house: "## H\n- a" }).prompt, "Do the thing.\n\n## H\n- a\n\nThen go.");
  assert.equal(fillPlaceholders("Intro\n{HOUSE}\nEnd", { house: "## H\n- a" }).prompt, "Intro\n## H\n- a\nEnd", "an own-line slot is unchanged");
  assert.equal(fillPlaceholders("See {HOUSE}", { house: "## H" }).prompt, "See\n\n## H");
});

test("amber 3: inline code earlier on the line still counts as text before the slot", () => {
  assert.equal(fillPlaceholders("Use `x` {HOUSE}", { house: "## H" }).prompt, "Use `x`\n\n## H");
});

test("a Size: open brief that asks for a read-back stop is warned, like a line brief", async () => {
  const { checkLineNoReadBack } = await import("../bin/agent-dispatch-gate.mjs");
  assert.equal(checkLineNoReadBack("Job: design\nSize: open\nBuild it and send the link."), null);
  assert.equal(checkLineNoReadBack("Job: design\nSize: open\nFirst return `## Read-back`.")?.item, "line-readback");
});
