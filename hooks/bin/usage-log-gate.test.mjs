import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { usageFacts, registeredHooks, names } from "../scripts/lib/usage-facts.mjs";
import { mismatch, scan, PAGE_UUID, ROWS } from "./usage-log-gate.mjs";

const gate = fileURLToPath(new URL("./usage-log-gate.mjs", import.meta.url));
const hooksJson = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
const SESSION = "11111111-2222-3333-4444-555555555555";
const THREAD = "cmsg_01TESTTHREAD";

const ctx = `Project: "Portfolio" (id: \`chan_x\`)\nThread title: "Fix Safari export button"\n<thread ts="${THREAD}">` +
  `<message trigger="true" from="human" trust="principal" author="J" id="cmsg_A" sent-at="2026-12-07T08:00:00Z">the export button does nothing on Safari, can&#39;t you look?</message>` +
  `<message from="human" trust="peer" id="cmsg_P">not him</message></thread>`;
const use = (id, name, input) => ({ type: "assistant", timestamp: "2026-12-07T08:01:00Z", message: { id: `m_${id}`, model: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "tool_use", id, name, input }] } });
const result = (id, content, is_error = false) => ({ type: "user", timestamp: "2026-12-07T08:01:01Z", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });

function transcript(extra = []) {
  const d = mkdtempSync(join(tmpdir(), "usage-"));
  const events = [
    { type: "attachment", attachment: { type: "skill_listing", names: ["discipline:routing", "discipline:diagnosing-bugs", "design:x"], content: "- discipline:routing: who handles it\n- discipline:diagnosing-bugs: bugs\n- design:x: y" } },
    { type: "attachment", attachment: { type: "output_style_instructions", style: { name: "discipline:Discipline", prompt: "x".repeat(400) } } },
    { type: "user", timestamp: "2026-12-07T08:00:00Z", message: { content: ctx } },
    { type: "assistant", message: { id: "m0", model: "claude-sonnet-5-5", usage: { input_tokens: 2, cache_creation_input_tokens: 40000, cache_read_input_tokens: 0, output_tokens: 1 }, content: [{ type: "text", text: "ok" }] } },
    use("t1", "Skill", { skill: "discipline:routing" }), result("t1", "routing skill body ".repeat(20)),
    use("t2", "Bash", { command: "cd /home/user/wt/x && git commit -m wip" }), result("t2", "PreToolUse:Bash hook error: commit-gate: typecheck first", true),
    use("t3", "Bash", { command: "npm run typecheck" }), result("t3", "ok"),
    use("t4", "Edit", { file_path: "/home/user/wt/x-1/app/export/page.tsx" }), result("t4", "ok"),
    use("t5", "mcp__hearthbot__post_message", { text: "done" }), result("t5", "ok"),
    ...extra,
  ];
  const path = join(d, `${SESSION}.jsonl`);
  writeFileSync(path, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  return { d, path };
}
const run = (hook, toolUseId, outcome, event = "PreToolUse") => ({ t: /ToolUse$/.test(event) ? "2026-12-07T08:01:00Z" : "2026-12-07T07:59:59Z", hook, event, tool: "", toolUseId, session: SESSION, outcome, ms: 5 });
const fullLog = () => [
  ...["t2", "t3"].flatMap((id) => ["commit-gate", "stash-gate", "cloud-upload-gate", "vault-push-gate", "agent-dispatch-gate", "merge-review-gate", "card-gate-merge", "ui-skill-gate"].map((h) => run(h, id, h === "commit-gate" && id === "t2" ? "block" : "pass"))),
  ...["t2", "t3"].flatMap((id) => [run("system-install-record", id, "pass"), run("system-install-record", id, "pass", "PostToolUse")]),
  run("ui-skill-gate", "t4", "pass"), run("system-source-gate", "t4", "pass"), run("typecheck-marker", "t4", "pass", "PostToolUse"),
  run("preview-link-gate", "t5", "pass"), run("unready-ask-gate", "t5", "pass"), run("open-asks", "t5", "pass", "PostToolUse"),
  run("plugin-freshness", "", "pass", "SessionStart"), run("plugin-freshness", "", "pass", "UserPromptSubmit"), run("open-asks", "", "pass", "UserPromptSubmit"),
  run("board-missing", "", "pass", "UserPromptSubmit"), run("plan-stop", "", "pass", "Stop"), run("board-stop", "", "pass", "Stop"), run("open-asks", "", "pass", "Stop"),
];

test("hooks.json's hooks are all read, with their event and matcher", () => {
  const names = registeredHooks(hooksJson).map((h) => h.name);
  for (const n of ["commit-gate", "usage-log-gate", "open-asks wake", "open-asks stop", "open-asks posted", "plugin-freshness start", "plan-stop"]) assert.ok(names.includes(n), n);
});

test("plugin load, skills, his words, the work and the context cost come from the transcript", () => {
  const { path } = transcript();
  const f = usageFacts(path, { hooksJson, hookLog: fullLog() });
  assert.equal(f.session, SESSION);
  assert.deepEqual(f.plugin, { loaded: true, version: "", skillsOffered: 2 });
  assert.deepEqual(f.skills, [{ skill: "routing", loaded: true, by: "thread", how: "own" }]);
  assert.deepEqual(f.asks.map((a) => [a.id, a.text]), [["cmsg_A", "the export button does nothing on Safari, can't you look?"]]);
  assert.equal(f.work.tools.Bash, 2);
  assert.deepEqual(f.work.files, ["app/export/page.tsx"]);
  assert.equal(f.work.commands["git commit"], 1);
  assert.equal(f.context.startTokens, 40002);
  assert.equal(f.context.style, 100);
  assert.ok(f.context.listing > 0 && f.context.skillsLoaded > 0);
});

test("a hook that ran for every call it should have seen has no misses; a call with no run line is a miss", () => {
  const { path } = transcript();
  const full = usageFacts(path, { hooksJson, hookLog: fullLog() });
  assert.equal(full.hooksLogged, true);
  for (const [name, h] of Object.entries(full.hooks)) assert.equal(h.missed, 0, name);
  assert.deepEqual([full.hooks["commit-gate"].expected, full.hooks["commit-gate"].ran, full.hooks["commit-gate"].blocked], [2, 2, 1]);
  const gap = usageFacts(path, { hooksJson, hookLog: fullLog().filter((r) => !(r.hook === "unready-ask-gate") && !(r.hook === "plan-stop")) });
  assert.equal(gap.hooks["unready-ask-gate"].missed, 1);
  assert.equal(gap.hooks["plan-stop"].missed, 0, "a one-prompt thread: its only turn is still going");
  const late = { type: "user", timestamp: "2026-12-07T08:05:00Z", message: { content: "next ask" } };
  const two = transcript([late]).path;
  assert.equal(usageFacts(two, { hooksJson, hookLog: fullLog().filter((r) => r.hook !== "plan-stop") }).hooks["plan-stop"].missed, 1, "the first turn ended with no Stop run");
});

test("with no run lines at all, nothing is called a miss: the thread predates the log", () => {
  const { path } = transcript();
  const f = usageFacts(path, { hooksJson, hookLog: [] });
  assert.equal(f.hooksLogged, false);
  assert.ok(Object.values(f.hooks).every((h) => h.missed === 0));
});

test("a block is acted on when the thread did something else first, even if the same call then went through", () => {
  const { path } = transcript([use("t6", "Bash", { command: "cd /home/user/wt/x && git commit -m wip" }), result("t6", "ok")]);
  assert.equal(usageFacts(path, { hooksJson, hookLog: fullLog() }).blocks[0].next, "changed");
});

test("a block followed at once by the same call is a retry with nothing done in between", () => {
  const { path } = transcript([use("t7", "mcp__hearthbot__post_message", { text: "done" }), result("t7", "ok")]);
  const log = [...fullLog().filter((r) => !(r.hook === "unready-ask-gate")), run("unready-ask-gate", "t5", "block"), run("unready-ask-gate", "t7", "pass")];
  const b = usageFacts(path, { hooksJson, hookLog: log }).blocks.find((x) => x.hook === "unready-ask-gate");
  assert.equal(b.next, "retried-at-once");
});

const resolveInput = (path) => JSON.stringify({ tool_name: "mcp__hearthbot__set_thread_resolved", tool_input: { resolved: true }, transcript_path: path, session_id: SESSION });
const hold = (path, log) => spawnSync(process.execPath, [gate], { input: resolveInput(path), encoding: "utf8", env: { ...process.env, DISCIPLINE_HOOK_LOG: log, DISCIPLINE_NOW_MS: String(Date.parse("2026-12-07T09:00:00Z")) } });

test("a resolve with no row is held with the exact row to write, then passes once that row is written", () => {
  const { d, path } = transcript();
  const log = join(d, "runs.jsonl");
  writeFileSync(log, fullLog().map((r) => JSON.stringify(r)).join("\n"));
  const r = hold(path, log);
  const why = JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason;
  assert.match(why, /usage-log-gate: no row was written/);
  assert.match(why, new RegExp(`${ROWS}/2026-12-07-${THREAD}`));
  const data = JSON.parse(why.match(/data: (\{.*\})\}\]/)[1]);
  assert.equal(data.project, "Portfolio");
  assert.equal(data.projectId, "chan_x", "the id stays when the project is renamed; the page names each id by its newest row");
  assert.equal(data.thread, "Fix Safari export button");
  assert.equal(data.blocks.length, 1);
  const written = [
    { type: "assistant", message: { content: [{ type: "tool_use", id: "w1", name: "mcp__claude-artifacts__db_write", input: { slug: PAGE_UUID, ops: [{ op: "set", path: `${ROWS}/2026-12-07-${THREAD}`, data }] } }] } },
    result("w1", "ok"),
  ];
  writeFileSync(path, readFileSync(path, "utf8") + written.map((e) => JSON.stringify(e)).join("\n") + "\n");
  assert.equal(hold(path, log).stdout, "");
});

