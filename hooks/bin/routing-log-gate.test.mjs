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
import { changesLook, transcriptFacts, costOf, outcomeOf, prFacts, jobOf, prRefs, postLinks, isUiFile, clearedOf, tracedTo, projectName, LIMIT, DEADLINE } from "../scripts/lib/routing-facts.mjs";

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
const run = (lines, resolved = true, extra = {}) => {
  const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_name: "mcp__hearthbot__set_thread_resolved", tool_input: { resolved }, transcript_path: file(lines), ...extra }), encoding: "utf8", env: { ...process.env, DISCIPLINE_NOW_MS: String(NOW), CLAUDE_CODE_REMOTE_SESSION_ID: "cse_1", PATH: "/nonexistent" } });
  return out.trim() ? JSON.parse(out).hookSpecificOutput : { permissionDecision: "allow" };
};
const base = [ctx, turn("claude-sonnet-5-5")]; // 1000 in + 1000 out on sonnet = $0.012
const row = (over = {}) => ({ date: "2026-12-06", project: "Discipline", projectId: "chan_x", thread: "Fix the gate", job: "build", model: "sonnet", outcome: "first-time", movedTo: "", costUsd: 0.01, prs: [], refs: [], follows: [], cleared: [], caught: 0, gates: 0, note: "", ...over });
const write = (data, id = "w") => [use("mcp__claude-artifacts__db_write", id, { slug: "CHZxPikx482p3JehJTR2uC", ops: [{ op: "set", path: `${RUNS}/2026-12-06-cmsg_T1`, data }] }), res(id, "ok")];

