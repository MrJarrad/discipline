// DISC-439 / DISC-462: a thread logs one Model Routing row before it resolves, with its facts worked out by the hook.
// Run: node --test hooks/bin/routing-log-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGE, RUNS } from "./routing-log-gate.mjs";
import { transcriptFacts, costOf, outcomeOf, reviewNos, projectName, opensPr } from "../scripts/lib/routing-facts.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const gate = join(here, "routing-log-gate.mjs");
const dir = mkdtempSync(join(tmpdir(), "rlg-"));
let n = 0, ids = 0;
const NOW = Date.parse("2026-12-06T15:00:00Z");
const ctx = { type: "user", message: { role: "user", content: 'Project: "discipline" (id: `chan_x`)\nThread title: "Fix the gate"\n<thread ts="cmsg_T1"><message trigger="true" from="human" trust="principal" id="cmsg_A">go</message></thread>' } };
const turn = (model, usage = { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 0 }) => ({ type: "assistant", message: { id: `m${ids++}`, model, role: "assistant", usage, content: [{ type: "text", text: "." }] } });
const use = (name, id, input) => ({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
const res = (id, text, is_error = false) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error, content: [{ type: "text", text }] }] } });
const file = (lines) => { const p = join(dir, `t${n++}.jsonl`); writeFileSync(p, lines.map((l) => JSON.stringify(l)).join("\n") + "\n"); return p; };
const run = (lines, resolved = true) => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_name: "mcp__hearthbot__set_thread_resolved", tool_input: { resolved }, transcript_path: file(lines) }), encoding: "utf8", env: { ...process.env, DISCIPLINE_NOW_MS: String(NOW), CLAUDE_CODE_REMOTE_SESSION_ID: "cse_1", PATH: "/nonexistent" } });
  return out.trim() ? JSON.parse(out).hookSpecificOutput : { permissionDecision: "allow" };
};
const base = [ctx, turn("claude-sonnet-5-5")]; // 1000 in + 1000 out on sonnet = $0.012
const row = (over = {}) => ({ date: "2026-12-06", project: "Discipline", thread: "Fix the gate", job: "build", model: "sonnet", outcome: "first-time", movedTo: "", costUsd: 0.01, note: "", ...over });
const write = (data, id = "w") => [use("mcp__claude-artifacts__db_write", id, { slug: "CHZxPikx482p3JehJTR2uC", ops: [{ op: "set", path: `${RUNS}/2026-12-06-cmsg_T1`, data }] }), res(id, "ok")];

test("no row: the resolve is held with the exact row, facts filled in", () => {
  const r = run(base);
  assert.equal(r.permissionDecision, "deny");
  const why = r.permissionDecisionReason;
  assert.ok(why.includes(`${RUNS}/2026-12-06-cmsg_T1`) && why.includes(PAGE));
  for (const s of ['"project":"Discipline"', '"thread":"Fix the gate"', '"model":"sonnet"', '"outcome":"first-time"', '"costUsd":0.01', '"session":"cse_1"', '"asks":1'])
    assert.ok(why.includes(s), s);
});
test("a row whose facts match clears it, by db_write or ArtifactData", () => {
  assert.equal(run([...base, ...write(row())]).permissionDecision, "allow");
  assert.equal(run([...base, use("ArtifactData", "a", { action: "set", url: PAGE, collection: RUNS, doc_id: "d", data: row() }), res("a", "ok")]).permissionDecision, "allow");
});
test("a self-reported row is held with what differs", () => {
  const r = run([...base, ...write(row({ model: "haiku", outcome: "redo" }))]);
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /model, outcome differ/);
  assert.match(run([...base, ...write(row({ costUsd: 5 }))]).permissionDecisionReason, /costUsd/);
  assert.match(run([...base, ...write(row({ job: "chores" }))]).permissionDecisionReason, /job/);
});
test("a write that errored, a delete, or another page or collection does not count", () => {
  assert.equal(run([...base, use("mcp__claude-artifacts__db_write", "a", { slug: "CHZxPikx482p3JehJTR2uC", ops: [{ op: "set", path: `${RUNS}/d`, data: row() }] }), res("a", "refused", true)]).permissionDecision, "deny");
  assert.equal(run([...base, use("mcp__claude-artifacts__db_write", "a", { slug: "CHZxPikx482p3JehJTR2uC", ops: [{ op: "delete", path: `${RUNS}/d` }] }), res("a", "ok")]).permissionDecision, "deny");
  assert.equal(run([...base, use("mcp__claude-artifacts__db_write", "a", { slug: "other", ops: [{ op: "set", path: `${RUNS}/d`, data: row() }] }), res("a", "ok")]).permissionDecision, "deny");
  assert.equal(run([...base, use("ArtifactData", "a", { action: "set", url: PAGE, collection: "cards", doc_id: "d", data: row() }), res("a", "ok")]).permissionDecision, "deny");
});
test("after two holds the resolve goes through, so a thread is never stuck", () => {
  const held = run(base).permissionDecisionReason;
  const hold = (id) => [use("mcp__hearthbot__set_thread_resolved", id, { resolved: true }), res(id, held, true)];
  assert.equal(run([...base, ...hold("r1")]).permissionDecision, "deny");
  assert.equal(run([...base, ...hold("r1"), ...hold("r2")]).permissionDecision, "allow");
});
test("unresolving, no assistant turns and unreadable input pass", () => {
  assert.equal(run(base, false).permissionDecision, "allow");
  assert.equal(run([ctx]).permissionDecision, "allow");
  assert.equal(execFileSync(process.execPath, [gate], { input: "not json", encoding: "utf8" }).trim(), "");
});

