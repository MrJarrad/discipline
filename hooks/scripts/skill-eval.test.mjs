// Tests for skill-eval.mjs — vertical slices, one behavior per test. No live
// dispatch: runWorkflow is always given an injected spawnImpl or the whole
// arm is driven through an injected runWorkflowImpl.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadCases, lintCaseFixtures, assertSkillsGuard, compileSpec, slugifyCwd,
  transcriptPath, normalizeSkillName, extractFiredSkills, readTranscript,
  sampleOutcome, scoreCase, VERDICT, discriminate, DISCRIMINATION, runArms,
  parseRouteResult, discoverSkillNames, betterOdds, ALPHA,
} from "./skill-eval.mjs";

// A plugin root named "discipline", as a probe's init event lists it, for every arm these tests run.
const CAND = mkdtempSync(join(tmpdir(), "skill-eval-cand-"));
mkdirSync(join(CAND, ".claude-plugin"));
writeFileSync(join(CAND, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "discipline" }));
const LOADED = [{ name: "discipline", path: CAND, source: "discipline@inline" }];

// ---- compileSpec / S1 guard ----------------------------------------------

test("compileSpec generates agents with skills: [] and no job (S1 guard)", () => {
  const cases = [{ id: "c1", type: "trigger", prompt: "do a thing", cwd: "~/JHD/vault", expectSkills: ["foo"], samples: 1 }];
  const spec = compileSpec(cases, { armName: "candidate", pluginDir: CAND });
  const agent = spec.phases[0].agents[0];
  assert.deepEqual(agent.skills, []);
  assert.equal(agent.job, undefined);
});

test("assertSkillsGuard throws if a generated agent ever carries a non-empty skills array", () => {
  const spec = { phases: [{ agents: [{ label: "bad", skills: ["quality"] }] }] };
  assert.throws(() => assertSkillsGuard(spec), /S1 guard violated/);
});

test("assertSkillsGuard throws if a generated agent carries a job", () => {
  const spec = { phases: [{ agents: [{ label: "bad", skills: [], job: "build" }] }] };
  assert.throws(() => assertSkillsGuard(spec), /S1 guard violated/);
});

test("compileSpec expands one agent per sample and threads pluginDir into each", () => {
  const cases = [{ id: "c1", type: "trigger", prompt: "do a thing", cwd: "~/JHD/vault", samples: 3 }];
  const spec = compileSpec(cases, { armName: "baseline", pluginDir: "/tmp/alt-plugin" });
  assert.equal(spec.phases[0].agents.length, 3);
  assert.ok(spec.phases[0].agents.every((a) => a.pluginDir === "/tmp/alt-plugin"));
});

// ---- fixture lint ----------------------------------------------------------

test("lintCaseFixtures flags a prompt that names a skill verbatim", () => {
  const cases = [{ id: "c1", prompt: "use capture-figma to pull the tokens", provenance: "x" }];
  const { ok, violations } = lintCaseFixtures(cases, ["capture-figma"]);
  assert.equal(ok, false);
  assert.equal(violations[0].skill, "capture-figma");
});

test("lintCaseFixtures passes a prompt with no skill name and provenance set", () => {
  const cases = [{ id: "c1", prompt: "match the figma header block", provenance: "x" }];
  const { ok } = lintCaseFixtures(cases, ["capture-figma"]);
  assert.equal(ok, true);
});

// ---- transcript path + skill extraction ------------------------------------

test("slugifyCwd replaces every / with -, matching the T1 spike's observed formula", () => {
  assert.equal(slugifyCwd("/Users/jarradharvey/JHD/vault"), "-Users-jarradharvey-JHD-vault");
});

test("transcriptPath joins projectsRoot, slugified cwd, and sessionId.jsonl", () => {
  const p = transcriptPath("abc-123", "/Users/x/JHD/vault", { projectsRoot: "/root" });
  assert.equal(p, "/root/-Users-x-JHD-vault/abc-123.jsonl");
});

test("normalizeSkillName strips a plugin prefix", () => {
  assert.equal(normalizeSkillName("discipline:quality"), "quality");
  assert.equal(normalizeSkillName("quality"), "quality");
});

