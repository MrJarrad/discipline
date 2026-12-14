#!/usr/bin/env node
/* skill-eval — the meta/skill-eval harness (shape:
   ~/JHD/vault/documents/eval-harness-shape-2026-08-01.md). Scores whether a
   prompt triggers the right skill(s)/job, on real evidence (a run's
   transcript), never self-report. Reuses workflow.mjs as the dispatch
   engine — this file adds four pure functions (compile / score / lint /
   discriminate) plus a thin transcript reader and a CLI. No dispatch logic
   is reimplemented here.

   S1 guard (mandatory-skill contamination, shape §9): every agent this
   module generates MUST carry `skills: []` — never a job's mandated
   skill list — or the harness measures obedience to a mandate instead of
   spontaneous triggering. assertSkillsGuard() enforces this and is called
   unconditionally inside compileSpec(); it is not optional and not
   bypassable by a case file.

   Usage (CLI):
     node skill-eval.mjs <cases.json> [--tag route|trigger|fence|behavior]
       [--baseline-plugin-dir <path>] [--candidate-plugin-dir <path>] [--live]
   The candidate arm runs this checkout's plugin unless --candidate-plugin-dir
   names another; every probe must prove it loaded its arm's root (DISC-503).
   Without --live, prints the compiled spec and exits (dry run — no spawn).
   With --live, dispatches via runWorkflow (real `claude -p` calls) and
   prints the scorecard.                                                    */
import { cpSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { runWorkflow } from "./workflow.mjs";

// ---- case loading + fixture lint ----------------------------------------

export function loadCases(path) {
  const raw = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(raw.cases)) throw new Error(`${path}: expected a top-level "cases" array`);
  // A relative cwd (a fixture folder) is read from the cases file's own folder, so the probe works on real files.
  return raw.cases.map((c) => (c.cwd && !c.cwd.startsWith("~") && !isAbsolute(c.cwd) ? { ...c, cwd: resolve(dirname(path), c.cwd) } : c));
}

// Fixture rule (shape §5.1, non-negotiable): a case prompt may never name a
// skill — that tests obedience to an instruction, not spontaneous
// triggering. skillNames is the full roster (e.g. every skills/<dir> name)
// to check the prompt against, case-insensitively, as a whole-word/skill-id
// substring.
export function lintCaseFixtures(cases, skillNames) {
  const violations = [];
  for (const c of cases) {
    const promptLower = (c.prompt || "").toLowerCase();
    for (const name of skillNames) {
      if (promptLower.includes(name.toLowerCase())) {
        violations.push({ id: c.id, skill: name, message: `case "${c.id}" prompt names skill "${name}" — tests obedience, not triggering` });
      }
    }
    if (!c.provenance) violations.push({ id: c.id, skill: null, message: `case "${c.id}" has no provenance field` });
  }
  return { ok: violations.length === 0, violations };
}

// ---- S1 guard -------------------------------------------------------------

// Throws if any agent in the spec carries a non-empty `skills` array or a
// `job` field with a `trigger`/`fence`-type case — the one assertion
// the shape's S1 stress requires as a hard, unbypassable guard, not a lint
// warning. Every eval-generated agent must have skills:[] regardless of
// case type; route cases additionally must have no job set.
export function assertSkillsGuard(spec) {
  for (const phase of spec.phases) {
    for (const agent of phase.agents) {
      if (Array.isArray(agent.skills) ? agent.skills.length !== 0 : agent.skills != null) {
        throw new Error(`S1 guard violated: agent "${agent.label}" has a non-empty skills list (${JSON.stringify(agent.skills)}) — eval-generated agents must always carry skills: [] so mandatory-skill injection can't contaminate results`);
      }
      if (agent.job != null) {
        throw new Error(`S1 guard violated: agent "${agent.label}" has job "${agent.job}" set — eval-generated agents must never carry a job, or buildSkillPreamble/charter frontmatter re-introduces mandated skills`);
      }
    }
  }
}

// ---- compile ---------------------------------------------------------------

const ROUTE_JSON_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    job: { type: "string", description: "which job (build, design, research, review, release, plan) this work should route to" },
    skills: { type: "array", items: { type: "string" }, description: "skill names the brief should mandate" },
  },
  required: ["job", "skills"],
});

