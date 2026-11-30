// Run: node --test hooks/bin/preview-link-gate.test.mjs (DISC-429)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { stampedOrigins, failing } from "./preview-link-gate.mjs";
import { stampedSlug } from "../scripts/preview-check.mjs";

const P = "https://preview-glow-rebuild-jhd-preview-staging.jh-229.workers.dev";

test("finds stamped preview origins in any field, ignores other links", () => {
  const input = { text: `Ready to look. [Open](${P}/projects/yardsale?time-circuits=on) and https://jarrad.design`, options: [{ consequence: "see https://preview.jarrad.design/about" }] };
  assert.deepEqual(stampedOrigins(input, stampedSlug).sort(), [P, "https://preview.jarrad.design"].sort());
  assert.deepEqual(stampedOrigins({ text: "no links" }, stampedSlug), []);
});

test("the check runs for every link on every send; only failures come back", () => {
  const seen = [];
  const bad = failing([P, "https://preview.jarrad.design"], (o) => { seen.push(o); return o === P ? { ok: false, reason: "serves old" } : { ok: true }; });
  assert.deepEqual(seen, [P, "https://preview.jarrad.design"]);
  assert.deepEqual(bad, [{ origin: P, ok: false, reason: "serves old" }]);
});

const hook = new URL("./preview-link-gate.mjs", import.meta.url).pathname;
const run = (input, env = {}) => spawnSync("node", [hook], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, ...env } });

test("hook: denies a link whose check fails, with the check's reason", () => {
  const out = JSON.parse(run({ tool_input: { text: `[Open](https://preview-no-such-branch-zz9-jhd-preview-staging.jh-229.workers.dev/)` } }, { HTTPS_PROXY: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9" }).stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /not sent/);
});

test("hook: silent when the check passes, and for a message with no preview link", () => {
  assert.equal(run({ tool_input: { text: `[Open](${P}/)` } }, { PREVIEW_LINK_GATE_CHECK: "pass" }).stdout, "");
  assert.equal(run({ tool_input: { text: "Nothing needed from you." } }).stdout, "");
});