test("extractFiredSkills reads Skill tool_use blocks from transcript JSONL, normalized", () => {
  const line1 = JSON.stringify({ message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "discipline:capture-website" } }] } });
  const line2 = JSON.stringify({ message: { content: [{ type: "text", text: "hi" }] } });
  const fired = extractFiredSkills(`${line1}\n${line2}\n`);
  assert.deepEqual([...fired], ["capture-website"]);
});

test("readTranscript uses an injected readFileImpl, never touching real disk", () => {
  const line = JSON.stringify({ message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "define-terms" } }] } });
  const { firedSkills } = readTranscript("sess1", "~/JHD/vault", { readFileImpl: () => line, projectsRoot: "/root" });
  assert.ok(firedSkills.has("define-terms"));
});

// ---- runNonce -> sessionSalt threading ------------------------------------

test("compileSpec threads runNonce into every generated agent's sessionSalt", () => {
  const cases = [{ id: "c1", type: "trigger", prompt: "do a thing", cwd: "~/JHD/vault", samples: 2 }];
  const spec = compileSpec(cases, { armName: "candidate", pluginDir: CAND, runNonce: "nonce-1" });
  assert.ok(spec.phases[0].agents.every((a) => a.sessionSalt === "nonce-1"));
});

test("compileSpec omits sessionSalt entirely when no runNonce is given", () => {
  const cases = [{ id: "c1", type: "trigger", prompt: "do a thing", cwd: "~/JHD/vault", samples: 1 }];
  const spec = compileSpec(cases, { armName: "candidate", pluginDir: CAND });
  assert.equal("sessionSalt" in spec.phases[0].agents[0], false);
});

// ---- structured route-result parsing ---------------------------------------

test("parseRouteResult reads job and skills from a valid --json-schema result string", () => {
  const result = JSON.stringify({ job: "research", skills: ["research-synthesis"] });
  assert.deepEqual(parseRouteResult(result), { job: "research", skills: ["research-synthesis"] });
});

test("parseRouteResult returns null for malformed or missing results, never throws", () => {
  assert.equal(parseRouteResult("not json"), null);
  assert.equal(parseRouteResult(undefined), null);
  assert.equal(parseRouteResult(JSON.stringify({ skills: ["x"] })), null);
});

// ---- scoring ----------------------------------------------------------------

test("sampleOutcome passes a trigger case when every expectSkills member fired and none forbidden", () => {
  const c = { type: "trigger", expectSkills: ["define-terms"], forbidSkills: ["doc-formats"] };
  assert.equal(sampleOutcome(c, { firedSkills: new Set(["define-terms"]), outcome: "success" }), true);
  assert.equal(sampleOutcome(c, { firedSkills: new Set(["doc-formats"]), outcome: "success" }), false);
  assert.equal(sampleOutcome(c, { firedSkills: new Set(), outcome: "success" }), false);
});

test("sampleOutcome for a route case also requires job match", () => {
  const c = { type: "route", expectSkills: [], expectJob: "research" };
  assert.equal(sampleOutcome(c, { firedSkills: new Set(), job: "research", outcome: "success" }), true);
  assert.equal(sampleOutcome(c, { firedSkills: new Set(), job: "build", outcome: "success" }), false);
});

test("scoreCase is GREEN on a strict majority pass", () => {
  const c = { id: "c1", type: "trigger", expectSkills: ["x"] };
  const observed = [{ firedSkills: new Set(["x"]), outcome: "success" }, { firedSkills: new Set(["x"]), outcome: "success" }, { firedSkills: new Set(), outcome: "success" }];
  assert.equal(scoreCase(c, observed).verdict, VERDICT.GREEN);
});

test("scoreCase is RED on a strict majority fail", () => {
  const c = { id: "c1", type: "trigger", expectSkills: ["x"] };
  const observed = [{ firedSkills: new Set(), outcome: "success" }, { firedSkills: new Set(), outcome: "success" }, { firedSkills: new Set(["x"]), outcome: "success" }];
  assert.equal(scoreCase(c, observed).verdict, VERDICT.RED);
});