function expandHome(p) {
  if (!p) return p;
  return p.startsWith("~") ? join(homedir(), p.slice(1)) : p;
}

// compileSpec(cases, { armName, pluginDir }) -> a workflow.mjs spec. Pure
// (no I/O beyond none — path expansion only). Every generated agent: no
// job, skills: [], haiku/low (per the shape's cost scoping), a small
// maxTurns with the required maxTurnsOverride (workflow-lint's turn floors
// are sized for real work, not a 2-4 turn eval probe). `route` cases carry
// a jsonSchema so the routing decision is a typed field, not prose to regex.
export function compileSpec(cases, { armName = "candidate", pluginDir, maxTurns = 10, runNonce } = {}) {
  // DISC-503: an arm with no plugin root loads whatever discipline is installed, so both arms can score the release.
  if (!pluginDir) throw new Error(`skill-eval: the ${armName} arm has no plugin root; every arm runs against a named plugin folder`);
  const agents = cases.flatMap((c, ci) => {
    const samples = c.samples ?? 3;
    const agentMaxTurns = c.maxTurns ?? maxTurns;
    return Array.from({ length: samples }, (_, i) => {
      const agent = {
        label: `${c.id}--${armName}--s${i}`,
        prompt: c.prompt,
        // A case runs the model that does its work in real threads (model-routing Thread models); haiku when it names none.
        model: c.model ?? "haiku",
        effort: "low",
        cwd: c.edits ? editCopy(runNonce, armName, ci, i) : expandHome(c.cwd) ?? process.cwd(),
        skills: [],
        maxTurns: agentMaxTurns,
        maxTurnsOverride: true,
        strictMcpConfig: true,
        // Probes run in bypassPermissions against the real tree; a haiku probe
        // once edited a skill's SKILL.md mid-run. File-writing tools are
        // blocked on every probe, MCP servers are not loaded (strictMcpConfig) and
        // subagents are blocked; hooks still run, so "read-only" holds as far as the
        // plugin's hooks go.
        // route probes answer from the prompt alone: no reading tools,
        // so they finish inside the turn cap instead of exploring (run 2: 24 of 60 capped).
        // An `edits` case (DISC-470) proves a hook, which only acts when a write is attempted: the probe may edit, in its
        // own fresh copy of the case's fixture outside /tmp (the copy is made by runArms and removed after scoring).
        // behavior probes reply without reading the tree, but keep web search and fetch, as a replying thread does:
        // without them a probe answers "I can't look it up" (DISC-509, p4).
        disallowedTools: c.type === "route"
          ? "Edit Write NotebookEdit Bash Read Glob Grep WebFetch WebSearch Agent"
          : c.type === "behavior" ? "Edit Write NotebookEdit Bash Read Glob Grep Agent"
          : c.edits ? "Agent" : "Edit Write NotebookEdit Bash Agent",
      };
      if (c.edits) agent.copyFrom = expandHome(c.cwd);
      if (c.type === "route") agent.jsonSchema = ROUTE_JSON_SCHEMA;
      agent.pluginDir = pluginDir;
      agent.reportPlugins = true; // the probe's init event names the plugin root it really loaded; runArms checks it
      // sessionSalt (workflow.mjs's collision fix): a per-invocation nonce
      // so re-running skill-eval --live doesn't collide on the same
      // deterministic session id as a prior run of the same case set.
      if (runNonce) agent.sessionSalt = runNonce;
      return agent;
    });
  });
  const spec = { name: `skill-eval-${armName}`, phases: [{ title: `skill-eval (${armName})`, agents }] };
  assertSkillsGuard(spec);
  return spec;
}

// editCopy(...) -> where an `edits` probe runs: under the home folder, never /tmp, which ui-skill-gate leaves alone.
export const EDIT_ROOT = () => join(homedir(), "discipline-skill-eval-runs"); /* no dot: the transcript folder is the path with "/" made "-" */
// The folder is named by case number, never the case id, so no word in the id (a "stagger" case) can look like the work.
export function editCopy(runNonce = "dry", armName, caseIndex, i) {
  return join(EDIT_ROOT(), String(runNonce), `c${caseIndex}-${armName}-s${i}`);
}