test("a row that disagrees is named; two holds let the resolve through; unresolving passes", () => {
  const want = { session: "s", skills: [1], blocks: [], plugin: { loaded: true } };
  assert.match(mismatch({ ...want, skills: [] }, want), /skills/);
  assert.equal(mismatch(want, want), "");
  assert.match(mismatch({ ...want, projectId: "" }, { ...want, projectId: "chan_x" }), /projectId/, "a row without the project id would fall back to the name the thread started with");
  const held = (n) => Array.from({ length: n }, (_, i) => [
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: `r${i}`, name: "mcp__hearthbot__set_thread_resolved", input: { resolved: true } }] } }),
    JSON.stringify(result(`r${i}`, "usage-log-gate: no row was written", true)),
  ]).flat();
  assert.equal(scan(held(2)).holds, 2);
  const { path } = transcript();
  writeFileSync(path, readFileSync(path, "utf8") + held(2).join("\n") + "\n");
  assert.equal(hold(path, "/nonexistent").stdout, "");
  const un = spawnSync(process.execPath, [gate], { input: JSON.stringify({ tool_input: { resolved: false }, transcript_path: path }), encoding: "utf8" });
  assert.equal(un.stdout, "");
});

// Review round 1 (#333), R1: calls that could not reach a hook are not misses.
test("the call in flight, a call refused at input validation, PostToolUse after a failed call and calls before the wrapper are not misses", () => {
  const early = { ...use("t0", "Bash", { command: "ls" }), timestamp: "2026-12-07T07:00:00Z" };
  const { path } = transcript([
    use("t8", "Edit", { file_path: "/x" }), result("t8", "String to replace not found", true),
    use("t9", "Bash", { command: "" }), result("t9", "<tool_use_error>InputValidationError: command is required</tool_use_error>", true),
    use("t10", "mcp__hearthbot__set_thread_resolved", { resolved: true }),
  ]);
  const withEarly = readFileSync(path, "utf8").split("\n");
  withEarly.splice(3, 0, JSON.stringify(early), JSON.stringify(result("t0", "ok")));
  writeFileSync(path, withEarly.join("\n"));
  const f = usageFacts(path, { hooksJson, hookLog: [...fullLog(), run("preview-link-gate", "t8", "pass")] });
  assert.equal(f.hooks["typecheck-marker"].missed, 0, "no PostToolUse after a failed Edit");
  assert.equal(f.hooks["commit-gate"].missed, 0, "neither the refused call nor the call before the wrapper");
  assert.equal(f.hooks["usage-log-gate"].missed, 0, "the resolve in flight");
});