test("facts: model path, cost with subagents, a rename, PRs opened and the operator's messages", () => {
  const p = file([ctx, turn("claude-sonnet-5-5"), turn("claude-sonnet-5-5"), turn("claude-opus-5-5"),
    use("mcp__hearthbot__rename_thread", "rn", { title: "Fix the routing gate" }),
    use("Bash", "pr", { command: "gh api repos/MrJarrad/discipline/pulls -X POST -f title=x -f head=b -f base=main" }), res("pr", '{"html_url": "https://github.com/MrJarrad/discipline/pull/330"}'),
    use("Bash", "pv", { command: "gh api repos/MrJarrad/discipline/pulls/12" }), res("pv", '{"html_url": "https://github.com/MrJarrad/discipline/pull/12"}'),
    { type: "user", message: { role: "user", content: '<thread ts="cmsg_T1"><message from="human" trust="principal" id="cmsg_B">again</message><message from="sibling" trust="relay" id="cmsg_C">x</message></thread>' } }]);
  const sub = join(dir, p.split("/").pop().replace(".jsonl", ""), "subagents");
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(sub, "a.jsonl"), JSON.stringify(turn("claude-haiku-5-5", { input_tokens: 1e6, output_tokens: 0 })) + "\n");
  const f = transcriptFacts(p);
  assert.deepEqual(f.models, ["sonnet", "opus"]);
  assert.equal(f.model, "opus");
  assert.equal(f.thread, "Fix the routing gate");
  assert.equal(f.project, "Discipline");
  assert.equal(f.asks, 2);
  assert.deepEqual(f.prs, [{ repo: "MrJarrad/discipline", number: 330 }]);
  assert.equal(f.costUsd, Math.round((0.012 * 2 + 0.024 + 0.1) * 100) / 100);
});
test("cost: cache writes by duration and reads at each model's rate", () => {
  const u = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 2e6, cache_creation: { ephemeral_1h_input_tokens: 1e6, ephemeral_5m_input_tokens: 1e6 }, cache_read_input_tokens: 1e6 };
  assert.equal(costOf("claude-opus-5-5", u), 5 + 8 + 0.2);
  assert.equal(costOf("<synthetic>", u), 0);
});
test("outcome: a move up is escalated, a merge: no is a redo, an unread PR is unknown, else first time", () => {
  assert.deepEqual(outcomeOf({ models: ["sonnet", "opus"] }, { nos: 1, unread: 0 }), { outcome: "escalated", movedTo: "opus" });
  assert.deepEqual(outcomeOf({ models: ["opus", "sonnet"] }, { nos: 1, unread: 1 }), { outcome: "redo", movedTo: "" });
  assert.deepEqual(outcomeOf({ models: ["sonnet"] }, { nos: 0, unread: 1 }), { outcome: "unknown", movedTo: "" });
  assert.deepEqual(outcomeOf({ models: ["sonnet"] }, { nos: 0, unread: 0 }), { outcome: "first-time", movedTo: "" });
});
test("a PR counts as opened by gh pr create or a pulls POST, never by a GET listing", () => {
  assert.ok(opensPr("gh pr create --draft --title x --body y"));
  assert.ok(opensPr("gh api repos/o/r/pulls -X POST -f title=x"));
  assert.ok(opensPr("gh api repos/o/r/pulls -f head=b -f base=main"));
  assert.ok(opensPr("cd x && gh api repos/o/r/pulls --method=POST -f title=x"));
  assert.ok(!opensPr("gh api repos/o/r/pulls -X GET -f head=o:b"));
  assert.ok(!opensPr("gh api repos/o/r/pulls --method GET -f head=o:b"));
  assert.ok(!opensPr("gh api repos/o/r/pulls/5/comments -X POST -f body=x"));
  assert.ok(!opensPr("gh api repos/o/r/pulls?head=o:b"));
  assert.ok(opensPr("gh api repos/o/r/pulls \\\n  -X POST \\\n  -f head=b"), "line continuations");
  assert.ok(opensPr('gh api repos/o/r/pulls -f title=x -f body="line1\nline2; -X GET" -f head=b'), "a multi-line quoted body");
  assert.ok(opensPr("gh api repos/o/r/pulls -f title='a; b' -X POST -f head=b"), "a quoted semicolon");
});
test("review verdicts on the thread's PRs are read as the merge gate reads them", () => {
  const head = "a".repeat(40);
  const post = (v) => ({ body: `## Review — round 1 of 2, tier FULL, head ${head}\n\n1 red.\n\nmerge: ${v}` });
  const gh = (args) => JSON.stringify(args[1].includes("/issues/") ? [post("no"), { body: "merge: no" }] : [post("yes"), { body: "> merge: no" }]);
  assert.deepEqual(reviewNos([{ repo: "o/r", number: 1 }], gh), { nos: 1, unread: 0 });
  assert.deepEqual(reviewNos([{ repo: "o/r", number: 1 }], () => { throw new Error("offline"); }), { nos: 0, unread: 1 });
});
test("project names are normalised to the six projects", () => {
  assert.equal(projectName("portfolio"), "Portfolio");
  assert.equal(projectName(" canvas "), "Canvas");
  assert.equal(projectName("Elsewhere"), "Elsewhere");
});
test("hooks.json runs the gate on set_thread_resolved, and the reference names the same page", () => {
  const hooks = JSON.parse(readFileSync(join(here, "..", "hooks.json"), "utf8")).hooks.PreToolUse;
  assert.ok(hooks.some((h) => h.matcher === "mcp__hearthbot__set_thread_resolved" && h.hooks.some((x) => x.command.includes("routing-log-gate.mjs"))));
  const ref = readFileSync(join(here, "..", "..", "skills", "model-routing", "references", "OUTCOME-LOG.md"), "utf8");
  assert.ok(ref.includes(PAGE) && ref.includes(RUNS));
});
