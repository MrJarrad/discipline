#!/usr/bin/env node
/* PreToolUse (messages to the operator) — DISC-429, DISC-460 (scope), DISC-471 (walk). A message carrying a link to a
   stamped preview (a project brief's `preview-stamp:` hosts, lib/preview-routes.mjs; today the Portfolio's workers.dev previews and preview.jarrad.design)
   goes out only when preview-check passes for that preview now AND `live-walk.mjs --verify` finds a walk of the commit
   it serves with nothing unaccounted: the hook runs both itself, so a push after an earlier pass cannot slip an
   unwalked or old build through. Otherwise it is denied with the failing check's own reason.
   DISC-544 (operator 18 Dec 2026, Tally screenshot: "asking to deploy with no preview for viewable update and worse, not
   being sure how we did previews"). The link checks above only ever woke when a message already carried a Portfolio
   preview link, so a go ask with no link at all went out unchecked. Now a message naming an open, ready PR of a project
   with something to view (its brief's `preview:`, lib/preview-routes.mjs) is held until that PR declares its preview
   (`Preview:` in its body: a link on the brief's preview hosts, the build he runs, or `none, <why>`) and the message carries
   that link; the link then gets the checks above when it is stamped. A PR gh cannot read (a coordinator has no GitHub
   access) is not held here; merge-review-gate reads it before it merges.
   Keyed on the PR reference and the PR body, never on wording. Messages with neither: silent. Any crash denies. */
import { execFileSync, spawnSync } from "node:child_process";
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

/** One PR read through gh (the session's own credentials), inside the hook's budget; throws when gh cannot read it. */
const readPr = (deadline) => (owner, repo, number) => {
  const timeout = Math.min(10000, deadline - Date.now() - 30000);
  if (timeout < 1000) throw new Error("no time left in the send hook to read it");
  const pr = JSON.parse(execFileSync("gh", ["api", `repos/${owner}/${repo}/pulls/${number}`], { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"] }));
  return { state: pr.state, draft: !!pr.draft, body: pr.body ?? "" };
};

async function run() {
  const deny = (reason) => {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
    process.exit(0);
  };
  try {
    const { readRoutes, routesVault, previewHeld, stampedSlug, walkRequired, links } = await import("../scripts/lib/preview-routes.mjs");
    const deadline = Date.now() + 80000;
    const input = JSON.parse(readFileSync(0, "utf8") || "{}");
    const vault = routesVault();
    const routes = vault ? readRoutes(vault) : null;
    const held = routes ? previewHeld(input.tool_input, routes, readPr(deadline)) : null;
    if (held) deny(`preview-link-gate: not sent: a change he could see is never asked about without the preview to see it (vault ruling 2026-12-18-asks-carry-their-preview). ${held}.`);
    /* DISC-545: which links are stamped is each project's brief; with no brief readable a preview-looking link cannot be told apart. */
    if (!routes && links(input.tool_input).some((l) => /(^https:\/\/[^/]*\.jh-229\.workers\.dev|^https:\/\/preview\.jarrad\.design)/i.test(l))) deny("preview-link-gate: not sent: this message links a preview, and no project brief could be read (the vault clone or the mirror under /mnt/project-files/vault) to say whether its build must be checked and walked. Refresh the vault mirror or start from a vault clone, then send again.");
    const bad = failing(stampedOrigins(input.tool_input, (u) => stampedSlug(u, routes)), (o) => checkBoth(o, { walkRequired: (u) => walkRequired(u, routes), deadline }));
    if (!bad.length) process.exit(0);
    deny(`preview-link-gate: not sent, the preview may show an old build, miss fixes already on main, differ from main beyond its declared scope, or carry defects no walk has looked for. ${bad.map((b) => b.reason).join(" | ")}. Fix it, then send again (the checks run on send: node ${CLI} --url <link>, then node ${WALK} --url <link> [--base <last approved link>] [--state name=on,off]).`);
  } catch (e) {
    deny(`preview-link-gate: crashed (${e?.message}); run node ${CLI} --url <preview> by hand, then send.`);
  }
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) run();