// Review round 1 (#333), R2: the gate's own hold is not a block, so the row written after one hold passes at once.
test("through the real wrapper: one hold, the row written as given, then the resolve passes", () => {
  const { d, path } = transcript();
  const log = join(d, "runs.jsonl");
  writeFileSync(log, fullLog().map((r) => JSON.stringify(r)).join("\n") + "\n");
  const wrapper = fileURLToPath(new URL("./run-hook.mjs", import.meta.url));
  const env = { ...process.env, DISCIPLINE_HOOK_LOG: log, DISCIPLINE_NOW_MS: String(Date.parse("2026-12-07T09:00:00Z")) };
  const resolve = (id) => spawnSync(process.execPath, [wrapper, "usage-log-gate.mjs"], { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "mcp__hearthbot__set_thread_resolved", tool_use_id: id, session_id: SESSION, tool_input: { resolved: true }, transcript_path: path }), encoding: "utf8", env });
  const first = resolve("r1");
  const why = JSON.parse(first.stdout).hookSpecificOutput.permissionDecisionReason;
  const data = JSON.parse(why.match(/data: (\{.*\})\}\]/)[1]);
  const more = [
    { type: "assistant", message: { content: [{ type: "tool_use", id: "r1", name: "mcp__hearthbot__set_thread_resolved", input: { resolved: true } }] } },
    result("r1", why, true),
    { type: "assistant", message: { content: [{ type: "tool_use", id: "w1", name: "mcp__claude-artifacts__db_write", input: { slug: PAGE_UUID, ops: [{ op: "set", path: `${ROWS}/x`, data }] } }] } },
    result("w1", "ok"),
  ];
  writeFileSync(path, readFileSync(path, "utf8") + more.map((e) => JSON.stringify(e)).join("\n") + "\n");
  assert.equal(resolve("r2").stdout, "", "passes on the first resolve after the write, not on the hold cap");
});

