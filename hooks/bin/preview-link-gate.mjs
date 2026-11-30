#!/usr/bin/env node
/* PreToolUse (messages to the operator) — DISC-428. A message carrying a link to a stamped preview
   (`hooks/scripts/preview-check.mjs` STAMPED: portfolio workers.dev previews and preview.jarrad.design) goes
   out only when preview-check passed for that preview in the last 10 minutes. Otherwise it is denied with the
   command to run. Messages with no such link: silent. */
import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readLedger, stampedSlug } from "../scripts/preview-check.mjs";

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "preview-check.mjs");
export const FRESH_MS = 10 * 60 * 1000;

/** Every stamped-preview origin in a tool input, from any string field at any depth. */
export function stampedOrigins(input) {
  const out = new Set();
  const walk = (v) => {
    if (typeof v === "string") {
      for (const m of v.matchAll(/https:\/\/[^\s)\]>"'`]+/g)) if (stampedSlug(m[0])) out.add(new URL(m[0]).origin);
    } else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(input);
  return [...out];
}

/** The origins with no pass recorded in the last FRESH_MS. */
export function unchecked(origins, ledger, now = Date.now()) {
  return origins.filter((o) => !(ledger[o] && now - ledger[o].at <= FRESH_MS));
}

function run() {
  const deny = (reason) => {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
    process.exit(0);
  };
  try {
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    const missing = unchecked(stampedOrigins(input.tool_input), readLedger());
    if (!missing.length) process.exit(0);
    const cmds = missing.map((o) => `NODE_USE_ENV_PROXY=1 node ${CLI} --url ${o}`).join(" ; ");
    deny(`preview-link-gate: ${missing.join(", ")} not checked in the last 10 minutes, so it may serve an old build or one missing fixes already on main. Run ${cmds} and send the message once it exits 0.`);
  } catch (e) {
    deny(`preview-link-gate: crashed (${e?.message}); run node ${CLI} --url <preview> by hand, then send.`);
  }
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
