#!/usr/bin/env node
/* PreToolUse (Bash) — refuses, in a cloud session, any command that uploads or deploys a Cloudflare Worker from the
   session: `wrangler deploy | versions upload | publish | pages deploy`, `opennextjs-cloudflare upload | deploy`, a
   package script whose text runs one of those (`pnpm run upload`), and `release-build.mjs` without `--dry-run`.
   Why it can never work there: the cloud network proxy puts its own Cloudflare token on every api.cloudflare.com request.
   Wrangler uploads a site's files with a one-time token the upload session hands it; the proxy replaces that token, so
   the files step is refused with a 401 whatever the injected token allows (DISC-99 1 Oct and 6 Oct, Portfolio PF-1016
   31 Oct, Tally 14 Dec, the Portfolio preview thread 14 Dec; decision 2026-10-01-previews-via-workers-builds: the key
   stays in the proxy, out of session-readable variables). Each time the thread tried, got a 401, and then asked the
   operator for a second route. The route is fixed: Cloudflare Workers Builds uploads on a push, and a production deploy
   runs from a Mac Remote Control session; the gate says so before the 401 instead of after it.
   A Mac or local session (CLAUDE_CODE_REMOTE unset) is not gated. `--dry-run` passes. */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, join } from "node:path";
import { shellCommands } from "../scripts/lib/git-command-target.mjs";

const RUNNERS = new Set(["npx", "pnpx", "bunx"]);
const MANAGERS = new Set(["pnpm", "npm", "yarn", "bun"]);
const MANAGER_RUN = new Set(["exec", "dlx", "x"]);
const WRANGLER_UPLOADS = [["deploy"], ["versions", "upload"], ["publish"], ["pages", "deploy"], ["pages", "publish"]];

const bare = (words) => words.filter((x) => !x.startsWith("-"));

// The package.json a script name resolves against: the nearest one at or above cwd.
function packageScripts(cwd) {
  for (let d = cwd; ; d = dirname(d)) {
    const f = join(d, "package.json");
    if (existsSync(f)) { try { return JSON.parse(readFileSync(f, "utf8")).scripts || {}; } catch { return {}; } }
    if (dirname(d) === d) return {};
  }
}

// What a simple command uploads, as a short name, or null. depth bounds a script that runs another script.
export function uploadOf(words, cwd, depth = 0) {
  let w = words;
  if (w.includes("--dry-run")) return null;
  // Strip a runner: npx wrangler…, pnpm exec wrangler…, yarn dlx wrangler…
  if (RUNNERS.has(basename(w[0] || ""))) w = w.slice(1);
  else if (MANAGERS.has(basename(w[0] || "")) && MANAGER_RUN.has(w[1])) w = w.slice(2);
  while (w.length && w[0].startsWith("-")) w = w.slice(1);
  const name = (w[0] || "").replace(/(.)@[^/@]*$/, "$1"); // wrangler@4, @opennextjs/cloudflare@1.3
  const cmd = name.startsWith("@") ? name : basename(name);
  const rest = bare(w.slice(1));
  if (cmd === "wrangler") {
    const hit = WRANGLER_UPLOADS.find((p) => p.every((x, i) => rest[i] === x));
    return hit ? `wrangler ${hit.join(" ")}` : null;
  }
  if (cmd === "opennextjs-cloudflare" || cmd === "@opennextjs/cloudflare") {
    return ["upload", "deploy"].includes(rest[0]) ? `opennextjs-cloudflare ${rest[0]}` : null;
  }
  if (cmd === "node" && w.slice(1).some((x) => basename(x) === "release-build.mjs")) return "release-build.mjs";
  if (cmd === "release-build.mjs") return "release-build.mjs";
  if (MANAGERS.has(cmd) && depth < 3) {
    const name = ["run", "run-script"].includes(rest[0]) ? rest[1] : rest[0];
    const script = name ? packageScripts(cwd)[name] : undefined;
    if (typeof script !== "string") return null;
    for (const c of shellCommands(script, cwd)) {
      const inner = uploadOf(c.words, c.cwd, depth + 1);
      if (inner) return `${cmd} run ${name} (${inner})`;
    }
  }
  return null;
}

export function decide(command, cwd, env = process.env) {
  if (env.CLAUDE_CODE_REMOTE !== "true") return null;
  for (const c of shellCommands(command, cwd)) {
    const hit = uploadOf(c.words, c.cwd);
    if (hit) return hit;
  }
  return null;
}

export const REASON = (hit) =>
  `Cloud upload gate: \`${hit}\` uploads a Cloudflare Worker from this cloud session, and that is refused with a 401 every time. ` +
  "The cloud network proxy puts its own Cloudflare token on every api.cloudflare.com request, which replaces the one-time token wrangler uploads the site's files with, " +
  "so no token scope fixes it (DISC-99, PF-1016, decision 2026-10-01-previews-via-workers-builds). " +
  "A preview: push your own branch the way the repo's CLAUDE.md § Cloud sessions names, and Cloudflare Workers Builds uploads it (`builds-check.mjs` reads its progress; `present-for-review` § 4). " +
  "A production deploy: Workers Builds from the release branch, or a Mac Remote Control session (`release-deploy`). Never ask the operator to approve a way around this.";

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) {
  let input = {};
  try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch { /* no input: allow */ }
  const hit = decide(input.tool_input?.command || "", input.cwd || process.cwd());
  if (hit) {
    console.log(JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: REASON(hit) },
    }));
  }
}