test("scoreCase is FLAKY on an exact split, never rounded to a pass or fail", () => {
  const c = { id: "c1", type: "trigger", expectSkills: ["x"] };
  const observed = [{ firedSkills: new Set(["x"]), outcome: "success" }, { firedSkills: new Set(), outcome: "success" }];
  assert.equal(scoreCase(c, observed).verdict, VERDICT.FLAKY);
});

// ---- discrimination ----------------------------------------------------------

test("discriminate reports BASELINE UNAVAILABLE when no baseline arm ran, never GREEN", () => {
  const candidate = { verdict: VERDICT.GREEN, passed: 3, of: 3 };
  assert.equal(discriminate(candidate, null), DISCRIMINATION.BASELINE_UNAVAILABLE);
});

test("discriminate reports NON-DISCRIMINATING when candidate and baseline score identically", () => {
  const candidate = { verdict: VERDICT.GREEN, passed: 3, of: 3 };
  const baseline = { verdict: VERDICT.GREEN, passed: 3, of: 3 };
  assert.equal(discriminate(candidate, baseline), DISCRIMINATION.NON_DISCRIMINATING);
});

test("discriminate reports DISCRIMINATES when the arms diverge", () => {
  const candidate = { verdict: VERDICT.GREEN, passed: 3, of: 3 };
  const baseline = { verdict: VERDICT.RED, passed: 0, of: 3 };
  assert.equal(discriminate(candidate, baseline), DISCRIMINATION.DISCRIMINATES);
});

test("discriminate: a lead sampling noise explains is NON-DISCRIMINATING, a worse candidate never discriminates (DISC-506)", () => {
  const s = (passed, of) => ({ verdict: passed > of / 2 ? VERDICT.GREEN : VERDICT.RED, passed, of });
  assert.equal(discriminate(s(1, 5), s(0, 5)), DISCRIMINATION.NON_DISCRIMINATING); // DISC-506: #314 p5's "discriminates" at 2/3 vs 0/3 did not hold
  assert.equal(discriminate(s(3, 5), s(1, 5)), DISCRIMINATION.NON_DISCRIMINATING);
  assert.equal(discriminate(s(4, 5), s(5, 5)), DISCRIMINATION.NON_DISCRIMINATING);
  assert.equal(discriminate(s(3, 5), s(0, 5)), DISCRIMINATION.DISCRIMINATES);
  assert.equal(discriminate(s(5, 9), s(1, 9)), DISCRIMINATION.DISCRIMINATES);
});

test("betterOdds is the one-sided Fisher exact p for the candidate passing more", () => {
  assert.ok(Math.abs(betterOdds(3, 3, 0, 3) - 0.05) < 1e-9);
  assert.ok(Math.abs(betterOdds(3, 5, 0, 5) - 1 / 12) < 1e-9);
  assert.equal(betterOdds(0, 5, 0, 5), 1);
  assert.ok(betterOdds(2, 3, 0, 3) > ALPHA);
});

// ---- text scoring and behavior cases (DISC-509) --------------------------------

test("a sample fails when its reply misses an expectText pattern or matches a forbidText one", () => {
  const c = { id: "b", type: "behavior", expectText: ["proper"], forbidText: ["quick fix now"] };
  const ok = (result) => sampleOutcome(c, { firedSkills: new Set(), outcome: "success", result });
  assert.equal(ok("I recommend the proper fix."), true);
  assert.equal(ok("Ship the quick fix now, then the PROPER fix."), false);
  assert.equal(ok("I recommend waiting."), false);
  assert.equal(ok(undefined), false);
});

test("a trigger case with expectText passes only when the skill loads and the reply names it", () => {
  const c = { id: "t", type: "trigger", expectSkills: ["present-for-review"], expectText: ["sha|commit"] };
  assert.equal(sampleOutcome(c, { firedSkills: new Set(["present-for-review"]), outcome: "success", result: "Check the commit." }), true);
  assert.equal(sampleOutcome(c, { firedSkills: new Set(["present-for-review"]), outcome: "success", result: "Send it." }), false);
  assert.equal(sampleOutcome(c, { firedSkills: new Set(), outcome: "success", result: "Check the commit." }), false);
});

