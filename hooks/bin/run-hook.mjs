#!/usr/bin/env node
/* run-hook — every Discipline hook runs through this, so each run leaves a record (operator 2026-12-07: "does the plugin, it's
   skills and hooks work dependably, just because something's never used doesn't necessarily mean it should be removed, it
   may mean it's not being fired or triggered dependably"; his pick, "Yes, full plan", for hooks logging every run).
   A hook that lets work through printed nothing and left no trace, so "ran and passed" could not be told apart from "never
   ran". This runs the named hook with the same stdin, arguments and environment, passes its output and exit code through
   untouched, and appends two lines to ~/.claude/hook-runs.jsonl:
     { t, hook, event, tool, toolUseId, session, phase: "start" }            before the hook runs
     { t, hook, event, tool, toolUseId, session, phase: "end", outcome, ms }  when it ends
   An Interrupt line also carries source, reason and via: who stopped the turn (DISC-485).
   outcome: block (exit 2, or a deny / block decision), spoke (it printed anything else: context or a message), pass (silent
   exit 0), error (any other exit or a crash), timeout (Claude Code stopped the wrapper: the hook is stopped too). A start
   with no end is a run that was killed outright. usage-facts.mjs sets the log against the calls each hook should have seen.
   A SessionStart start line also carries "registered": the hooks the plugin copy loaded at that start registers (name, event,
   matcher), because Claude Code loads hooks once at start: a hook added by a later release, or by an update that landed mid-
   thread, never runs in that thread, and counting it as expected there is a false miss (DISC-473).
   Logging never changes what the hook decides: a log failure is ignored, and the log is never read here. Past MAX bytes the
   log moves to hook-runs.1.jsonl (one older copy kept), so a resolve never reads more than about twice MAX. */
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const LOG = () => process.env.DISCIPLINE_HOOK_LOG || join(homedir(), ".claude", "hook-runs.jsonl");
export const OLD = (log) => log.replace(/\.jsonl$/, ".1.jsonl");
export const MAX = 8 * 1024 * 1024;

/* What a hook's exit and stdout mean. */
export function outcomeOf(status, stdout = "") {
  if (status === 2) return "block";
  if (status !== 0) return "error";
  const out = String(stdout).trim();
  if (!out) return "pass";
  try {
    const j = JSON.parse(out);
    const d = j?.hookSpecificOutput?.permissionDecision || j?.decision;
    if (d === "deny" || d === "block" || j?.continue === false) return "block";
  } catch { /* plain text output */ }
  return "spoke";
}

export function record(hook, input, phase, extra = {}, now = Date.now()) {
  return { t: new Date(now).toISOString(), hook, event: input?.hook_event_name || "", tool: input?.tool_name || "",
    toolUseId: input?.tool_use_id || "", session: input?.session_id || "", phase,
    ...(input?.hook_event_name === "Interrupt" ? { source: input.source || "", reason: input.reason || "", via: input.via || "" } : {}), ...extra };
}

/* Append one line. The folder is made only when missing, one level, so a strange path fails at once instead of hanging. */
export function append(path, rec) {
  try {
    try { if (statSync(path).size > MAX) renameSync(path, OLD(path)); } catch { /* no log yet */ }
    try { appendFileSync(path, JSON.stringify(rec) + "\n"); }
    catch (e) { if (e?.code !== "ENOENT") throw e; mkdirSync(dirname(path)); appendFileSync(path, JSON.stringify(rec) + "\n"); }
  } catch { /* logging never changes the outcome */ }
}

/* The hooks this copy registers. Read here, from hooks.json beside this file, so it is the copy Claude Code loaded; any failure
   leaves the list out and usage-facts falls back to the current hooks.json. */
async function registered() {
  try {
    const { registeredHooks } = await import("../scripts/lib/usage-facts.mjs");
    return registeredHooks(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "hooks.json"), "utf8")));
  } catch { return undefined; }
}

async function run() {
  const [file, ...args] = process.argv.slice(2);
  const hook = file.replace(/\.mjs$/, "");
  let stdin = "";
  try { stdin = readFileSync(0, "utf8"); } catch { /* no stdin */ }
  let input = {};
  try { input = JSON.parse(stdin || "{}"); } catch { /* not JSON */ }
  const path = LOG(), start = Date.now();
  append(path, record(hook, input, "start", input?.hook_event_name === "SessionStart" ? { registered: await registered() } : {}));
  const child = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), file), ...args], { env: process.env, stdio: ["pipe", "pipe", "pipe"] });
  let out = "", done = false;
  const finish = (status, outcome) => {
    if (done) return;
    done = true;
    append(path, record(hook, input, "end", { outcome: outcome || outcomeOf(status, out), ms: Date.now() - start }));
    process.exitCode = status;
  };
  child.stdout.on("data", (b) => { out += b; process.stdout.write(b); });
  child.stderr.on("data", (b) => process.stderr.write(b));
  child.on("error", () => finish(1, "error"));
  child.on("close", (code, signal) => finish(code ?? (signal ? 1 : 0)));
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"])
    process.on(sig, () => { child.kill("SIGKILL"); finish(1, "timeout"); process.exit(1); });
  child.stdin.on("error", () => { /* the hook did not read its input */ });
  child.stdin.end(stdin);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
