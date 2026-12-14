#!/usr/bin/env node
/* PreToolUse (Bash) — refuses, in a cloud session, any command that uploads or deploys a Cloudflare Worker from the
   session: `wrangler deploy | versions upload | publish | pages deploy` and `opennextjs-cloudflare upload | deploy` however
   launched (npx, pnpm, yarn, corepack, node, env, a wrapper such as `node scripts/wrangler-vars.mjs --exec staging --`, a
   bin path), a package script whose text runs one (`pnpm -C web run upload`, nested scripts followed), a shell script
   file whose text uploads (an upload held in a variable counts), and `release-build.mjs` without `--dry-run`.
   `wrangler versions deploy` (a promote, no files) and reads pass.
   Why it can never work there: the cloud network proxy puts its own Cloudflare token on every api.cloudflare.com request.
   Wrangler uploads a site's files with a one-time token the upload session hands it; the proxy replaces that token, so
   the files step fails (a 401; once a "malformed response") whenever there is a new file to send, whatever the injected
   token allows; an upload with nothing new can slip through, which made it look intermittent (DISC-99 1 Oct and 6 Oct, Portfolio PF-1016
   31 Oct, Tally 14 Dec, the Portfolio preview thread 14 Dec; decision 2026-10-01-previews-via-workers-builds: the key
   stays in the proxy, out of session-readable variables). Each time the thread tried, got a 401, and then asked the
   operator for a second route. The route is fixed: Cloudflare Workers Builds uploads on a push, and a production deploy
   runs from a Mac Remote Control session; the gate says so before the 401 instead of after it.
   A Mac or local session (CLAUDE_CODE_REMOTE unset) is not gated. `--dry-run` passes. */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, join, resolve } from "node:path";
import { shellCommands } from "../scripts/lib/git-command-target.mjs";

const TOOLS = new Set(["wrangler", "opennextjs-cloudflare", "@opennextjs/cloudflare"]);
// Words that run another program named after them: a tool word anywhere after one of these is that program.
const LAUNCHERS = new Set(["npx", "pnpx", "bunx", "pnpm", "npm", "yarn", "bun", "corepack", "node", "env", "exec", "nice", "nohup", "time"]);
const MANAGERS = new Set(["pnpm", "npm", "yarn", "bun"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash"]);
const DIR_FLAGS = new Set(["-C", "--dir", "--prefix", "--cwd"]);
const VALUE_FLAGS = new Set(["--filter", "-F", "--workspace", "--config"]);
// A script file's text: a tool word followed on the same line by an upload verb, `wrangler versions deploy` (a promote) aside.
const UPLOAD_LINE = /(?:^|[\s/("'=])(wrangler|opennextjs-cloudflare)(?=[\s"')]|$)(?![^\n]*\bversions\s+deploy\b)[^\n]*?\b(upload|deploy|publish)\b/m;

// wrangler@4 -> wrangler; node_modules/wrangler/bin/wrangler.js -> wrangler; @opennextjs/cloudflare@1.3 stays scoped.
const norm = (w = "") => {
  const name = w.replace(/(.)@[^/@]*$/, "$1");
  return name.startsWith("@") ? name : basename(name).replace(/\.(c|m)?js$/, "");
};
const bare = (words) => words.filter((x) => !x.startsWith("-"));

// The scripts of the nearest package.json at or above dir.
function packageScripts(dir) {
  for (let d = dir; ; d = dirname(d)) {
    const f = join(d, "package.json");
    if (existsSync(f)) { try { return JSON.parse(readFileSync(f, "utf8")).scripts || {}; } catch { return {}; } }
    if (dirname(d) === d) return {};
  }
}

// What the tool words starting at words[i] upload, or null.
function toolUpload(words, i) {
  const tool = norm(words[i]);
  const rest = bare(words.slice(i + 1));
  if (tool === "wrangler") {
    if (rest.includes("versions")) return rest.includes("upload") ? "wrangler versions upload" : null; // `versions deploy` is a promote
    if (rest.includes("pages") && rest.some((x) => x === "deploy" || x === "publish")) return "wrangler pages deploy";
    const verb = rest.find((x) => x === "deploy" || x === "publish");
    return verb ? `wrangler ${verb}` : null;
  }
  const verb = rest.find((x) => x === "upload" || x === "deploy");
  return verb ? `opennextjs-cloudflare ${verb}` : null;
}

// A package-manager call's script name and the directory it resolves in: `pnpm -C web run upload`, `npm --prefix . run upload`.
function scriptCall(words, cwd) {
  let dir = cwd;
  let k = 1;
  for (; k < words.length && words[k].startsWith("-"); k++) {
    const [flag, inline] = words[k].split("=", 2);
    if (DIR_FLAGS.has(flag)) { const v = inline ?? words[++k]; if (v) dir = resolve(cwd, v); }
    else if (VALUE_FLAGS.has(flag) && inline === undefined) k++;
  }
  const name = ["run", "run-script"].includes(words[k]) ? words[k + 1] : words[k];
  return { name, dir };
}

// What a simple command uploads, as a short name, or null. depth bounds scripts that run scripts.
export function uploadOf(words, cwd, depth = 0) {
  if (!words.length || words.includes("--dry-run")) return null;
  let w = norm(words[0]) === "corepack" ? words.slice(1) : words;
  const head = norm(w[0]);
  if (w.some((x) => basename(x) === "release-build.mjs") && (head === "node" || head === "release-build")) return "release-build.mjs";
  if (TOOLS.has(head)) return toolUpload(w, 0);
  if (LAUNCHERS.has(head)) {
    const i = w.findIndex((x, n) => n > 0 && TOOLS.has(norm(x)));
    if (i > 0) { const hit = toolUpload(w, i); if (hit) return hit; }
  }
  if (depth >= 3) return null;
  if (MANAGERS.has(head)) {
    const { name, dir } = scriptCall(w, cwd);
    const script = name ? packageScripts(dir)[name] : undefined;
    if (typeof script === "string") {
      for (const c of shellCommands(script, dir)) {
        const inner = uploadOf(c.words, c.cwd, depth + 1);
        if (inner) return `${head} run ${name} (${inner})`;
      }
    }
    return null;
  }
  // A script file run directly or by a shell: its text decides (an upload held in a variable still counts).
  const file = SHELLS.has(head) ? bare(w.slice(1))[0] : (/[/.]/.test(w[0]) && /\.(sh|bash)$|^\.\//.test(w[0]) ? w[0] : null);
  if (file) {
    const path = resolve(cwd, file);
    if (existsSync(path)) {
      const text = readFileSync(path, "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
      const m = UPLOAD_LINE.exec(text);
      if (m) return `${basename(file)} (${m[1]} ${m[2]})`;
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
  `Cloud upload gate: \`${hit}\` uploads a Cloudflare Worker from this cloud session, and that fails with a 401. ` +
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