// Review round 1 (#333), A4: a value set on the command line never reaches the row.
test("a NAME=value prefix is dropped from the commands", () => {
  const { path } = transcript([use("t11", "Bash", { command: "GH_TOKEN=secret123 FOO=1 gh api user" }), result("t11", "ok")]);
  const f = usageFacts(path, { hooksJson, hookLog: [] });
  assert.equal(f.work.commands["gh api"], 1);
  assert.ok(!JSON.stringify(f).includes("secret123"));
});

// Review round 2 (#333), N1: the gate's own run, still going when it works out the row, is not a killed run.
test("a start with no end is killed only when its call has finished", () => {
  const { path } = transcript([use("t10", "mcp__hearthbot__set_thread_resolved", { resolved: true })]);
  const start = (hook, id) => ({ ...run(hook, id, undefined), phase: "start" });
  const log = [...fullLog(), start("usage-log-gate", "t10"), start("routing-log-gate", "t10"), start("commit-gate", "t3")];
  const f = usageFacts(path, { hooksJson, hookLog: log });
  assert.equal(f.hooks["usage-log-gate"].errored, 0, "the resolve in flight");
  assert.equal(f.hooks["routing-log-gate"].errored, 0, "its partner in flight");
  assert.equal(f.hooks["commit-gate"].errored, 1, "a finished call whose run never ended was killed");
});

// Review round 2 (#333), N2, and the extra check's N4 and N5: turn hooks are judged on whole turns since the log began.
test("turn hooks: no false miss for a log begun mid-thread or the turn still going; real misses still show", () => {
  const late = { type: "user", timestamp: "2026-12-07T08:05:00Z", message: { content: "next ask" } };
  const later = { ...use("t20", "Bash", { command: "ls" }), timestamp: "2026-12-07T08:06:00Z" };
  const { path } = transcript([late, later, { ...result("t20", "ok"), timestamp: "2026-12-07T08:06:01Z" }]);
  const midThread = usageFacts(path, { hooksJson, hookLog: [{ ...run("commit-gate", "t20", "pass"), t: "2026-12-07T08:06:00Z" }] });
  assert.equal(midThread.hooks["plugin-freshness start"].expected, 0, "the log began after the thread's first call");
  assert.equal(midThread.hooks["plan-stop"].expected, 0, "the only prompt since is the turn still going");
  assert.equal(midThread.hooks["open-asks wake"].missed, 0, "the prompt came before the log began");
  const silentStart = usageFacts(path, { hooksJson, hookLog: fullLog().filter((r) => r.event !== "SessionStart") });
  assert.equal(silentStart.hooks["plugin-freshness start"].missed, 1, "wrapper live by the first call, yet no SessionStart run");
  const all = usageFacts(path, { hooksJson, hookLog: fullLog() });
  for (const [name, h] of Object.entries(all.hooks)) if (!/ToolUse$/.test(h.event)) assert.equal(h.missed, 0, name);
  assert.equal(all.hooks["plan-stop"].expected, 1, "two prompts, one turn ended");
});