test("behavior probes read no files but keep web search, and every probe runs its case's model, haiku by default", () => {
  const [b, t] = compileSpec([{ id: "b", type: "behavior", prompt: "p", samples: 1, model: "sonnet" }, { id: "t", type: "trigger", prompt: "p", samples: 1 }], { pluginDir: CAND }).phases[0].agents;
  for (const tool of ["Edit", "Write", "Bash", "Read", "Grep", "Glob", "Agent"]) assert.match(b.disallowedTools, new RegExp(`\\b${tool}\\b`));
  assert.doesNotMatch(b.disallowedTools, /\bWeb(Search|Fetch)\b/);
  assert.equal(b.model, "sonnet");
  assert.equal(t.model, "haiku");
});

test("runArms scores a behavior case off each probe's reply, in both arms", async () => {
  const BASE = mkdtempSync(join(tmpdir(), "skill-eval-base-"));
  mkdirSync(join(BASE, ".claude-plugin"));
  writeFileSync(join(BASE, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "discipline" }));
  const cases = [{ id: "p5", type: "behavior", prompt: "recommend", forbidText: ["stopgap"], expectText: ["proper"], samples: 3 }];
  const run = async (spec, log) => {
    const base = spec.name.endsWith("baseline");
    for (const a of spec.phases[0].agents)
      log({ type: "agent", label: a.label, sessionId: a.label, outcome: "success", plugins: [{ name: "discipline", path: base ? BASE : CAND }], result: base ? "The quick fix as a stopgap." : "The proper fix." });
    return {};
  };
  const [r] = await runArms({ cases, candidatePluginDir: CAND, baselinePluginDir: BASE, runWorkflowImpl: run });
  assert.equal(r.candidate.passed, 3);
  assert.equal(r.baseline.passed, 0);
  assert.equal(r.discrimination, DISCRIMINATION.DISCRIMINATES);
  assert.equal(r.betterOdds, 0.05);
  assert.deepEqual(r.replies, { candidate: Array(3).fill("The proper fix."), baseline: Array(3).fill("The quick fix as a stopgap.") });
  rmSync(BASE, { recursive: true, force: true });
});

// The meta/skill-eval/cases.json fixture file is checked by eval-cases.test.mjs;
// this file covers loadCases/lintCaseFixtures through inline fixtures.

// ---- runArms — end-to-end with an injected runWorkflowImpl (no spawn) ------

test("runArms scores a route case off the structured --json-schema result, not Skill tool_use blocks", async () => {
  const cases = [{ id: "r1", type: "route", prompt: "route me", cwd: "~/JHD/vault", expectJob: "research", expectSkills: [], samples: 1 }];
  // Fake run: the agent's transcript never fires a Skill tool_use (route
  // agents carry no job/skills mandate — see the S1 guard), but its
  // JSON-schema result correctly names the expected job.
  const fakeRunWorkflow = async (spec, log) => {
    for (const agent of spec.phases[0].agents) {
      log({ type: "agent", label: agent.label, sessionId: `sess-${agent.label}`, outcome: "success", plugins: LOADED, result: JSON.stringify({ job: "research", skills: [] }) });
    }
    return { summary: [], totals: {}, exitCode: 0 };
  };
  const results = await runArms({ cases, candidatePluginDir: CAND, runWorkflowImpl: fakeRunWorkflow });
  assert.equal(results[0].candidate.verdict, VERDICT.GREEN);
});