// ---- transcript reading + skill extraction --------------------------------

// slugifyCwd(cwd) -> the directory-name transform `claude -p` uses for a
// session's transcript folder: every "/" becomes "-". Verified against two
// real transcript paths in the T1 spike
// (~/JHD/vault/documents/eval-t1-plugin-root-spike-2026-08-01.md).
export function slugifyCwd(cwd) {
  return expandHome(cwd).replace(/\//g, "-");
}

export function transcriptPath(sessionId, cwd, { projectsRoot = join(homedir(), ".claude", "projects") } = {}) {
  return join(projectsRoot, slugifyCwd(cwd), `${sessionId}.jsonl`);
}

// normalizeSkillName("discipline:quality") -> "quality". Live data shows
// both prefixed and bare forms in circulation (shape §5.3) — comparisons
// must be plugin-prefix-insensitive.
export function normalizeSkillName(name) {
  const idx = name.indexOf(":");
  return idx === -1 ? name : name.slice(idx + 1);
}

// extractFiredSkills(transcriptText) -> Set of normalized skill names. Ports
// the parse at ~/JHD/claude-usage/generate.py:49-59 (walk message.content[]
// for tool_use blocks named "Skill", read input.skill) rather than shelling
// out to python.
export function extractFiredSkills(transcriptText) {
  const fired = new Set();
  for (const line of transcriptText.split("\n")) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const content = rec?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type === "tool_use" && block.name === "Skill" && block.input?.skill) {
        fired.add(normalizeSkillName(String(block.input.skill)));
      }
    }
  }
  return fired;
}

// readTranscript(sessionId, cwd, opts) -> { firedSkills: Set, job }.
// `job` is read from the run's structured (--json-schema) result, when
// this agent's compiled spec requested one (route cases) — readFileImpl is
// injected so tests never touch a real transcript on disk.
export function readTranscript(sessionId, cwd, { readFileImpl = (p) => readFileSync(p, "utf8"), projectsRoot } = {}) {
  const path = transcriptPath(sessionId, cwd, { projectsRoot });
  const text = readFileImpl(path);
  return { firedSkills: extractFiredSkills(text), path };
}

// parseRouteResult(resultText) -> { job, skills } | null. `resultText` is
// a route agent's raw `result` field (a JSON string conforming to
// ROUTE_JSON_SCHEMA, since the agent ran with --json-schema). Returns null
// on anything that doesn't parse or doesn't carry a job field, so a
// malformed/missing result reads as "no job observed", never a throw.
export function parseRouteResult(resultText) {
  if (!resultText) return null;
  let parsed;
  try { parsed = JSON.parse(resultText); } catch { return null; }
  if (!parsed || typeof parsed.job !== "string") return null;
  return { job: parsed.job, skills: Array.isArray(parsed.skills) ? parsed.skills : [] };
}

// ---- scoring ---------------------------------------------------------------

export const VERDICT = { GREEN: "GREEN", RED: "RED", FLAKY: "FLAKY" };

// sampleOutcome(caseDef, observed) -> boolean. observed: { firedSkills: Set,
// job?: string, result?: string }. A sample passes iff every expectSkills member fired,
// no forbidSkills member fired, the final reply matches every expectText pattern and no
// forbidText pattern (case-insensitive regexes, any case type; DISC-509), and (route cases only) job matches.
export function sampleOutcome(caseDef, observed) {
  // A probe that hit its turn cap, errored or reported nothing observed nothing: never a pass.
  // An `edits` probe that loaded its skill and then ran out of turns still shows the load in its transcript.
  if (observed.outcome !== "success" && !(caseDef.edits && observed.outcome === "capped")) return false;
  const expect = caseDef.expectSkills ?? [];
  const forbid = caseDef.forbidSkills ?? [];
  const fired = observed.firedSkills ?? new Set();
  const reply = observed.result ?? "";
  const textOk = (caseDef.expectText ?? []).every((p) => new RegExp(p, "i").test(reply)) &&
    (caseDef.forbidText ?? []).every((p) => !new RegExp(p, "i").test(reply));
  const skillsOk = textOk && expect.every((s) => fired.has(normalizeSkillName(s))) &&
    forbid.every((s) => !fired.has(normalizeSkillName(s)));
  if (caseDef.type !== "route") return skillsOk;
  const jobOk = !caseDef.expectJob || observed.job === caseDef.expectJob;
  return skillsOk && jobOk;
}