// Review round 2 (#333), N3: no value set, exported, quoted or echoed on the command line reaches the row.
test("only the program and a tool's subcommand are stored", () => {
  const cmds = ["export K1=sek1 && gh api user", "env K2=sek2 npm test", 'K3="sek3 with space" git push', "echo sek4 | wrangler secret put X", "cd /a && K5='sek5' node x.mjs sek6", "A1=Bearer\\ sek7 curl x", 'A2="Bearer "sek8 curl x'];
  const { path } = transcript(cmds.map((command, i) => use(`c${i}`, "Bash", { command })));
  const f = usageFacts(path, { hooksJson, hookLog: fullLog() });
  assert.ok(!/sek\d/.test(JSON.stringify(f)), JSON.stringify(f.work.commands));
  for (const n of ["gh api", "npm test", "git push", "echo", "node"]) assert.ok(JSON.stringify(f.work.commands).includes(`"${n}"`), n);
});

// Last check (#333), A1 and A2: turns are counted from the entries that start one.
test("a compaction starts no turn and a subagent's hand-back does", () => {
  const compact = { type: "user", isCompactSummary: true, timestamp: "2026-12-07T08:02:00Z", message: { content: "This session is being continued..." } };
  const skillBody = { type: "user", isMeta: true, timestamp: "2026-12-07T08:02:00Z", message: { content: "Base directory for this skill: /x" } };
  const one = transcript([compact, skillBody]).path;
  const f1 = usageFacts(one, { hooksJson, hookLog: fullLog().filter((r) => r.event !== "Stop") });
  assert.equal(f1.hooks["plan-stop"].expected, 0, "still one turn, and it is going");
  const handBack = { type: "user", isMeta: true, timestamp: "2026-12-07T08:03:00Z", message: { content: [{ type: "text", text: "Another Claude session sent a message:\n<agent-message>done</agent-message>" }] } };
  const two = transcript([handBack]).path;
  const f2 = usageFacts(two, { hooksJson, hookLog: fullLog().filter((r) => r.event !== "Stop") });
  assert.equal(f2.hooks["plan-stop"].expected, 1, "the first turn ended before the hand-back");
  assert.equal(f2.hooks["plan-stop"].missed, 1, "and no Stop ran");
});

test("a skill he named is asked; one a brief, relay note or hook named is rule; one nobody named is own", () => {
  const prompt = (ts, content) => ({ type: "user", timestamp: ts, message: { content } });
  const { path } = transcript([
    prompt("2026-12-07T09:00:00Z", `<wake><message from="human" trust="principal" id="cmsg_B">use the grilling skill on this first</message></wake>`),
    use("s1", "Skill", { skill: "discipline:grilling" }), result("s1", "body"),
    use("s2", "Skill", { skill: "discipline:quality" }), result("s2", "body"),
    prompt("2026-12-07T09:10:00Z", `<coordinator-relay><cited author="user" name="J">can you run /merge-review on it</cited><note>Load design-craft and check the hover.</note></coordinator-relay>`),
    use("s3", "Skill", { skill: "discipline:merge-review" }), result("s3", "body"),
    use("s4", "Skill", { skill: "discipline:design-craft" }), result("s4", "body"),
    prompt("2026-12-07T09:20:00Z", `<message from="human" trust="principal" id="cmsg_C">the quality of this matters, ship it</message>`),
    use("s5", "Bash", { command: "gh pr merge" }), result("s5", "PreToolUse:Bash hook error: merge-review-gate: run the merge-review skill first", true),
    use("s6", "Skill", { skill: "discipline:merge-review" }), result("s6", "body"),
    use("s7", "Skill", { skill: "discipline:quality" }), result("s7", "body"),
  ]);
  const f = usageFacts(path, { hooksJson, hookLog: fullLog() });
  assert.deepEqual(f.skills.map((s) => [s.skill, s.how]), [["routing", "own"], ["grilling", "asked"], ["quality", "own"], ["merge-review", "asked"],
    ["design-craft", "rule"], ["merge-review", "rule"], ["quality", "own"]]);
});

