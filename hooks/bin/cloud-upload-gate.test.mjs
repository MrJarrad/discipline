// cloud-upload-gate.mjs: a cloud session never uploads a Cloudflare Worker itself; the proxy replaces wrangler's
// one-time upload token, so every such upload ends in a 401 (DISC-99, PF-1016, Tally 14 Dec, Portfolio 14 Dec).
// Run: node --test hooks/bin/cloud-upload-gate.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { decide } from "./cloud-upload-gate.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const gatePath = join(here, "cloud-upload-gate.mjs");
const CLOUD = { CLAUDE_CODE_REMOTE: "true" };
let repo;

before(() => {
  repo = mkdtempSync(join(tmpdir(), "cloud-upload-gate-"));
  // The portfolio's own scripts, as its package.json has them on 14 Dec.
  writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: {
    upload: "opennextjs-cloudflare build && node scripts/sentry-sourcemaps.mjs && opennextjs-cloudflare upload",
    ship: "pnpm run upload",
    build: "next build",
    "release:promote": "node scripts/release-promote.mjs",
    preview: "opennextjs-cloudflare build && opennextjs-cloudflare preview",
  } }));
  mkdirSync(join(repo, "sub"));
});
after(() => rmSync(repo, { recursive: true, force: true }));

test("in a cloud session every Worker upload or deploy is refused, however it is spelled", () => {
  for (const c of [
    "npx wrangler versions upload --preview-alias preview-x",
    "wrangler deploy",
    "pnpm exec wrangler deploy --env staging",
    "npx -y wrangler@4 pages deploy out",
    "npx opennextjs-cloudflare upload --env staging",
    "npx @opennextjs/cloudflare@1.3 deploy",
    "pnpm run upload",
    "pnpm upload",
    "npm run upload",
    "pnpm ship",
    "cd sub && pnpm run upload",
    "node ~/.claude/plugins/discipline/hooks/scripts/release-build.mjs --repo /home/user/jhd-portfolio",
    "CLOUDFLARE_API_TOKEN=x npx wrangler versions upload",
    "bash -c 'npx wrangler deploy'",
  ]) assert.ok(decide(c, repo, CLOUD), c);
});

test("reads, builds, dry runs and promotes are not uploads, and pass", () => {
  for (const c of [
    "npx wrangler versions list --name jhd-preview",
    "npx wrangler deployments list",
    "npx wrangler deploy --dry-run",
    "pnpm build",
    "pnpm run preview",
    "pnpm release:promote 1234",
    "npx opennextjs-cloudflare build",
    "node release-build.mjs --repo x --dry-run",
    "grep 'wrangler deploy' README.md",
    "git push -u origin claude/x",
  ]) assert.equal(decide(c, repo, CLOUD), null, c);
});

test("a Mac or local session is not gated", () => {
  assert.equal(decide("npx wrangler deploy", repo, {}), null);
  assert.equal(decide("pnpm run upload", repo, { CLAUDE_CODE_REMOTE: "false" }), null);
});

test("the hook denies with the reason and the route, and stays silent otherwise", () => {
  const run = (command, env) => execFileSync(process.execPath, [gatePath], { input: JSON.stringify({ cwd: repo, tool_input: { command } }), encoding: "utf8", env: { ...process.env, ...env } });
  const out = JSON.parse(run("pnpm run upload", CLOUD)).hookSpecificOutput;
  assert.equal(out.permissionDecision, "deny");
  assert.match(out.permissionDecisionReason, /401/);
  assert.match(out.permissionDecisionReason, /replaces the one-time token/);
  assert.match(out.permissionDecisionReason, /CLAUDE\.md § Cloud sessions/);
  assert.match(out.permissionDecisionReason, /opennextjs-cloudflare upload/);
  assert.equal(run("pnpm build", CLOUD), "");
  assert.equal(run("pnpm run upload", { CLAUDE_CODE_REMOTE: "" }), "");
});

test("hooks.json runs the gate on Bash", () => {
  const hooks = JSON.parse(readFileSync(join(here, "..", "hooks.json"), "utf8")).hooks.PreToolUse;
  assert.ok(hooks.some((h) => h.matcher.split("|").includes("Bash") && h.hooks.some((x) => x.command.includes("cloud-upload-gate.mjs"))));
});