test("no row: the resolve is held with the exact row, facts filled in", () => {
  const r = run(base);
  assert.equal(r.permissionDecision, "deny");
  const why = r.permissionDecisionReason;
  assert.ok(why.includes(`${RUNS}/2026-12-06-cmsg_T1`) && why.includes(PAGE));
  for (const s of ['"project":"Discipline"', '"projectId":"chan_x"', '"thread":"Fix the gate"', '"model":"sonnet"', '"outcome":"first-time"', '"costUsd":0.01', '"session":"cse_1"', '"asks":1'])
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
test("a row without the project id is held: the page names each id by its newest project name, so a renamed project never shows twice", () => {
  assert.match(run([...base, ...write(row({ projectId: "" }))]).permissionDecisionReason, /projectId/);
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
  assert.deepEqual(f.prLinks, [{ repo: "MrJarrad/discipline", number: 330 }, { repo: "MrJarrad/discipline", number: 12 }]);
  assert.equal(f.threadId, "cmsg_T1");
  assert.equal(f.costUsd, Math.round((0.012 * 2 + 0.024 + 0.1) * 100) / 100);
});
test("DISC-528: gates count a card answer, a reply to a question (not a look) and a platform prompt, once each", () => {
  const post = (id, text) => use("mcp__hearthbot__post_message", id, { text });
  const his = (id, body = "go") => ({ type: "user", message: { role: "user", content: `<thread ts="cmsg_T1"><message from="human" trust="principal" author="Jarrad" author-id="user_J" id="${id}">${body}</message></thread>` } });
  const card = { type: "user", message: { role: "user", content: '<wake reason="decision-chosen"><thread ts="cmsg_T1"><message trigger="true" from="human" trust="principal" author-id="user_J" sent-at="2026-12-14T16:22:03Z">Chose "A"</message></thread></wake>' } };
  const p = file([ctx, turn("claude-opus-5-5"),
    post("q1", "Release 1.263.0 now?"), his("cmsg_G1"),                     // a go: 1
    his("cmsg_G1"),                                                          // the same message again: no more
    his("cmsg_X", "also, the nav"),                                          // no question waiting: 0
    post("q2", "Preview ready: home. [Open preview](https://x.test/?a=1) Say yes, or what's off?"), his("cmsg_L", "yes"), // a look: 0
    post("s1", "Merged, see [PR](https://github.com/a/b/pull/1?x)"), his("cmsg_Y", "ok"),             // ? only inside a link: 0
    post("s2", "Fixed `f?.x` in the gate."), his("cmsg_Z", "nice"),          // ? only inside code: 0
    post("q3", "Ship the copy as is?"), his("cmsg_G2", "yes"),               // a second answer from the same author: 1
    card, card,                                                              // a card answer, seen twice: 1
    use("mcp__claude-code-remote__update_environment", "env0", { setup_script: "x" }), res("env0", "refused", true), // failed: 0
    use("mcp__claude-code-remote__update_environment", "env", { setup_script: "x" }), res("env", "updated"),         // retried, went through: 1
    use("mcp__hearthbot__connect_device", "dev", { purpose: "run" }), res("dev", "pending_consent"),                 // a device card: 1
    use("mcp__hearthbot__start_remote_control", "rc1", {}), res("rc1", "started"),                                   // no card shown: 0
    use("mcp__hearthbot__start_remote_control", "rc2", {}), res("rc2", "asked")]);                                   // an approval prompt: 1
  const f = transcriptFacts(p);
  assert.equal(f.gates, 6);
  assert.equal(f.asks, 7, "asks counts each of his messages by its own id, never the shared author-id (the context holds one)");
});
test("cost: cache writes by duration and reads at each model's rate", () => {
  const u = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 2e6, cache_creation: { ephemeral_1h_input_tokens: 1e6, ephemeral_5m_input_tokens: 1e6 }, cache_read_input_tokens: 1e6 };
  assert.equal(costOf("claude-opus-5-5", u), 5 + 8 + 0.2);
  assert.equal(costOf("<synthetic>", u), 0);
});
test("outcome: a move up is escalated, two merge: no on one PR is a redo, one is the review working (DISC-498), an unread PR is unknown, else first time", () => {
  assert.deepEqual(outcomeOf({ models: ["sonnet", "opus"] }, { redo: 1, unread: 0 }), { outcome: "escalated", movedTo: "opus" });
  assert.deepEqual(outcomeOf({ models: ["opus", "sonnet"] }, { nos: 1, redo: 1, unread: 1 }), { outcome: "redo", movedTo: "" });
  assert.deepEqual(outcomeOf({ models: ["sonnet"] }, { nos: 1, redo: 0, caught: 1, unread: 0 }), { outcome: "first-time", movedTo: "" }, "one round-1 no that round 2 fixed");
  assert.deepEqual(outcomeOf({ models: ["sonnet"] }, { nos: 2, redo: 0, caught: 2, unread: 0 }), { outcome: "first-time", movedTo: "" }, "one no on each of two PRs");
  assert.deepEqual(outcomeOf({ models: ["sonnet"] }, { nos: 0, unread: 1 }), { outcome: "unknown", movedTo: "" });
  assert.deepEqual(outcomeOf({ models: ["sonnet"] }, { nos: 0, unread: 0 }), { outcome: "first-time", movedTo: "" });
});
test("review verdicts on the thread's PRs are read as the merge gate reads them", () => {
  const head = "a".repeat(40);
  const three = ({ nos, unread, prs }) => ({ nos, unread, prs });
  const post = (v) => ({ body: `## Review — round 1 of 2, tier FULL, head ${head}\n\n1 red.\n\nmerge: ${v}` });
  const gh = (args) => JSON.stringify(args[1].includes("/issues/") ? [post("no"), { body: "merge: no" }] : [post("yes"), { body: "> merge: no" }]);
  const prs = [{ repo: "o/r", number: 1 }, { repo: "o/r", number: 2 }];
  const withBodies = (args) => args[1] === "repos/o/r/pulls/1" ? JSON.stringify({ body: "_Requested by **J** · [project thread](https://claude.ai/code/project/chan_X?thread=cmsg_T1)_" })
    : args[1] === "repos/o/r/pulls/2" ? JSON.stringify({ body: "someone else's PR, thread=cmsg_T10" }) : gh(args);
  assert.deepEqual(three(prFacts(prs, withBodies, "cmsg_T1")), { nos: 1, unread: 0, prs: 1 }, "only the PR carrying this thread's link counts");
  assert.deepEqual(three(prFacts(prs, () => { throw new Error("offline"); }, "cmsg_T1")), { nos: 0, unread: 2, prs: 0 });
  assert.deepEqual(three(prFacts(prs, withBodies, "")), { nos: 0, unread: 2, prs: 0 }, "no thread id: nothing can be claimed");
  assert.deepEqual(three(prFacts([], withBodies, "cmsg_T1")), { nos: 0, unread: 0, prs: 0 });
  const refused = (stdout) => () => { const e = new Error("gh failed"); e.stdout = stdout; throw e; };
  assert.deepEqual(three(prFacts(prs, refused('{"message":"Not Found","status":"404"}'), "cmsg_T1")), { nos: 0, unread: 0, prs: 0 }, "a missing PR is not the thread's");
  assert.deepEqual(three(prFacts(prs, refused('{"message":"GitHub access to this repository is not enabled for this session."}'), "cmsg_T1")), { nos: 0, unread: 0, prs: 0 }, "a PR out of reach is not the thread's");
  assert.deepEqual(three(prFacts(prs, refused('{"message":"Server Error","status":"502"}'), "cmsg_T1")), { nos: 0, unread: 2, prs: 0 }, "a server error is unread");
  assert.deepEqual(three(prFacts(prs, refused('{"message":"API rate limit exceeded for installation.","status":"403"}'), "cmsg_T1")), { nos: 0, unread: 2, prs: 0 }, "a rate-limit 403 is unread");
  const bodyThenLimit = (args) => args[1] === "repos/o/r/pulls/1" ? JSON.stringify({ body: "?thread=cmsg_T1" }) : refused('{"message":"Not Found","status":"404"}')();
  assert.deepEqual(three(prFacts([prs[0]], bodyThenLimit, "cmsg_T1")), { nos: 0, unread: 1, prs: 1 }, "a failure after the PR is claimed is unread");
});
test("redo is two merge: no on one PR; one no on each of two PRs is caught twice (DISC-498)", () => {
  const no = (n) => ({ body: `## Review — round ${n} of 2, tier FULL, head ${String(n).repeat(40)}\n\nred.\n\nmerge: no` });
  const prs = [{ repo: "o/r", number: 1 }, { repo: "o/r", number: 2 }];
  const gh = (noCount) => (args) => {
    const m = args[1].match(/^repos\/o\/r\/(?:pulls|issues)\/(\d)(\/.*)?$/);
    if (!m) return "[]";
    if (!m[2]) return JSON.stringify({ body: "?thread=cmsg_T1" });
    return args[1].includes("/issues/") ? JSON.stringify(Array.from({ length: noCount[m[1]] }, (_, i) => no(i + 1))) : "[]";
  };
  const r = (c) => { const f = prFacts(prs, gh(c), "cmsg_T1"); return { nos: f.nos, redo: f.redo, caught: f.caught }; };
  assert.deepEqual(r({ 1: 1, 2: 0 }), { nos: 1, redo: 0, caught: 1 });
  assert.deepEqual(r({ 1: 1, 2: 1 }), { nos: 2, redo: 0, caught: 2 });
  assert.deepEqual(r({ 1: 2, 2: 0 }), { nos: 2, redo: 1, caught: 0 });
  /* DISC-500: the same verdict on one head, posted as a comment and as a review, is one no; a no on a second head is a second. */
  const both = (heads) => (args) => {
    if (/^repos\/o\/r\/pulls\/1$/.test(args[1])) return JSON.stringify({ body: "?thread=cmsg_T1" });
    const mk = (h) => ({ body: `## Review — round 1 of 2, tier LIGHT, head ${h.repeat(40)}\n\nred.\n\nmerge: no` });
    if (args[1].includes("/issues/1/comments")) return JSON.stringify([mk(heads[0])]);
    if (args[1].includes("/pulls/1/reviews")) return JSON.stringify([mk(heads[1])]);
    return "[]";
  };
  const twice = (heads) => { const f = prFacts([prs[0]], both(heads), "cmsg_T1"); return { nos: f.nos, redo: f.redo, caught: f.caught }; };
  assert.deepEqual(twice(["a", "a"]), { nos: 2, redo: 0, caught: 1 }, "one head, two posts");
  assert.deepEqual(twice(["a", "b"]), { nos: 2, redo: 1, caught: 0 }, "two heads");
});
test("the latest links are read; links past the limit or the deadline are unread", () => {
  const three = ({ nos, unread, prs }) => ({ nos, unread, prs });
  const many = Array.from({ length: LIMIT + 5 }, (_, i) => ({ repo: "o/r", number: 100 + i }));
  const own = (args) => args[1] === `repos/o/r/pulls/${100 + LIMIT + 4}` ? JSON.stringify({ body: "?thread=cmsg_T1" }) : args[1].includes("/pulls/1") && !/\/(reviews|files)/.test(args[1]) ? JSON.stringify({ body: "" }) : "[]";
  assert.deepEqual(three(prFacts(many, own, "cmsg_T1")), { nos: 0, unread: 5, prs: 1 }, "the last link, the thread's own PR, is read");
  let t = 0;
  assert.deepEqual(three(prFacts(many.slice(0, 3), own, "cmsg_T1", () => (t += 2 * DEADLINE))), { nos: 0, unread: 3, prs: 0 }, "every read starts past the deadline");
});
test("PR links: subagents' results count, file and web reads do not, latest last", () => {
  const at = (o, ts) => ({ ...o, timestamp: ts });
  const p = file([ctx, turn("claude-sonnet-5-5"),
    at(use("Read", "rd", { file_path: "queue.md" }), "2026-12-06T10:00:00Z"), at(res("rd", "https://github.com/o/r/pull/1"), "2026-12-06T10:00:01Z"),
    at(use("Bash", "b1", { command: "gh api repos/o/r/pulls/2" }), "2026-12-06T10:00:02Z"), at(res("b1", "https://github.com/o/r/pull/2"), "2026-12-06T10:00:03Z"),
    at(use("Bash", "b2", { command: "x" }), "2026-12-06T10:00:09Z"), at(res("b2", "https://github.com/o/r/pull/3"), "2026-12-06T10:00:10Z")]);
  const sub = join(dirname(p), p.split("/").pop().replace(".jsonl", ""), "subagents");
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(sub, "b.jsonl"), [at(use("Bash", "s1", { command: "gh pr create" }), "2026-12-06T10:00:04Z"), at(res("s1", "https://github.com/o/r/pull/9"), "2026-12-06T10:00:05Z")].map((x) => JSON.stringify(x)).join("\n") + "\n");
  assert.deepEqual(transcriptFacts(p).prLinks.map((x) => x.number), [2, 9, 3]);
});
test("a reviewer's verdicts: links in its results, dated after it started, its last word per PR (DISC-474)", () => {
  const head = "b".repeat(40);
  const body = (v) => `## Review — round 1 of 2, tier FULL, head ${head}\n\nclean.\n\nmerge: ${v}\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_`;
  const at = (o, ts) => ({ ...o, timestamp: ts });
  const p = file([at(ctx, "2026-12-06T10:00:00.000Z"), turn("claude-opus-5-5"),
    at(use("Bash", "l", { command: "gh api repos/o/r/issues/7/comments" }), "2026-12-06T10:00:01Z"), at(res("l", '[{"html_url":"https://github.com/o/r/pull/7#issuecomment-1"}]'), "2026-12-06T10:00:01Z"),
    at(use("Bash", "a", { command: "gh pr comment 8 -F v.md" }), "2026-12-06T10:00:02Z"), at(res("a", "https://github.com/o/r/pull/8#issuecomment-2"), "2026-12-06T10:00:03Z"),
    at(use("Bash", "b", { command: "x" }), "2026-12-06T10:00:04Z"), at(res("b", '{"id":3,"html_url":"https://github.com/o/r/pull/8#pullrequestreview-3"}'), "2026-12-06T10:00:05Z")]);
  const f = transcriptFacts(p);
  assert.deepEqual(f.posts.map((x) => `${x.number}:${x.kind}:${x.id}`), ["8:issuecomment:2", "8:pullrequestreview:3"], "a list is never counted");
  assert.equal(f.startedAt, "2026-12-06T10:00:00.000Z");
  const gh = { "repos/o/r/issues/comments/2": { created_at: "2026-12-06T10:00:03Z", body: body("no") }, "repos/o/r/pulls/8/reviews/3": { submitted_at: "2026-12-06T10:00:05Z", body: body("yes") },
    "repos/o/r/issues/comments/9": { created_at: "2026-12-05T09:00:00Z", body: body("yes") }, "repos/o/r/issues/comments/10": { created_at: "2026-12-06T11:00:00Z", body: "Fixed in abc." } };
  const api = (path) => { if (!gh[path]) throw new Error("404"); return gh[path]; };
  assert.deepEqual(clearedOf(f.posts, api, f.startedAt), { cleared: ["o/r#8"], unread: 0 }, "8 ended yes");
  assert.deepEqual(clearedOf([{ repo: "o/r", number: 5, kind: "issuecomment", id: "9" }, { repo: "o/r", number: 6, kind: "issuecomment", id: "10" }], api, f.startedAt),
    { cleared: [], unread: 0 }, "a round-1 verdict read later is not this thread's; a comment that is no verdict clears nothing");
  assert.deepEqual(clearedOf(f.posts, api, f.startedAt, ["o/r#8"]), { cleared: [], unread: 0 }, "its own PR is never an independent review");
  assert.deepEqual(clearedOf([{ repo: "o/r", number: 4, kind: "issuecomment", id: "404" }], api, f.startedAt), { cleared: [], unread: 1 }, "an unreadable verdict is unread");
});
test("a fix traces to the PR that wrote the lines it changes", () => {
  const gh = {
    "repos/o/r/commits?path=src%2Fheader.tsx&sha=base1&per_page=4": [{ sha: "c2" }, { sha: "c1" }],
    "repos/o/r/commits/c2": { files: [{ filename: "src/header.tsx", patch: "@@\n+  const unrelated = 1;" }] },
    "repos/o/r/commits/c1": { files: [{ filename: "src/header.tsx", patch: "@@\n+  if (hovered) return null;\n+  }" }] },
    "repos/o/r/commits/c1/pulls": [{ number: 788, merged_at: null }, { number: 789, merged_at: "2026-12-01T00:00:00Z" }],
  };
  const api = (path) => { if (!gh[path]) throw new Error(`unexpected ${path}`); return gh[path]; };
  const files = [{ filename: "src/header.tsx", patch: "@@\n-  if (hovered) return null;\n-  }\n+  if (hovered) return <Bar/>;" }, { filename: "src/new.tsx", patch: "@@\n+export const x = 1;" }];
  assert.deepEqual(tracedTo("o/r", "base1", files, api), ["o/r#789"], "the commit that added the removed line gives its merged PR; a short line like } is ignored");
  assert.deepEqual(tracedTo("o/r", "", files, api), [], "no base, no trace");
  assert.deepEqual(tracedTo("o/r", "base1", [{ filename: ".claude-plugin/plugin.json", patch: '@@\n-  "version": "1.248.0",' }, { filename: "CHANGED.txt", patch: "@@\n-1.248.0 — x" }], api), [],
    "version and changelog lines are never traced (the api would throw on any read)");
  assert.deepEqual(tracedTo("o/r", "base1", files, () => { throw Object.assign(new Error("deadline"), { deadline: true }); }), [], "a deadline stops the trace");
});
test("PR facts: the PRs a body names, UI files, and the job word", () => {
  assert.deepEqual(prRefs("Header vanished after #789. See MrJarrad/jhd-vault#2386 and https://github.com/o/r/pull/5; DISC-474, thread=cmsg_X", "o/p").sort(),
    ["MrJarrad/jhd-vault#2386", "o/p#789", "o/r#5"]);
  const uiPaths = ["src/components/Header.tsx", "app/globals.css", "src/lib/motion.ts", "tailwind.config.ts", "src/styles/tokens.json", "src/design-tokens.ts",
    "src/theme/index.ts", "src/styles/theme.ts", "themes/dark.json", "Capture/Theme.swift", "src/theme.ts", "src/lib/theme-colors.ts", "theme.config.ts", "src/app/api-docs/page.tsx", "src/styles/tokens.ts", "src/tokens/colors.ts", "tokens/colors.json", "src/transitions/fade.ts", "src/lib/page-transitions.ts",
    "Capture/Views/Toolbar.swift", "Capture/RecordView.swift", "meta/page.html", "app/auth/login/page.tsx", "src/components/auth/LoginForm.tsx",
    "src/styles/auth.css", "src/components/auth-modal.tsx", "app/session/[id]/page.tsx", "src/components/db/Table.tsx", "src/components/pull-to-refresh.tsx"];
  const notUi = ["hooks/bin/gate.mjs", "src/lib/fetch.ts", "README.md", "skills/motion/SKILL.md", "app/api/og/route.tsx", "src/components/Header.test.tsx",
    "hooks/fixtures/page.html", "Capture/Recorder.swift", "src/auth/tokens.ts", "lib/token-refresh.ts", "db/transitions/backfill.ts", "src/lib/jwt-tokens.ts",
    "transitions/db-migration.ts", "src/server/session-token.ts", "src/lib/access-token.ts", "src/lib/csrf-token.ts", "src/api/tokens.ts",
    "server/state-transitions.ts", "src/lexer/tokens.ts", "db/migrations/004_add_theme.sql", "src/db/themes.ts", "src/api/theme.ts", "src/ui/tokenizer.ts", "supabase/migrations/20261201_user_theme.sql", "src/db/themes/seed.ts", "server/themes/store.ts"];
  for (const f of uiPaths) assert.ok(isUiFile(f), f);
  for (const f of notUi) assert.ok(!isUiFile(f), f);
  assert.deepEqual(postLinks('[{"html_url":"https://github.com/o/r/pull/1#issuecomment-1"}]'), []);
  const gh = (files) => (args) => args[1] === "repos/o/r/pulls/1" ? JSON.stringify({ body: "?thread=cmsg_T1 fixes the header from #789" })
    : args[1].includes("/files") ? JSON.stringify(files.map((filename) => ({ filename }))) : "[]";
  const ui = prFacts([{ repo: "o/r", number: 1 }], gh(["src/components/Header.tsx"]), "cmsg_T1");
  assert.deepEqual({ own: ui.own, refs: ui.refs, ui: ui.ui, cleared: ui.cleared }, { own: ["o/r#1"], refs: ["o/r#789"], ui: true, cleared: [] });
  assert.equal(prFacts([{ repo: "o/r", number: 1 }], gh(["src/lib/x.ts"]), "cmsg_T1").ui, false);
  assert.equal(jobOf("build", ui), "design-build");
  assert.equal(jobOf("fix", ui), "design-build");
  assert.equal(jobOf("copy", ui), "copy", "only a build or fix is re-worded");
  assert.equal(jobOf("fix", { ui: false }), "fix");
});
test("a comment-only sweep of UI files is build, not design-build (DISC-499)", () => {
  const f = (filename, patch) => ({ filename, patch });
  const comments = "@@ -1,4 +1,4 @@\n // old note\n-// the header is sticky\n+// the header stays pinned\n-/** Props */\n+{/* nav */}\n+\n-<!-- x -->";
  assert.equal(changesLook(f("src/components/Header.tsx", comments)), false, "only comment and blank lines changed");
  assert.equal(changesLook(f("src/components/Header.tsx", comments + "\n-  padding: 4px;")), true, "one code line makes it a look change");
  assert.equal(changesLook(f("src/components/Header.tsx", "@@\n-const x = 1; // note\n+const x = 2; // note")), true, "a trailing comment on code is code");
  assert.equal(changesLook(f("src/components/Header.tsx", undefined)), true, "no patch to read still counts");
  for (const code of ["+* { box-sizing: border-box; }", "+*,", "+*::before { margin: 0 }", "-/* x */ color: red;", "+/* x */ color: blue;", "+{/* nav */}<Nav />",
    "+<!-- x --><div class=\"y\">", "+*/ .a { color: red }", "+* + *,", "+* > .a,", "+  * b", "+  * 2)", "+ * a */ .x { }", "+  *[Symbol.iterator]() {", "+--- x", "-  --brand: red;"])
    assert.equal(changesLook(f("src/components/Header.tsx", `@@\n${code}`)), true, `code, not a comment: ${code}`);
  for (const note of ["+/* a */", "+{/* a */}", "+<!-- a -->", "+/** one line */", "+// ---", "-"])
    assert.equal(changesLook(f("src/components/Header.tsx", `@@\n${note}`)), false, `comment: ${note}`);
  for (const code of ["+{/* eyebrow */ heading}", "+/* open", "+ * a JSDoc middle line", "+ */", "+/* a */ /* b */", "+{/* a */ x}"])
    assert.equal(changesLook(f("a.tsx", `@@\n${code}\n+<Hero />`)), true, `read alone, never across lines: ${code}`);
  assert.equal(changesLook(f("a.tsx", "@@\n+/**\n+ * Props\n+ */")), true, "a multi-line block is code: that sweep stays a design-build (safe side)");
  assert.equal(changesLook(f("a.tsx", "@@\n+{/* nav */ }")), false, "a spaced JSX closer, whole line");
  for (const file of ["a.css", "a.html", "a.vue", "a.svelte", "a.astro"]) assert.equal(changesLook(f(file, "@@\n+// tweak")), true, `// is not a comment in ${file}`);
  assert.equal(changesLook(f("a.scss", "@@\n+// tweak")), false, "// is a comment in scss");
  assert.equal(changesLook(f("src/lib/x.ts", "@@\n-a\n+b")), false, "not a UI file");
  const gh = (patch) => (args) => args[1] === "repos/o/r/pulls/1" ? JSON.stringify({ body: "?thread=cmsg_T1" })
    : args[1].includes("/files") ? JSON.stringify([{ filename: "src/components/Header.tsx", patch }]) : "[]";
  assert.equal(prFacts([{ repo: "o/r", number: 1 }], gh("@@\n-// a\n+// b"), "cmsg_T1").ui, false);
  assert.equal(jobOf("build", { ui: false }), "build");
  assert.equal(prFacts([{ repo: "o/r", number: 1 }], gh("@@\n-// a\n+color: red;"), "cmsg_T1").ui, true);
});
test("verdicts are read before any trace, so tracing never crowds them out", () => {
  const order = [];
  const gh = (args) => { order.push(args[1]); return args[1] === "repos/o/r/pulls/1" ? JSON.stringify({ body: "?thread=cmsg_T1", base: { sha: "b" } })
    : args[1].includes("/files") ? JSON.stringify([{ filename: "a.ts", patch: "@@\n-const old = 1;" }]) : args[1].includes("/comments/7") ? JSON.stringify({ created_at: "2026-12-07T00:00:00Z", body: "" }) : "[]"; };
  prFacts([{ repo: "o/r", number: 1 }], gh, "cmsg_T1", Date.now, { posts: [{ repo: "o/r", number: 2, kind: "issuecomment", id: "7" }], startedAt: "2026-12-06T00:00:00Z" });
  assert.ok(order.indexOf("repos/o/r/issues/comments/7") < order.findIndex((x) => x.startsWith("repos/o/r/commits")), order.join(" "));
});
test("a follows that differs never holds the row", () => {
  assert.equal(run([...base, ...write(row({ follows: ["o/r#1"] }))]).permissionDecision, "allow");
});
test("no GitHub read starts after the deadline", () => {
  let t = 0, calls = 0;
  const slow = (args) => { calls += 1; t += DEADLINE / 2 + 1; return args[1] === "repos/o/r/pulls/1" ? JSON.stringify({ body: "?thread=cmsg_T1" }) : "[]"; };
  const r = prFacts([{ repo: "o/r", number: 1 }], slow, "cmsg_T1", () => t);
  assert.equal(calls, 2, "the third read would start past the deadline");
  assert.equal(r.unread, 1);
});
test("the gate holds a build or fix row on UI files until it says design-build", () => {
  const gh = join(dir, "bin");
  mkdirSync(gh, { recursive: true });
  writeFileSync(join(gh, "gh"), `#!/bin/sh
case "$2" in
  repos/o/r/pulls/4) echo '{"body":"?thread=cmsg_T1"}';;
  repos/o/r/pulls/4/files*) echo '[{"filename":"src/components/Nav.tsx"}]';;
  *) echo '[]';;
esac
`, { mode: 0o755 });
  const lines = [...base, use("Bash", "pr", { command: "x" }), res("pr", '{"html_url": "https://github.com/o/r/pull/4"}')];
  const go = (extra) => {
    const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ tool_name: "mcp__hearthbot__set_thread_resolved", tool_input: { resolved: true }, transcript_path: file([...lines, ...extra]) }), encoding: "utf8", env: { ...process.env, DISCIPLINE_NOW_MS: String(NOW), CLAUDE_CODE_REMOTE_SESSION_ID: "cse_1", PATH: gh } });
    return out.trim() ? JSON.parse(out).hookSpecificOutput : { permissionDecision: "allow" };
  };
  const held = go([]);
  assert.match(held.permissionDecisionReason, /"prs":\["o\/r#4"\]/);
  assert.match(held.permissionDecisionReason, /a build or fix is design-build/);
  const r = go(write(row({ job: "build", prs: ["o/r#4"] })));
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /job \(its pull requests change UI files, so a build is design-build\)/);
  assert.equal(go(write(row({ job: "design-build", prs: ["o/r#4"] }))).permissionDecision, "allow");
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

test("DISC-482: with no assistant turns on disk the model comes from the hook input, not a silent pass", () => {
  assert.equal(run([ctx]).permissionDecision, "allow");
  const r = run([ctx], true, { model: "claude-opus-5-5[1m]" });
  assert.equal(r.permissionDecision, "deny");
  assert.ok(r.permissionDecisionReason.includes('"model":"opus"'));
  assert.ok(run([ctx], true, { model: { id: "claude-sonnet-5-5", display_name: "Sonnet 5.5" } }).permissionDecisionReason.includes('"model":"sonnet"'), "an object form {id, display_name} reads too");
  assert.equal(run([ctx, turn("claude-sonnet-5-5")], true, { model: "claude-opus-5-5" }).permissionDecisionReason.includes('"model":"sonnet"'), true, "the transcript still wins when it has the turns");
});