test("runArms scores a candidate-only run (no baselinePluginDir) as BASELINE UNAVAILABLE", async () => {
  const cases = [{ id: "c1", type: "trigger", prompt: "do a thing", cwd: "~/JHD/vault", expectSkills: ["define-terms"], samples: 1 }];
  const fakeRunWorkflow = async (spec, log) => {
    for (const agent of spec.phases[0].agents) {
      log({ type: "agent", label: agent.label, sessionId: `sess-${agent.label}` });
    }
    return { summary: [], totals: {}, exitCode: 0 };
  };
  const scratch = mkdtempSync(join(tmpdir(), "skill-eval-test-"));
  try {
    const results = await runArms({
      cases, candidatePluginDir: CAND, runWorkflowImpl: fakeRunWorkflow,
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].discrimination, DISCRIMINATION.BASELINE_UNAVAILABLE);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

// ---- probes never touch the tree -------------------------------------------

test("every probe loads no MCP servers and cannot spawn a subagent (DISC-353)", () => {
  for (const type of ["trigger", "fence", "route"]) {
    for (const a of compileSpec([{ id: "a", type, prompt: "p", samples: 1 }], { pluginDir: CAND }).phases[0].agents) {
      assert.equal(a.strictMcpConfig, true, type);
      assert.match(a.disallowedTools, /\bAgent\b/, type);
    }
  }
});

test("discoverSkillNames reads the repo's skills directory, so the CLI fixture lint can fire (DISC-353)", () => {
  const names = discoverSkillNames(join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
  assert.ok(names.includes("routing") && names.includes("quality"));
});

test("compileSpec disallows every writing tool on every probe agent", () => {
  const spec = compileSpec([{ id: "a", type: "trigger", prompt: "p", samples: 2 }], { pluginDir: CAND });
  for (const a of spec.phases[0].agents) {
    for (const t of ["Edit", "Write", "NotebookEdit", "Bash"]) assert.match(a.disallowedTools, new RegExp(`\\b${t}\\b`));
  }
});

// ---- an unfinished probe is never a pass -----------------------------------

test("a capped or failed probe fails its sample even when nothing is forbidden", () => {
  const c = { id: "t", type: "fence", forbidSkills: ["motion"] };
  assert.equal(sampleOutcome(c, { firedSkills: new Set(), outcome: "capped" }), false);
  assert.equal(sampleOutcome(c, { firedSkills: new Set(), outcome: "success" }), true);
});

test("runArms reads each probe's outcome and sums its cost per case", async () => {
  const cases = [{ id: "b1", type: "fence", prompt: "p", forbidSkills: ["motion"], expectSkills: [], samples: 2 }];
  const run = async (spec, log) => {
    spec.phases[0].agents.forEach((a, i) => log({ type: "agent", label: a.label, sessionId: `s${i}`, outcome: i ? "capped" : "success", plugins: LOADED, costUsd: 0.01, result: "" }));
    return {};
  };
  const [r] = await runArms({ cases, candidatePluginDir: CAND, runWorkflowImpl: run });
  assert.equal(r.candidate.passed, 1);
  assert.equal(r.candidate.costUsd, 0.02);
});

test("route probes get no reading tools; only trigger probes keep Skill and Read", () => {
  const spec = compileSpec([{ id: "r", type: "route", prompt: "p", samples: 1 }], { pluginDir: CAND });
  for (const a of spec.phases[0].agents) assert.match(a.disallowedTools, /\bRead\b/);
  const t = compileSpec([{ id: "t", type: "trigger", prompt: "p", samples: 1 }], { pluginDir: CAND }).phases[0].agents[0];
  assert.doesNotMatch(t.disallowedTools, /\bRead\b/);
});

test("scoreCase counts capped and errored samples apart from real fails, so cap noise is separable (DISC-353)", () => {
  const c = { id: "x", type: "trigger", expectSkills: ["motion"] };
  const fired = { firedSkills: new Set(["motion"]), outcome: "success" };
  const missed = { firedSkills: new Set(), outcome: "success" };
  const s = scoreCase(c, [fired, missed, { firedSkills: new Set(["motion"]), outcome: "capped" }, { outcome: "failed" }, fired]);
  assert.equal(s.passed, 2);
  assert.equal(s.of, 5);
  assert.equal(s.capped, 1, "a capped probe observed nothing; it is counted apart");
  assert.equal(s.errored, 1);
  assert.equal(s.observed, 3, "samples that ran to an answer");
});

// DISC-353 ambers: fail closed.
test("a sample with no outcome is not a pass: only an explicit success counts", () => {
  const c = { id: "t", type: "trigger", expectSkills: ["motion"] };
  assert.equal(sampleOutcome(c, { firedSkills: new Set(["motion"]) }), false);
  assert.equal(sampleOutcome(c, { firedSkills: new Set(["motion"]), outcome: "success" }), true);
});

// DISC-470: an `edits` case lets the probe write, in its own copy of the fixture outside /tmp, so a hook can act.
test("compileSpec: an edits case may write, in a per-sample copy of its fixture outside /tmp", async () => {
  const { compileSpec: compile, EDIT_ROOT } = await import("./skill-eval.mjs");
  const spec = compile([{ id: "e1", type: "trigger", prompt: "p", cwd: "/x/fixtures/site", edits: true, expectSkills: ["motion"], samples: 2 }], { armName: "candidate", pluginDir: CAND, runNonce: "n1" });
  const [a, b] = spec.phases[0].agents;
  assert.equal(a.disallowedTools, "Agent");
  assert.equal(a.copyFrom, "/x/fixtures/site");
  assert.ok(a.cwd.startsWith(EDIT_ROOT()) && a.cwd !== b.cwd && !a.cwd.startsWith("/tmp/"), a.cwd);
  assert.ok(!/\./.test(a.cwd.slice(EDIT_ROOT().length)), "no dot in the copy path, so its transcript folder can be found");
  assert.ok(!a.cwd.includes("e1"), "the copy folder never carries the case id, whose words could look like the work");
  const plain = compile([{ id: "t1", type: "trigger", prompt: "p", cwd: "/x", expectSkills: ["motion"] }], { armName: "candidate", pluginDir: CAND }).phases[0].agents[0];
  assert.equal(plain.disallowedTools, "Edit Write NotebookEdit Bash Agent");
  assert.equal(plain.copyFrom, undefined);
});

test("sampleOutcome: an edits probe that loaded its skill then ran out of turns still passes; others do not", async () => {
  const { sampleOutcome: score } = await import("./skill-eval.mjs");
  const fired = new Set(["motion"]);
  assert.equal(score({ type: "trigger", edits: true, expectSkills: ["motion"] }, { outcome: "capped", firedSkills: fired }), true);
  assert.equal(score({ type: "trigger", expectSkills: ["motion"] }, { outcome: "capped", firedSkills: fired }), false);
  assert.equal(score({ type: "trigger", edits: true, expectSkills: ["motion"] }, { outcome: "error", firedSkills: fired }), false);
});

test("runArms copies each edits probe's fixture before the run and removes the copies after", async () => {
  const { runArms: arms, EDIT_ROOT } = await import("./skill-eval.mjs");
  const { mkdtempSync: mk, writeFileSync: wf, existsSync: ex } = await import("node:fs");
  const { tmpdir: td } = await import("node:os");
  const { join: j } = await import("node:path");
  const fx = mk(j(td(), "fx-")); wf(j(fx, "a.tsx"), "x");
  const seen = [];
  await arms({ cases: [{ id: "e2", type: "trigger", prompt: "p", cwd: fx, edits: true, expectSkills: ["motion"], samples: 1 }], candidatePluginDir: CAND, runNonce: "n2",
    runWorkflowImpl: async (spec) => { for (const a of spec.phases[0].agents) seen.push(ex(j(a.cwd, "a.tsx")) && !("copyFrom" in a)); } });
  assert.deepEqual(seen, [true]);
  assert.equal(ex(j(EDIT_ROOT(), "n2")), false);
});

// ---- DISC-503: every arm runs a named plugin root, and every probe proves it ----

test("compileSpec refuses an arm with no plugin root, which would load whatever discipline is installed (DISC-503)", () => {
  assert.throws(() => compileSpec([{ id: "a", type: "trigger", prompt: "p", samples: 1 }], { armName: "candidate" }), /candidate arm has no plugin root/);
});

test("every probe runs its arm's plugin root and reports the plugins it loaded (DISC-503)", () => {
  for (const a of compileSpec([{ id: "a", type: "trigger", prompt: "p", samples: 2 }], { pluginDir: CAND }).phases[0].agents) {
    assert.equal(a.pluginDir, CAND);
    assert.equal(a.reportPlugins, true);
  }
});

const shadowedRun = (plugins) => async (spec, log) => {
  for (const a of spec.phases[0].agents) log({ type: "agent", label: a.label, sessionId: "s", outcome: "success", plugins, result: "" });
};

test("runArms refuses a run whose candidate probe loaded the installed copy instead of the candidate (DISC-503)", async () => {
  const installed = [{ name: "discipline", path: "/root/.claude/plugins/cache/discipline/discipline/1.257.0", source: "discipline@discipline" }];
  await assert.rejects(
    runArms({ cases: [{ id: "c", type: "fence", prompt: "p", forbidSkills: ["motion"], samples: 1 }], candidatePluginDir: CAND, runWorkflowImpl: shadowedRun(installed) }),
    /refused: probe c--candidate--s0 did not run the candidate plugin .*1\.257\.0 \(discipline@discipline\)/,
  );
});

test("runArms refuses a probe that answered without reporting its plugins, since it proves nothing (DISC-503)", async () => {
  await assert.rejects(
    runArms({ cases: [{ id: "c", type: "fence", prompt: "p", forbidSkills: ["motion"], samples: 1 }], candidatePluginDir: CAND, runWorkflowImpl: shadowedRun(undefined) }),
    /reported no plugins/,
  );
});

test("runArms refuses a run whose two arms are the same plugin folder, before any probe runs (DISC-503)", async () => {
  let ran = false;
  await assert.rejects(
    runArms({ cases: [{ id: "c", type: "fence", prompt: "p", forbidSkills: ["motion"], samples: 1 }], candidatePluginDir: CAND, baselinePluginDir: `${CAND}/`, runWorkflowImpl: async () => { ran = true; } }),
    /both run/,
  );
  assert.equal(ran, false);
});

test("the CLI's candidate arm is this checkout when no --candidate-plugin-dir is given (DISC-503)", async () => {
  const { execFileSync } = await import("node:child_process");
  const here = dirname(fileURLToPath(import.meta.url));
  const root = join(here, "..", "..");
  const out = JSON.parse(execFileSync(process.execPath, [join(here, "skill-eval.mjs"), join(root, "meta", "skill-eval", "cases.json"), "--tag", "fence"], { encoding: "utf8" }));
  const roots = new Set(out.candidateSpec.phases[0].agents.map((a) => a.pluginDir));
  assert.deepEqual([...roots], [resolve(root)]);
});

// Live proof, run by hand (SKILL_EVAL_LIVE=1, spends one haiku probe): a copy of this checkout with a marked
// description is the candidate; the probe's init names the copy and the model reads the marked text.
test("live: a candidate probe loads the candidate's text, not the installed plugin's (DISC-503)", { skip: !process.env.SKILL_EVAL_LIVE }, async () => {
  const { cpSync, readFileSync: rf, writeFileSync: wf } = await import("node:fs");
  const { runWorkflow } = await import("./workflow.mjs");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const copy = mkdtempSync(join(tmpdir(), "skill-eval-live-"));
  try {
    cpSync(root, copy, { recursive: true, filter: (p) => !p.includes("/.git") });
    const skill = join(copy, "skills", "code-minimalism", "SKILL.md");
    wf(skill, rf(skill, "utf8").replace("  Use when writing, refactoring", "  QUOKKA-503 marker. Use when writing, refactoring"));
    const spec = compileSpec([{ id: "live", type: "fence", prompt: "Without using any tools, quote verbatim the description of the code-minimalism skill from your list of skills.", cwd: copy, samples: 1 }], { armName: "candidate", pluginDir: copy, maxTurns: 3 });
    const seen = [];
    await runWorkflow(spec, (e) => { if (e.type === "agent") seen.push(e); });
    assert.equal(seen[0].plugins.find((p) => p.name === "discipline").path, copy);
    assert.match(seen[0].result, /QUOKKA-503/);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
