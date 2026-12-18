// Run: node --test hooks/bin/preview-link-gate.test.mjs (DISC-429)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { stampedOrigins, failing, checkBoth } from "./preview-link-gate.mjs";
import { stampedSlug } from "../scripts/lib/preview-routes.mjs";
import { readRoutes } from "../scripts/lib/preview-routes.mjs";
import { fakeVault } from "../scripts/lib/fixtures/preview-vault.mjs";
const routes = readRoutes(fakeVault());

const P = "https://preview-glow-rebuild-jhd-preview-staging.jh-229.workers.dev";

test("finds stamped preview origins in any field, ignores other links", () => {
  const input = { text: `Ready to look. [Open](${P}/projects/yardsale?time-circuits=on) and https://jarrad.design`, options: [{ consequence: "see https://preview.jarrad.design/about" }] };
  assert.deepEqual(stampedOrigins(input, (u) => stampedSlug(u, routes)).sort(), [P, "https://preview.jarrad.design"].sort());
  assert.deepEqual(stampedOrigins({ text: "no links" }, (u) => stampedSlug(u, routes)), []);
});

test("the check runs for every link on every send; only failures come back", () => {
  const seen = [];
  const bad = failing([P, "https://preview.jarrad.design"], (o) => { seen.push(o); return o === P ? { ok: false, reason: "serves old" } : { ok: true }; });
  assert.deepEqual(seen, [P, "https://preview.jarrad.design"]);
  assert.deepEqual(bad, [{ origin: P, ok: false, reason: "serves old" }]);
});

const hook = new URL("./preview-link-gate.mjs", import.meta.url).pathname;
const run = (input, env = {}) => spawnSync("node", [hook], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, ...env } });

const vaultRoot = fakeVault();
test("hook: denies a link whose check fails, with the check's reason", () => {
  const out = JSON.parse(run({ tool_input: { text: `[Open](https://preview-no-such-branch-zz9-jhd-preview-staging.jh-229.workers.dev/)` } }, { DISCIPLINE_VAULT_ROOT: vaultRoot, HTTPS_PROXY: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9" }).stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /not sent/);
});

test("DISC-545: with no brief readable a preview-looking link is refused, and a plain message still goes", () => {
  const out = JSON.parse(run({ tool_input: { text: "[Open](https://preview.jarrad.design/)" } }, { DISCIPLINE_VAULT_ROOT: "none" }).stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /no project brief could be read/);
  assert.equal(run({ tool_input: { text: "Nothing needed from you." } }, { DISCIPLINE_VAULT_ROOT: "none" }).stdout, "");
});

test("DISC-545: a link no brief stamps (Hoverboard has not joined) is not run through the stamped checks", () => {
  assert.equal(run({ tool_input: { text: "[Open](https://jhd-hoverboard-preview.jh-229.workers.dev/)" } }, { DISCIPLINE_VAULT_ROOT: vaultRoot }).stdout, "");
});

test("hook: silent for a message with no preview link", () => {
  assert.equal(run({ tool_input: { text: "Nothing needed from you." } }).stdout, "");
});

test("DISC-471: a fresh, in-scope preview still waits for a clean walk of the commit it serves", () => {
  const calls = [];
  const spawn = (result) => (cli, origin, prefix) => { calls.push(prefix); return result[prefix]; };
  assert.deepEqual(checkBoth(P, { spawn: spawn({ "preview-check": { ok: false, reason: "old build" } }) }), { ok: false, reason: "old build" });
  assert.deepEqual(calls, ["preview-check"]);
  calls.length = 0;
  const r = checkBoth(P, { spawn: spawn({ "preview-check": { ok: true }, "live-walk": { ok: false, reason: "live-walk: this preview has not been walked" } }) });
  assert.deepEqual(calls, ["preview-check", "live-walk"]);
  assert.match(r.reason, /not been walked/);
  assert.equal(checkBoth(P, { spawn: spawn({ "preview-check": { ok: true }, "live-walk": { ok: true } }) }).ok, true);
  // Main's own preview is the base every walk compares with: checked fresh, never walked (review round 1, amber 2).
  calls.length = 0;
  assert.equal(checkBoth("https://preview.jarrad.design", { spawn: spawn({ "preview-check": { ok: true } }), walkRequired: () => false }).ok, true);
  assert.deepEqual(calls, ["preview-check"]);
});

test("DISC-471: links share one time budget; one that would run past the hook's time is refused, never let through", () => {
  let t = 0;
  const spawn = (cli, origin, prefix, timeout) => { assert.ok(timeout <= 50000); t += 45000; return { ok: true }; };
  const deadline = 80000, now = () => t;
  assert.equal(checkBoth(P, { spawn, deadline, now }).ok, true); // 45 s check, 45 s walk: 90 s used
  const r = checkBoth("https://preview.jarrad.design", { spawn, deadline, now });
  assert.equal(r.ok, false);
  assert.match(r.reason, /one link per message/);
});

/* DISC-544 (operator 18 Dec, Tally): a message naming an open PR of a project with something to view carries its preview. */
test("hook: the Tally go ask with no preview is held; carrying the PR's declared preview it goes", async () => {
  const { mkdtempSync, writeFileSync, chmodSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fakeVault } = await import("../scripts/lib/fixtures/preview-vault.mjs");
  const stub = (body) => {
    const dir = mkdtempSync(join(tmpdir(), "plg-gh-"));
    writeFileSync(join(dir, "gh"), `#!/usr/bin/env node\nconsole.log(JSON.stringify({ state: "open", draft: false, body: ${JSON.stringify(body)} }));\n`);
    chmodSync(join(dir, "gh"), 0o755);
    return { PATH: `${dir}:${process.env.PATH}`, DISCIPLINE_VAULT_ROOT: fakeVault() };
  };
  const ask = "Can I merge [PR 19](https://github.com/MrJarrad/tally/pull/19) and deploy it? Reply \"go\" and I will.";
  const held = JSON.parse(run({ tool_input: { text: ask } }, stub("Every dashboard piece on Pro.")).stdout);
  assert.equal(held.hookSpecificOutput.permissionDecision, "deny");
  assert.match(held.hookSpecificOutput.permissionDecisionReason, /never asked about without the preview.*MrJarrad\/tally#19 declares no preview/);
  const env = stub("Preview: https://claude.ai/artifact/AbC");
  assert.equal(run({ tool_input: { text: `${ask} [Open preview](https://claude.ai/artifact/AbC)` } }, env).stdout.trim(), "");
  assert.equal(run({ tool_input: { text: "No PR named here." } }, env).stdout.trim(), "");
});
