import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { outcomeOf } from "./run-hook.mjs";

const src = fileURLToPath(new URL("./run-hook.mjs", import.meta.url));
const FAKES = {
  "silent.mjs": "process.exit(0);",
  "deny.mjs": `console.log(JSON.stringify({ hookSpecificOutput: { permissionDecision: "deny", permissionDecisionReason: "no" } }));`,
  "stop.mjs": `console.log(JSON.stringify({ decision: "block", reason: "x" }));`,
  "exit2.mjs": `process.stderr.write("held"); process.exit(2);`,
  "talk.mjs": `console.log("context for the model");`,
  "crash.mjs": `throw new Error("boom");`,
  "sleep.mjs": `setTimeout(() => {}, 60000);`,
  "echo.mjs": `import { readFileSync } from "node:fs"; process.stdout.write(process.argv.slice(2).join(",") + "|" + readFileSync(0, "utf8"));`,
};
function dir() {
  const d = mkdtempSync(join(tmpdir(), "run-hook-"));
  copyFileSync(src, join(d, "run-hook.mjs"));
  for (const [f, body] of Object.entries(FAKES)) writeFileSync(join(d, f), body);
  return d;
}
const go = (d, hook, input = { hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "toolu_1", session_id: "s1" }, args = []) =>
  spawnSync(process.execPath, [join(d, "run-hook.mjs"), hook, ...args], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, DISCIPLINE_HOOK_LOG: join(d, "log.jsonl") } });
const lines = (d) => readFileSync(join(d, "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const log = (d) => lines(d).filter((r) => r.phase === "end");

test("each outcome is logged once, with the tool call it ran for", () => {
  const d = dir();
  for (const h of ["silent.mjs", "deny.mjs", "stop.mjs", "exit2.mjs", "talk.mjs", "crash.mjs"]) go(d, h);
  assert.deepEqual(log(d).map((r) => [r.hook, r.outcome]), [["silent", "pass"], ["deny", "block"], ["stop", "block"], ["exit2", "block"], ["talk", "spoke"], ["crash", "error"]]);
  const r = log(d)[0];
  assert.equal(r.toolUseId, "toolu_1");
  assert.equal(r.session, "s1");
  assert.equal(r.event, "PreToolUse");
});

test("the hook's output, stderr, exit code, arguments and stdin pass through untouched", () => {
  const d = dir();
  const e = go(d, "exit2.mjs");
  assert.equal(e.status, 2);
  assert.equal(e.stderr, "held");
  const o = go(d, "echo.mjs", { a: 1 }, ["wake", "x"]);
  assert.equal(o.status, 0);
  assert.equal(o.stdout, `wake,x|{"a":1}`);
});

test("a log that cannot be written never changes the hook's answer", () => {
  const d = dir();
  const r = spawnSync(process.execPath, [join(d, "run-hook.mjs"), "deny.mjs"], { input: "{}", encoding: "utf8", env: { ...process.env, DISCIPLINE_HOOK_LOG: join(d, "silent.mjs", "log.jsonl") } });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny");
});

test("outcomeOf reads allow decisions and plain JSON as spoke, not block", () => {
  assert.equal(outcomeOf(0, JSON.stringify({ hookSpecificOutput: { permissionDecision: "allow" } })), "spoke");
  assert.equal(outcomeOf(0, JSON.stringify({ continue: false })), "block");
  assert.equal(outcomeOf(1, ""), "error");
});

test("hooks.json runs every Discipline hook through run-hook", () => {
  const j = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
  const cmds = Object.values(j.hooks).flat().flatMap((g) => g.hooks).map((h) => h.command);
  assert.ok(cmds.length >= 17);
  for (const c of cmds) assert.match(c, /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/bin\/run-hook\.mjs" [a-z-]+\.mjs( [a-z]+)?$/);
});

test("every run writes a start line before the hook and an end line after it", () => {
  const d = dir();
  go(d, "silent.mjs");
  assert.deepEqual(lines(d).map((r) => r.phase), ["start", "end"]);
});

test("a wrapper stopped by Claude Code (a hook timeout) stops the hook and logs a timeout", async () => {
  const d = dir();
  const { spawn } = await import("node:child_process");
  const p = spawn(process.execPath, [join(d, "run-hook.mjs"), "sleep.mjs"], { env: { ...process.env, DISCIPLINE_HOOK_LOG: join(d, "log.jsonl") } });
  p.stdin.end("{}");
  await new Promise((r) => setTimeout(r, 400));
  p.kill("SIGTERM");
  await new Promise((r) => p.on("close", r));
  assert.deepEqual(log(d).map((r) => r.outcome), ["timeout"]);
  const alive = spawnSync("pgrep", ["-f", join(d, "sleep.mjs")], { encoding: "utf8" }).stdout.trim();
  assert.equal(alive, "", "the hook was stopped with the wrapper");
});

test("a log past its cap moves to the .1 file, so a resolve never reads an endless log", () => {
  const d = dir();
  writeFileSync(join(d, "log.jsonl"), "x".repeat(8 * 1024 * 1024 + 1));
  go(d, "silent.mjs");
  assert.equal(lines(d).length, 2);
  assert.ok(readFileSync(join(d, "log.1.jsonl"), "utf8").startsWith("xxx"));
});

// DISC-473: the SessionStart line says which hooks this copy of the plugin registered, so usage-facts judges a thread against what it loaded.
test("a SessionStart start line carries the hooks this copy registers; other events do not", () => {
  const root = mkdtempSync(join(tmpdir(), "run-hook-tree-"));
  const real = fileURLToPath(new URL("..", import.meta.url));
  mkdirSync(join(root, "hooks", "bin"), { recursive: true });
  mkdirSync(join(root, "hooks", "scripts", "lib"), { recursive: true });
  copyFileSync(src, join(root, "hooks", "bin", "run-hook.mjs"));
  copyFileSync(join(real, "hooks.json"), join(root, "hooks", "hooks.json"));
  copyFileSync(join(real, "scripts", "lib", "usage-facts.mjs"), join(root, "hooks", "scripts", "lib", "usage-facts.mjs"));
  writeFileSync(join(root, "hooks", "bin", "silent.mjs"), FAKES["silent.mjs"]);
  const log = join(root, "log.jsonl");
  const send = (event) => spawnSync(process.execPath, [join(root, "hooks", "bin", "run-hook.mjs"), "silent.mjs"], { input: JSON.stringify({ hook_event_name: event, session_id: "s1" }), encoding: "utf8", env: { ...process.env, DISCIPLINE_HOOK_LOG: log } });
  assert.equal(send("SessionStart").status, 0);
  assert.equal(send("PreToolUse").status, 0);
  const rows = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const starts = rows.filter((r) => r.phase === "start");
  assert.ok(starts[0].registered.some((h) => h.name === "commit-gate" && h.event === "PreToolUse"));
  assert.equal(starts[1].registered, undefined);
  assert.equal(rows.find((r) => r.phase === "end").outcome, "pass");
});

test("an Interrupt run logs who stopped the turn (DISC-485)", () => {
  const d = dir();
  go(d, "silent.mjs", { hook_event_name: "Interrupt", session_id: "s1", source: "user", reason: "stop", via: "terminal" });
  const [start] = lines(d);
  assert.deepEqual([start.source, start.reason, start.via], ["user", "stop", "terminal"]);
  go(d, "silent.mjs");
  assert.equal(lines(d).at(-1).source, undefined, "other events carry no source");
});