// scoreCase(caseDef, observedSamples) -> { id, verdict, passed, of }.
// Majority rule: GREEN if a strict majority of samples pass, RED if a
// strict majority fail, FLAKY on an exact split (only possible with an even
// sample count) — never silently rounded to a pass or fail (shape AC 5).
export function scoreCase(caseDef, observedSamples) {
  const results = observedSamples.map((o) => sampleOutcome(caseDef, o));
  const passed = results.filter(Boolean).length;
  const of = results.length;
  let verdict;
  if (passed > of / 2) verdict = VERDICT.GREEN;
  else if (of - passed > of / 2) verdict = VERDICT.RED;
  else verdict = VERDICT.FLAKY;
  const costUsd = Math.round(observedSamples.reduce((n, o) => n + (o.costUsd ?? 0), 0) * 1e6) / 1e6;
  // DISC-353: a capped or errored probe observed nothing — counted apart so cap noise is not read as a miss.
  const capped = observedSamples.filter((o) => o.outcome === "capped").length;
  const errored = observedSamples.filter((o) => o.outcome && o.outcome !== "success" && o.outcome !== "capped").length;
  return { id: caseDef.id, verdict, passed, of, costUsd, capped, errored, observed: of - capped - errored };
}

// ---- discrimination (baseline arm) ----------------------------------------

export const DISCRIMINATION = { DISCRIMINATES: "DISCRIMINATES", NON_DISCRIMINATING: "NON-DISCRIMINATING", BASELINE_UNAVAILABLE: "BASELINE UNAVAILABLE" };

// Sampling noise decides below this: DISC-506 found 1/5 vs 0/5 and 4/5 vs 5/5 both scored DISCRIMINATES, and the
// verdicts they approved did not hold on a re-run. 0.1 asks 3/5 vs 0/5, 5/9 vs 1/9 or 3/3 vs 0/3 at least.
export const ALPHA = 0.1;
const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };

// betterOdds(a, n1, b, n2) -> one-sided Fisher exact p: how often a candidate with no effect would pass a or more of
// its n1 samples, given a + b passes across both arms' n1 + n2.
export function betterOdds(a, n1, b, n2) {
  const k = a + b, n = n1 + n2;
  let p = 0;
  for (let x = a; x <= Math.min(n1, k); x++) p += (choose(k, x) * choose(n - k, n1 - x)) / choose(n, n1);
  return Math.min(1, p);
}

// discriminate(candidateScore, baselineScore | null) -> one of DISCRIMINATION.
// No baseline arm at all (mechanism unavailable, or arm not run) ->
// BASELINE UNAVAILABLE, never GREEN (operator ruling, this task's brief).
// DISCRIMINATES only when the candidate passes more samples than the baseline by more than noise explains
// (betterOdds <= ALPHA); a tie, a worse candidate or a noise-sized lead is NON-DISCRIMINATING, even when GREEN.
export function discriminate(candidateScore, baselineScore) {
  if (!baselineScore) return DISCRIMINATION.BASELINE_UNAVAILABLE;
  const p = betterOdds(candidateScore.passed, candidateScore.of, baselineScore.passed, baselineScore.of);
  return candidateScore.passed > baselineScore.passed && p <= ALPHA ? DISCRIMINATION.DISCRIMINATES : DISCRIMINATION.NON_DISCRIMINATING;
}

// ---- plugin-root proof (DISC-503) ------------------------------------------------

// pluginName(dir) -> the name in <dir>/.claude-plugin/plugin.json, which is the name a probe's init event lists it under.
export function pluginName(dir) {
  return JSON.parse(readFileSync(join(dir, ".claude-plugin", "plugin.json"), "utf8")).name;
}

const realPath = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };

// wrongRoot(plugins, pluginDir) -> null when the probe loaded pluginDir as its copy of that plugin, else why not.
// plugins is the probe's init event list. A probe that reported none proves nothing, so it counts as wrong.
export function wrongRoot(plugins, pluginDir) {
  if (!Array.isArray(plugins)) return "the probe reported no plugins";
  const real = realPath;
  const name = pluginName(pluginDir);
  const loaded = plugins.filter((p) => p?.name === name);
  if (loaded.length === 1 && real(loaded[0].path) === real(pluginDir)) return null;
  return loaded.length ? `it loaded ${name} from ${loaded.map((p) => `${p.path} (${p.source})`).join(", ")}` : `it loaded no plugin named ${name}`;
}

// ---- CLI --------------------------------------------------------------------

// realpath-normalizes both sides before comparing: import.meta.url resolves
// symlinks (e.g. macOS's /tmp -> /private/tmp) while process.argv[1] does
// not, so a script invoked through a symlinked path used to fail this check
// and silently no-op its CLI block. Falls back to the raw path if realpath
// itself fails (e.g. a path that no longer exists).
function isMainModule() {
  const realpath = (p) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const invoked = process.argv[1];
  return Boolean(invoked) && realpath(fileURLToPath(import.meta.url)) === realpath(invoked);
}

export function discoverSkillNames(discRoot) {
  const skillsDir = join(discRoot, "skills");
  try {
    return readdirSync(skillsDir).filter((n) => !n.startsWith("."));
  } catch {
    return [];
  }
}

async function main() {
  const args = process.argv.slice(2);
  const casesPath = args.find((a) => !a.startsWith("--"));
  if (!casesPath) {
    console.error("Usage: node skill-eval.mjs <cases.json> [--tag T] [--baseline-plugin-dir P] [--candidate-plugin-dir P] [--live]");
    process.exit(2);
  }
  const getArg = (flag) => { const i = args.indexOf(flag); return i === -1 ? undefined : args[i + 1]; };
  const tag = getArg("--tag");
  const baselinePluginDir = getArg("--baseline-plugin-dir");
  const live = args.includes("--live");

  let cases = loadCases(casesPath);
  if (tag) cases = cases.filter((c) => c.type === tag);

  const discRoot = join(new URL(".", import.meta.url).pathname, "..", "..");
  const skillNames = discoverSkillNames(discRoot);
  const lint = lintCaseFixtures(cases, skillNames);
  if (!lint.ok) {
    console.error("skill-eval: fixture lint failed:");
    for (const v of lint.violations) console.error(`  - ${v.message}`);
    process.exit(1);
  }

  // The candidate is this checkout unless named: the gate runs from the worktree that holds the change (DISC-503).
  const candidatePluginDir = resolve(getArg("--candidate-plugin-dir") ?? discRoot);
  const candidateSpec = compileSpec(cases, { armName: "candidate", pluginDir: candidatePluginDir });
  if (!live) {
    console.log(JSON.stringify({ dryRun: true, candidateSpec, baselinePluginDir: baselinePluginDir ?? null }, null, 2));
    return;
  }

  // Per-invocation nonce so this run's session ids never collide with a
  // prior --live run of the same case set (workflow.mjs sessionSalt fix).
  const runNonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let results;
  try {
    results = await runArms({ cases, baselinePluginDir: baselinePluginDir && resolve(baselinePluginDir), candidatePluginDir, runNonce });
  } catch (err) {
    console.error(`skill-eval: ${err.message}`);
    process.exit(1);
  }
  console.log(JSON.stringify({ candidatePluginDir, baselinePluginDir: baselinePluginDir ?? null, results }, null, 2));
  const anyRed = results.some((r) => r.candidate.verdict === VERDICT.RED);
  process.exit(anyRed ? 1 : 0);
}

