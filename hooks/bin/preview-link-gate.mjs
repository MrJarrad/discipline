#!/usr/bin/env node
/* PreToolUse (messages to the operator) — DISC-429, DISC-460 (scope), DISC-471 (walk). A message carrying a link to a
   stamped preview (`hooks/scripts/preview-check.mjs` STAMPED: portfolio workers.dev previews and preview.jarrad.design)
   goes out only when preview-check passes for that preview now AND `live-walk.mjs --verify` finds a walk of the commit
   it serves with nothing unaccounted: the hook runs both itself, so a push after an earlier pass cannot slip an
   unwalked or old build through. Otherwise it is denied with the failing check's own reason.
   Messages with no such link: silent. Any crash denies. */
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "preview-check.mjs");
const WALK = resolve(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "live-walk.mjs");

/** Every stamped-preview origin in a tool input, from any string field at any depth. */
export function stampedOrigins(input, stampedSlug) {
  const out = new Set();
  const walk = (v) => {
    if (typeof v === "string") {
      for (const m of v.matchAll(/https:\/\/[^\s)\]>"'`]+/g)) if (stampedSlug(m[0])) out.add(new URL(m[0]).origin);
    } else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(input);
  return [...out];
}

/** Runs the check on each origin; returns the failures as { origin, reason }. */
export function failing(origins, check) {
  return origins.map((o) => ({ origin: o, ...check(o) })).filter((r) => !r.ok);
}

const spawnCheck = (cli, origin, prefix, timeout) => {
  const r = spawnSync(process.execPath, [cli, ...(cli === WALK ? ["--verify"] : []), "--url", origin], { encoding: "utf8", timeout, env: { ...process.env, NODE_USE_ENV_PROXY: "1", NODE_NO_WARNINGS: "1" } });
  const reason = (r.stderr || r.stdout || "").trim().split("\n").filter((l) => l.startsWith(prefix) || l.startsWith("could not")).pop() || `${prefix} exited ${r.status ?? "on a timeout"}`;
  return { ok: r.status === 0, reason };
};
/** Fresh and in scope first (preview-check), then, for a branch preview, walked at the commit it serves
    (live-walk --verify). Every link shares one budget inside the hook's 90 s: a link that would run past it is
    refused with that reason, because a hook that times out lets the message through unchecked. */
export function checkBoth(origin, { spawn = spawnCheck, walkRequired = () => true, deadline = Infinity, now = Date.now } = {}) {
  const left = () => Math.min(50000, deadline - now());
  const tooMany = { ok: false, reason: "too many preview links to check in one message within the send hook's time: send one link per message" };
  if (left() < 5000) return tooMany;
  const fresh = spawn(CLI, origin, "preview-check", left());
  if (!fresh.ok || !walkRequired(origin)) return fresh;
  if (left() < 2000) return tooMany;
  return spawn(WALK, origin, "live-walk", left());
}

async function run() {
  const deny = (reason) => {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
    process.exit(0);
  };
  try {
    const { stampedSlug } = await import("../scripts/preview-check.mjs");
    const { walkRequired } = await import("../scripts/live-walk.mjs");
    const deadline = Date.now() + 80000;
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    const bad = failing(stampedOrigins(input.tool_input, stampedSlug), (o) => checkBoth(o, { walkRequired, deadline }));
    if (!bad.length) process.exit(0);
    deny(`preview-link-gate: not sent, the preview may show an old build, miss fixes already on main, differ from main beyond its declared scope, or carry defects no walk has looked for. ${bad.map((b) => b.reason).join(" | ")}. Fix it, then send again (the checks run on send: node ${CLI} --url <link>, then node ${WALK} --url <link> [--base <last approved link>] [--state name=on,off]).`);
  } catch (e) {
    deny(`preview-link-gate: crashed (${e?.message}); run node ${CLI} --url <preview> by hand, then send.`);
  }
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
