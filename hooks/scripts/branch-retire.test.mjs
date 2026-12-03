import { test } from "node:test";
import assert from "node:assert/strict";
import { fate, retire } from "./branch-retire.mjs";

const open = (number, headRef, headSha) => ({ number, state: "open", merged: false, headRef, headSha });
const merged = (number) => ({ number, state: "closed", merged: true, headRef: "x", headSha: "x" });

test("the default branch and an open pull request's own branch are kept", async () => {
  assert.equal(fate({ name: "main", sha: "a" }).action, "keep");
  assert.equal(fate({ name: "claude/nav", sha: "a" }, { pulls: [open(7, "claude/nav", "a")] }).action, "keep");
});

test("a preview on the open head is current; one behind it was replaced", () => {
  const pulls = [open(7, "claude/nav", "c3")];
  assert.equal(fate({ name: "preview/nav-3", sha: "c3" }, { pulls }).action, "keep");
  assert.equal(fate({ name: "preview/nav-2", sha: "c2" }, { pulls }).action, "retire");
});

test("a branch a merged pull request holds retires, one closed without merging is a look; one already in main retires", () => {
  assert.equal(fate({ name: "preview/old", sha: "a" }, { pulls: [merged(3)] }).action, "retire");
  assert.equal(fate({ name: "claude/dropped", sha: "a" }, { pulls: [{ ...merged(4), merged: false }] }).action, "look");
  assert.equal(fate({ name: "fix/typo", sha: "a" }, { inDefault: true }).action, "retire");
});

test("unmerged work with no pull request is listed for a look, never retired", () => {
  assert.equal(fate({ name: "spike/idea", sha: "a" }).action, "look");
});

function fakeGh(routes, log = []) {
  return (args) => {
    log.push(args.join(" "));
    if (args[1] === "-X") { if (routes.refuseDelete) throw new Error("HTTP 403"); return ""; }
    const path = args[1].replace(/[?&]per_page=100&page=(\d+)/, (_, p) => (p === "1" ? "" : `#${p}`));
    if (path.includes("#")) return "[]";
    if (!(path in routes)) throw new Error(`no route ${path}`);
    return JSON.stringify(routes[path]);
  };
}
const R = "o/r";
const routes = {
  [`repos/${R}`]: { default_branch: "main" },
  [`repos/${R}/branches`]: [{ name: "main", commit: { sha: "m" } }, { name: "preview/nav-2", commit: { sha: "c2" } }, { name: "preview/nav-3", commit: { sha: "c3" } }, { name: "spike/idea", commit: { sha: "s" } }],
  [`repos/${R}/commits/c2/pulls`]: [{ number: 7, state: "open", head: { ref: "claude/nav", sha: "c3" } }],
  [`repos/${R}/commits/c3/pulls`]: [{ number: 7, state: "open", head: { ref: "claude/nav", sha: "c3" } }],
  [`repos/${R}/commits/s/pulls`]: [],
  [`repos/${R}/compare/main...s`]: { status: "ahead" },
  [`repos/${R}/pulls/7`]: { number: 7, state: "closed", merged_at: "2026-12-01", head: { ref: "claude/nav", sha: "c3" } },
  [`repos/${R}/pulls/7/commits`]: [{ sha: "c2" }, { sha: "c3" }],
};

// The same repo after #7 merged: GitHub now reports it closed wherever it is listed.
const closed7 = { number: 7, state: "closed", merged_at: "2026-12-01", head: { ref: "claude/nav", sha: "c3" } };
const afterMerge = { ...routes, [`repos/${R}/commits/c2/pulls`]: [closed7], [`repos/${R}/commits/c3/pulls`]: [closed7] };

test("a dry run lists and deletes nothing", async () => {
  const log = [];
  const out = await retire({ repo: R, gh: fakeGh(routes, log) });
  assert.deepEqual(out.retire.map((b) => b.name), ["preview/nav-2"]);
  assert.deepEqual(out.look.map((b) => b.name), ["spike/idea"]);
  assert.equal(out.kept, 2);
  assert.ok(!log.some((l) => l.includes("DELETE")));
});

test("--pr after a merge retires every branch carrying that pull request's commits", async () => {
  const log = [];
  const out = await retire({ repo: R, pr: 7, apply: true, gh: fakeGh(afterMerge, log) });
  assert.deepEqual(out.deleted, ["preview/nav-2", "preview/nav-3"]);
  assert.ok(log.includes(`api -X DELETE repos/${R}/git/refs/heads/preview/nav-3`));
});

test("--pr keeps a branch another open pull request still holds", async () => {
  const stacked = { ...afterMerge,
    [`repos/${R}/branches`]: [...routes[`repos/${R}/branches`], { name: "claude/slice-1", commit: { sha: "c2" } }],
    [`repos/${R}/commits/c2/pulls`]: [closed7, { number: 8, state: "open", head: { ref: "claude/slice-1", sha: "c2" } }] };
  const out = await retire({ repo: R, pr: 7, apply: true, gh: fakeGh(stacked) });
  assert.ok(!out.deleted.includes("claude/slice-1"), "the head branch of open #8 survives the merge of #7");
  assert.deepEqual(out.deleted, ["preview/nav-3"], "preview/nav-2 sits on a commit open #8 still carries, so it stays too");
});

test("a protected branch and one named in keepBranches are kept", async () => {
  const keep = { ...routes,
    [`repos/${R}/branches`]: [{ name: "main", commit: { sha: "m" } }, { name: "production", commit: { sha: "p" }, protected: true }, { name: "archive/parked", commit: { sha: "p" } }, { name: "fix/done", commit: { sha: "p" } }],
    [`repos/${R}/commits/p/pulls`]: [],
    [`repos/${R}/compare/main...p`]: { status: "behind" },
    [`repos/${R}/contents/.repo-clean.json?ref=main`]: { content: Buffer.from(JSON.stringify({ keepBranches: ["archive/**"] })).toString("base64") } };
  const out = await retire({ repo: R, gh: fakeGh(keep) });
  assert.deepEqual(out.retire.map((b) => b.name), ["fix/done"]);
  assert.equal(out.kept, 3);
});

test("a refused delete is reported, not thrown", async () => {
  const out = await retire({ repo: R, pr: 7, apply: true, gh: fakeGh({ ...afterMerge, refuseDelete: true }) });
  assert.equal(out.deleted.length, 0);
  assert.equal(out.refused.length, 2);
});
