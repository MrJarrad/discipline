#!/usr/bin/env node
/* PreToolUse (messages to the operator) — DISC-429. A message carrying a link to a stamped preview
   (`hooks/scripts/preview-check.mjs` STAMPED: portfolio workers.dev previews and preview.jarrad.design) goes
   out only when preview-check passes for that preview now: the hook runs the check itself, so a push after an
   earlier pass cannot slip an old build through. Otherwise it is denied with the check's own reason.
   Messages with no such link: silent. Any crash denies. */
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "preview-check.mjs");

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

const runCheck = (origin) => {
  const r = spawnSync(process.execPath, [CLI, "--url", origin], { encoding: "utf8", timeout: 60000, env: { ...process.env, NODE_USE_ENV_PROXY: "1", NODE_NO_WARNINGS: "1" } });
  const reason = (r.stderr || r.stdout || "").trim().split("\n").filter((l) => l.startsWith("preview-check") || l.startsWith("could not")).pop() || `check exited ${r.status ?? "on a timeout"}`;
  return { ok: r.status === 0, reason };
};

async function run() {
  const deny = (reason) => {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
    process.exit(0);
  };
  try {
    const { stampedSlug } = await import("../scripts/preview-check.mjs");
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    const bad = failing(stampedOrigins(input.tool_input, stampedSlug), process.env.PREVIEW_LINK_GATE_CHECK === "pass" ? () => ({ ok: true }) : runCheck);
    if (!bad.length) process.exit(0);
    deny(`preview-link-gate: not sent, the preview may show an old build or one missing fixes already on main. ${bad.map((b) => b.reason).join(" | ")}. Fix it, then send again (the check runs on send: node ${CLI} --url <link>).`);
  } catch (e) {
    deny(`preview-link-gate: crashed (${e?.message}); run node ${CLI} --url <preview> by hand, then send.`);
  }
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