test("a helper's skill is asked when the turn that dispatched it named it, rule when only its brief did", () => {
  const brief1 = "Review PR 12. Mandatory skills: merge-review, verify-finding.";
  const brief2 = "Check the copy.";
  const { d, path } = transcript([
    { type: "user", timestamp: "2026-12-07T09:00:00Z", message: { content: `<message from="human" trust="principal" id="cmsg_D">get a fresh agent to check the copy with brand-voice</message>` } },
    use("a1", "Agent", { prompt: brief1 }), result("a1", "done"),
    use("a2", "Agent", { prompt: brief2 }), result("a2", "done"),
  ]);
  const sub = join(d, SESSION, "subagents");
  mkdirSync(sub, { recursive: true });
  const helper = (name, brief, skills) => writeFileSync(join(sub, name), [{ type: "user", timestamp: "2026-12-07T09:00:01Z", message: { content: brief } },
    ...skills.flatMap((s, i) => [use(`${name}${i}`, "Skill", { skill: `discipline:${s}` }), result(`${name}${i}`, "body")])].map((e) => JSON.stringify(e)).join("\n") + "\n");
  helper("agent-1.jsonl", brief1, ["merge-review", "qa-acceptance"]);
  helper("agent-2.jsonl", brief2, ["brand-voice"]);
  const f = usageFacts(path, { hooksJson, hookLog: fullLog() });
  assert.deepEqual(f.skills.filter((s) => s.by === "subagent").map((s) => [s.skill, s.how]).sort(), [["brand-voice", "asked"], ["merge-review", "rule"], ["qa-acceptance", "own"]]);
});

test("a one-word skill name counts only when it is plainly the skill", () => {
  assert.equal(names("the motion feels off", "motion"), false);
  assert.equal(names("use the motion skill", "motion"), true);
  assert.equal(names("run /motion", "motion"), true);
  assert.equal(names("load `quality` first", "quality"), true);
  assert.equal(names("premerge-reviewer", "merge-review"), false);
  assert.equal(names("can&#39;t skip merge-review", "merge-review"), true);
});

test("a coordinator relay starts a turn: prompt and Stop hooks are due on it, and his relayed words are asks", () => {
  const relay = (ts, id, words) => ({ type: "user", isMeta: true, timestamp: ts, message: { content: `<relay from="coordinator" session="s" current-time="${ts}">\n<coordinator-relay><cited id="${id}" author="user" name="J" at="${ts}">${words}</cited><note>see above</note></coordinator-relay></relay>` } });
  const { path } = transcript([relay("2026-12-07T09:00:00Z", "cmsg_R1", "this is a bit of a mess"), use("r1", "Skill", { skill: "discipline:design-craft" }), result("r1", "body"),
    relay("2026-12-07T09:10:00Z", "cmsg_R2", "use the motion skill on it"), use("r2", "Skill", { skill: "discipline:motion" }), result("r2", "body")]);
  const f = usageFacts(path, { hooksJson, hookLog: fullLog() });
  assert.equal(f.hooks["plugin-freshness wake"].expected, 3, "his first message and two relays");
  assert.equal(f.hooks["plan-stop"].expected, 2, "every turn but the one still going");
  assert.deepEqual(f.asks.map((a) => a.id), ["cmsg_A", "cmsg_R1", "cmsg_R2"]);
  assert.deepEqual(f.skills.slice(1).map((s) => [s.skill, s.how]), [["design-craft", "own"], ["motion", "asked"]]);
});

test("his words hold until his next message: a wake or hand-back between his ask and the load keeps it asked", () => {
  const { path } = transcript([
    { type: "user", timestamp: "2026-12-07T09:00:00Z", message: { content: `<message from="human" trust="principal" id="cmsg_E">grill me on this with the grilling skill</message>` } },
    { type: "user", isMeta: true, timestamp: "2026-12-07T09:01:00Z", message: { content: [{ type: "text", text: "Another Claude session sent a message:\n<agent-message>done</agent-message>" }] } },
    use("g1", "Skill", { skill: "discipline:grilling" }), result("g1", "body"),
    { type: "user", timestamp: "2026-12-07T09:05:00Z", message: { content: `<message from="human" trust="principal" id="cmsg_F">thanks, next</message>` } },
    use("g2", "Skill", { skill: "discipline:grilling" }), result("g2", "body"),
  ]);
  const f = usageFacts(path, { hooksJson, hookLog: fullLog() });
  assert.deepEqual(f.skills.slice(1).map((s) => [s.skill, s.how]), [["grilling", "asked"], ["grilling", "own"]]);
});

