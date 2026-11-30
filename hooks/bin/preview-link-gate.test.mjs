// Run: node --test hooks/bin/preview-link-gate.test.mjs (DISC-428)
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stampedOrigins, unchecked, FRESH_MS } from "./preview-link-gate.mjs";

const P = "https://preview-glow-rebuild-jhd-preview-staging.jh-229.workers.dev";

test("finds stamped preview origins in any field, ignores other links", () => {
  const input = { text: `Ready to look. [Open](${P}/projects/yardsale?time-circuits=on) and https://jarrad.design`, options: [{ consequence: "see https://preview.jarrad.design/about" }] };
  assert.deepEqual(stampedOrigins(input).sort(), [P, "https://preview.jarrad.design"].sort());
  assert.deepEqual(stampedOrigins({ text: "no links" }), []);
});

test("a pass counts for 10 minutes", () => {
  const now = 10_000_000;
  assert.deepEqual(unchecked([P], { [P]: { at: now - FRESH_MS } }, now), []);
  assert.deepEqual(unchecked([P], { [P]: { at: now - FRESH_MS - 1 } }, now), [P]);
  assert.deepEqual(unchecked([P], {}, now), [P]);
});

const hook = new URL("./preview-link-gate.mjs", import.meta.url).pathname;
const run = (input, ledger) => {
  const path = join(mkdtempSync(join(tmpdir(), "plg-")), "l.json");
  if (ledger) writeFileSync(path, JSON.stringify(ledger));
  return spawnSync("node", [hook], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, PREVIEW_CHECK_LEDGER: path } });
};

test("hook: denies an unchecked preview link with the command to run", () => {
  const r = run({ tool_input: { text: `[Open](${P}/)` } });
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /preview-check\.mjs --url https:\/\/preview-glow-rebuild/);
});

test("hook: silent for a checked link and for a message with no preview link", () => {
  assert.equal(run({ tool_input: { text: `[Open](${P}/)` } }, { [P]: { commit: "a", at: Date.now() } }).stdout, "");
  assert.equal(run({ tool_input: { text: "Nothing needed from you." } }).stdout, "");
});
