#!/usr/bin/env node
/* run-hook — every Discipline hook runs through this, so each run leaves one line (operator 2026-12-07: "does the plugin, it's
   skills and hooks work dependably, just because something's never used doesn't necessarily mean it should be removed, it
   may mean it's not being fired or triggered dependably"; his pick, "Yes, full plan", for hooks logging every run).
   A hook that lets work through printed nothing and left no trace, so "ran and passed" could not be told apart from "never
   ran". This runs the named hook with the same stdin, arguments and environment, passes its output and exit code through
   untouched, and appends one line to ~/.claude/hook-runs.jsonl:
     { t, hook, event, tool, toolUseId, session, outcome, ms }
   outcome: block (exit 2, or a deny / block decision), spoke (it printed anything else: context or a message), pass (silent
   exit 0), error (any other exit, a crash or a timeout of its own). usage-facts.mjs reads the log at resolve time and sets it
   against the tool calls each hook's matcher should have seen. Logging never changes what the hook decides: a log failure is
   ignored. */
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const LOG = () => process.env.DISCIPLINE_HOOK_LOG || join(homedir(), ".claude", "hook-runs.jsonl");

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

export function record(hook, input, status, stdout, ms, now = Date.now()) {
  return {
    t: new Date(now).toISOString(), hook, event: input?.hook_event_name || "", tool: input?.tool_name || "",
    toolUseId: input?.tool_use_id || "", session: input?.session_id || "", outcome: outcomeOf(status, stdout), ms,
  };
}

function run() {
  const [hook, ...args] = process.argv.slice(2);
  let stdin = "";
  try { stdin = readFileSync(0, "utf8"); } catch { /* no stdin */ }
  const start = Date.now();
  const r = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), hook), ...args], { input: stdin, encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024 });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  const status = r.error ? 1 : r.status ?? 1;
  try {
    let input = {};
    try { input = JSON.parse(stdin || "{}"); } catch { /* not JSON */ }
    const path = LOG();
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, JSON.stringify(record(hook.replace(/\.mjs$/, ""), input, status, r.stdout, Date.now() - start)) + "\n");
  } catch { /* logging never changes the outcome */ }
  process.exitCode = status;
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