test("a skill another skill's text names is rule", () => {
  const { path } = transcript([
    use("k1", "Skill", { skill: "discipline:merge-review" }), result("k1", "Launching skill: merge-review"),
    { type: "user", isMeta: true, sourceToolUseID: "k1", timestamp: "2026-12-07T08:02:00Z", message: { content: [{ type: "text", text: "Base directory for this skill: /x\nLoad verify-finding for each finding." }] } },
    use("k2", "Skill", { skill: "discipline:verify-finding" }), result("k2", "body"),
  ]);
  const f = usageFacts(path, { hooksJson, hookLog: fullLog() });
  assert.deepEqual(f.skills.slice(1).map((s) => [s.skill, s.how]), [["merge-review", "own"], ["verify-finding", "rule"]]);
});

test("a name inside a path, URL or package is not a name", () => {
  assert.equal(names("see https://example.com/docs/prototype", "prototype"), false);
  assert.equal(names("install @jhd/design-system", "design-system"), false);
  assert.equal(names("skills/design-system/SKILL.md", "design-system"), false);
  assert.equal(names("run /prototype", "prototype"), true);
  assert.equal(names("(/grilling) please", "grilling"), true);
  assert.equal(names("use discipline:design-system", "design-system"), true);
});

// DISC-472: five PreToolUse Bash hooks "missed" together on one call. The call was one Claude Code refused (a blocked sleep), which
// ends in a <tool_use_error> before any hook runs.
test("a call Claude Code refused itself is not a miss, but a call that reached hooks and left no run still is", () => {
  const { path } = transcript([
    use("t30", "Bash", { command: "sleep 25; ls" }), result("t30", "<tool_use_error>Blocked: sleep 25 followed by: ls. To wait, use Monitor.</tool_use_error>", true),
    use("t31", "Bash", { command: "ls" }), result("t31", "ok"),
    use("t32", "Bash", { command: "git status" }), result("t32", "<tool_use_error>Blocked: by a hook</tool_use_error>", true),
    use("t33", "Bash", { command: "gh api x" }), result("t33", "<tool_use_error>Error calling tool: boom</tool_use_error>", true),
  ]);
  const log = [...fullLog(), ...["commit-gate", "stash-gate", "agent-dispatch-gate", "merge-review-gate", "card-gate-merge"].map((h) => run(h, "t32", "block"))];
  const f = usageFacts(path, { hooksJson, hookLog: log });
  for (const h of ["commit-gate", "stash-gate", "agent-dispatch-gate", "merge-review-gate", "card-gate-merge"]) {
    assert.equal(f.hooks[h].missed, 2, `${h}: t31 (reached, no run) and t33 (the tool failed after the hooks)`);
    assert.equal(f.hooks[h].expected, 5, `${h}: t2, t3, t31, t33, and t32 which ran; the refused t30 is out`);
  }
  const noClash = usageFacts(path, { hooksJson, hookLog: [...log, ...["t31", "t33"].flatMap((id) => ["commit-gate", "stash-gate", "agent-dispatch-gate", "merge-review-gate", "card-gate-merge"].map((h) => run(h, id, "pass")))] });
  assert.equal(noClash.hooks["commit-gate"].missed, 0);
});

// DISC-473: hooks load once at thread start, so a hook a later hooks.json added is not due in that thread.
test("only the hooks the thread loaded are expected, from the list logged at its SessionStart", () => {
  const { path } = transcript();
  const loadedAtStart = registeredHooks(hooksJson).filter((h) => h.name !== "preview-link-gate");
  const startLine = { ...run("plugin-freshness", "", "pass", "SessionStart"), phase: "start", registered: loadedAtStart };
  // fullLog's own SessionStart line is dropped: each start logs one start line, and this test supplies it.
  const log = fullLog().filter((r) => r.hook !== "preview-link-gate" && r.event !== "SessionStart");
  const f = usageFacts(path, { hooksJson, hookLog: [startLine, ...log] });
  assert.equal(f.hooks["preview-link-gate"], undefined, "added after this thread's plugin loaded");
  assert.equal(f.hooks["commit-gate"].expected, 2, "a hook that was loaded is still counted");
  const old = usageFacts(path, { hooksJson, hookLog: log });
  assert.equal(old.hooks["preview-link-gate"].missed, 1, "a log with no list falls back to the current hooks.json");
  const lost = usageFacts(path, { hooksJson, hookLog: [startLine, ...log.filter((r) => r.hook !== "commit-gate")] });
  assert.equal(lost.hooks["commit-gate"].missed, 2, "a loaded hook that never ran is still a miss");
});