// runArms({ cases, candidatePluginDir, baselinePluginDir }) -> per-case results across the
// candidate arm (and, when baselinePluginDir is given, a baseline arm), each run
// against its plugin root via --plugin-dir. Throws, with no results, when a probe's
// init event shows it loaded any other copy of the plugin (DISC-503).
// Each agent's real sessionId is captured off runWorkflow's `log` callback
// (workflow.mjs computes it internally and never returns it in its final
// value), then used to locate and read that agent's transcript.
export async function runArms({ cases, baselinePluginDir, candidatePluginDir, runWorkflowImpl = runWorkflow, runNonce } = {}) {
  const runArm = async (armName, pluginDir) => {
    const spec = compileSpec(cases, { armName, pluginDir, runNonce });
    for (const a of spec.phases.flatMap((ph) => ph.agents)) {
      if (!a.copyFrom) continue;
      rmSync(a.cwd, { recursive: true, force: true });
      mkdirSync(a.cwd, { recursive: true });
      cpSync(a.copyFrom, a.cwd, { recursive: true });
      delete a.copyFrom;
    }
    const sessionsByLabel = new Map();
    const resultsByLabel = new Map();
    const metaByLabel = new Map();
    const pluginsByLabel = new Map();
    await runWorkflowImpl(spec, (entry) => {
      if (entry.type === "agent") {
        sessionsByLabel.set(entry.label, entry.sessionId);
        resultsByLabel.set(entry.label, entry.result);
        metaByLabel.set(entry.label, { outcome: entry.outcome, costUsd: entry.costUsd });
        pluginsByLabel.set(entry.label, entry.plugins);
      }
    });
    const observedByCase = new Map();
    for (const phase of spec.phases) {
      for (const agent of phase.agents) {
        const caseId = agent.label.split("--")[0];
        const sessionId = sessionsByLabel.get(agent.label);
        let observed = { firedSkills: new Set() };
        if (sessionId) {
          try { observed = readTranscript(sessionId, agent.cwd); } catch { /* transcript missing -> treat as no fire */ }
        }
        // route cases: read the structured --json-schema result the run
        // actually produced (which job the agent chose), not the
        // transcript's Skill tool_use blocks — route agents never load a
        // job, so scoring them off tool_use alone always reads RED
        // regardless of the routing decision's quality.
        Object.assign(observed, metaByLabel.get(agent.label), { result: resultsByLabel.get(agent.label) ?? "" });
        if (agent.jsonSchema) {
          const routeResult = parseRouteResult(resultsByLabel.get(agent.label));
          if (routeResult) observed.job = routeResult.job;
        }
        // DISC-503: a probe that observed anything must prove it ran this arm's plugin root, or the run has no verdict.
        if (["success", "capped"].includes(observed.outcome)) {
          const why = wrongRoot(pluginsByLabel.get(agent.label), pluginDir);
          if (why) throw new Error(`refused: probe ${agent.label} did not run the ${armName} plugin at ${pluginDir}: ${why}`);
        }
        if (!observedByCase.has(caseId)) observedByCase.set(caseId, []);
        observedByCase.get(caseId).push(observed);
      }
    }
    return observedByCase;
  };

  // Both arms on one folder score a plugin against itself: no verdict, before any probe is spent.
  if (baselinePluginDir && candidatePluginDir && realPath(baselinePluginDir) === realPath(candidatePluginDir)) {
    throw new Error(`refused: the candidate and baseline arms both run ${realPath(candidatePluginDir)}; run from the worktree that holds the change, with the baseline on the pre-change tree`);
  }
  let candidateByCase, baselineByCase;
  try {
    candidateByCase = await runArm("candidate", candidatePluginDir);
    baselineByCase = baselinePluginDir ? await runArm("baseline", baselinePluginDir) : null;
  } finally {
    if (runNonce) rmSync(join(EDIT_ROOT(), String(runNonce)), { recursive: true, force: true });
  }

  return cases.map((c) => {
    const candidateScore = scoreCase(c, candidateByCase.get(c.id) ?? []);
    const baselineScore = baselineByCase ? scoreCase(c, baselineByCase.get(c.id) ?? []) : null;
    const odds = baselineScore ? { betterOdds: Math.round(betterOdds(candidateScore.passed, candidateScore.of, baselineScore.passed, baselineScore.of) * 1000) / 1000 } : {};
    // A text-scored case prints each arm's replies, so its scoring can be re-read by arm (DISC-509 review).
    const texts = c.expectText || c.forbidText
      ? { replies: { candidate: (candidateByCase.get(c.id) ?? []).map((o) => o.result ?? ""), ...(baselineByCase ? { baseline: (baselineByCase.get(c.id) ?? []).map((o) => o.result ?? "") } : {}) } }
      : {};
    return { id: c.id, candidate: candidateScore, baseline: baselineScore, discrimination: discriminate(candidateScore, baselineScore), ...odds, ...texts };
  });
}

if (isMainModule()) {
  main();
}