// Review round 1 (#338), amber: a wake restarts Claude Code, which loads the plugin copy current then, so a thread has one list per start.
test("each call is judged against the latest list logged before it", () => {
  const { path } = transcript();
  const all = registeredHooks(hooksJson);
  const first = { ...run("plugin-freshness", "", "pass", "SessionStart"), phase: "start", t: "2026-12-07T07:59:00Z", registered: all.filter((h) => h.name !== "commit-gate") };
  const second = { ...run("plugin-freshness", "", "pass", "SessionStart"), phase: "start", t: "2026-12-07T08:01:30Z", registered: all };
  const log = fullLog().filter((r) => r.hook !== "commit-gate" && r.event !== "SessionStart");
  const f = usageFacts(path, { hooksJson, hookLog: [first, second, ...log] });
  assert.equal(f.hooks["commit-gate"].expected, 0, "t2 and t3 came before the start that loaded it");
  const later = usageFacts(path, { hooksJson, hookLog: [{ ...first, t: "2026-12-07T07:58:00Z" }, { ...second, t: "2026-12-07T08:00:30Z" }, ...log] });
  assert.equal(later.hooks["commit-gate"].missed, 2, "once a start loaded it, a call with no run is a miss");
  const removed = usageFacts(path, { hooksJson, hookLog: [{ ...first, registered: all }, { ...second, registered: all.filter((h) => h.name !== "commit-gate") }, ...log] });
  assert.equal(removed.hooks["commit-gate"].missed, 2, "t2 and t3 came before the start that dropped it, so they are due");
});

// DISC-497 (14 Dec weekly review): four long threads that began on a copy older than 1.249.0 showed vault-push-gate and
// ui-skill-gate missing thousands of calls. That copy logged no list at its start, so every call before the first start that did
// was judged against that later list, which held hooks the thread had not loaded yet.
test("a call after a start that logged no list is judged by what ran in that span, never by a later start's list", () => {
  const { path } = transcript();
  const all = registeredHooks(hooksJson);
  const old = { ...run("plugin-freshness", "", "pass", "SessionStart"), phase: "start", t: "2026-12-07T07:59:00Z" };
  const updated = { ...run("plugin-freshness", "", "pass", "SessionStart"), phase: "start", t: "2026-12-07T08:01:30Z", registered: all };
  const log = fullLog().filter((r) => r.hook !== "commit-gate" && r.event !== "SessionStart");
  const f = usageFacts(path, { hooksJson, hookLog: [old, updated, ...log] });
  assert.equal(f.hooks["commit-gate"].missed, 0, "t2 and t3 ran on the old copy, which never ran commit-gate, so it was not loaded");
  assert.equal(f.hooks["commit-gate"].expected, 0);
  assert.equal(f.hooks["stash-gate"].expected, 2, "a hook that ran in the old copy's span was loaded there, so its calls are due");
  const partial = usageFacts(path, { hooksJson, hookLog: [old, updated, ...log.filter((r) => !(r.hook === "stash-gate" && r.toolUseId === "t3"))] });
  assert.equal(partial.hooks["stash-gate"].missed, 1, "a loaded hook that skipped a call in that span is still a miss");
});

test("interrupts: a stopped turn shows on the row with who stopped it; none shows as an empty list (DISC-485)", () => {
  const { path } = transcript();
  assert.deepEqual(usageFacts(path, { hooksJson, hookLog: fullLog() }).interrupts, []);
  const log = [...fullLog(), { t: "2026-12-07T08:05:00Z", hook: "interrupt-note", event: "Interrupt", tool: "", toolUseId: "", session: SESSION, phase: "start", source: "user", reason: "stop", via: "terminal" }];
  const f = usageFacts(path, { hooksJson, hookLog: log });
  assert.deepEqual(f.interrupts, [{ at: "2026-12-07T08:05:00Z", source: "user", reason: "stop" }]);
  assert.equal(f.hooks["interrupt-note"].event, "Interrupt");
  assert.equal(f.hooks["interrupt-note"].ran, 1);
  assert.equal(f.hooks["interrupt-note"].missed, 0, "an Interrupt is never due, so it is never a miss");
});
