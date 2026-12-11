// vault-push-gate.mjs: a vault branch is checked for list drift at push (DISC-475), against a fresh origin/main.
// Run: node --test hooks/bin/vault-push-gate.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { addedFindings, skipsPush } from "./vault-push-gate.mjs";

const gate = join(dirname(fileURLToPath(import.meta.url)), "vault-push-gate.mjs");
const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8" }).trim();
const FM = (px, kind) => `---\nprefix: ${px}\nkind: ${kind}\n---\n`;
const backlog = (rows, next) => `${FM("AL", "backlog")}# Backlog\n\n## Open\n\n| # | Item | Raised | Status | Notes |\n| - | --- | --- | --- | --- |\n${rows}\n\n**Next free number: ${next}**\n\n## Done archive\n\n| # | Item | Raised | Status | Notes |\n| - | --- | --- | --- | --- |\n`;
const queue = `${FM("AL", "queue")}| # | Needed |\n| - | - |\n`;

let root, bare, clone;
const write = (rel, text) => { mkdirSync(dirname(join(clone, rel)), { recursive: true }); writeFileSync(join(clone, rel), text); };
const commit = (m) => { git(clone, "add", "."); git(clone, "-c", "user.email=a@b", "-c", "user.name=t", "commit", "-q", "-m", m); };

before(() => {
  root = mkdtempSync(join(tmpdir(), "vault-push-gate-"));
  bare = join(root, "origin.git");
  clone = join(root, "clone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  execFileSync("git", ["clone", "-q", bare, clone]);
  write("projects/alpha/alpha-backlog.md", backlog("| AL-1 | first. Agent. | 2026-12-01 | open | |", 2));
  write("projects/alpha/alpha-queue.md", queue);
  write("coordinator/operator-queue.md", "# index\n");
  commit("init");
  git(clone, "push", "-q", "origin", "HEAD:main");
});
after(() => rmSync(root, { recursive: true, force: true }));

test("a branch whose Next free number is stale over origin/main is reported with the finding", () => {
  git(clone, "checkout", "-q", "-b", "feature");
  write("projects/alpha/alpha-backlog.md", backlog("| AL-1 | first. Agent. | 2026-12-01 | open | |\n| AL-2 | second. Agent. | 2026-12-11 | open | |", 2));
  commit("add a row, forget the marker");
  const added = addedFindings(clone);
  assert.ok(added.some((f) => f.kind === "next-free-stale"), JSON.stringify(added));
});

test("the same branch with its marker raised adds nothing", () => {
  write("projects/alpha/alpha-backlog.md", backlog("| AL-1 | first. Agent. | 2026-12-01 | open | |\n| AL-2 | second. Agent. | 2026-12-11 | open | |", 3));
  commit("raise the marker");
  assert.deepEqual(addedFindings(clone), []);
});

test("a push from a repo that is not the vault passes, and so does any other command", () => {
  for (const command of ["git push origin feature", "git status", "echo git push"]) {
    const out = execFileSync(process.execPath, [gate], { input: JSON.stringify({ cwd: clone, tool_input: { command } }), encoding: "utf8" });
    assert.equal(out, "", command);
  }
});

test("a push of a stale branch from a clone whose origin is the vault is denied with the finding; main is not gated", () => {
  git(clone, "config", `url.${bare}.insteadOf`, "https://github.com/MrJarrad/jhd-vault");
  git(clone, "remote", "set-url", "origin", "https://github.com/MrJarrad/jhd-vault");
  write("projects/alpha/alpha-backlog.md", backlog("| AL-1 | first. Agent. | 2026-12-01 | open | |\n| AL-2 | second. Agent. | 2026-12-11 | open | |", 2));
  commit("stale again");
  const run = () => execFileSync(process.execPath, [gate], { input: JSON.stringify({ cwd: clone, tool_input: { command: "git push -u origin feature" } }), encoding: "utf8" });
  const r = JSON.parse(run()).hookSpecificOutput;
  assert.equal(r.permissionDecision, "deny");
  assert.match(r.permissionDecisionReason, /next-free-stale/);
  git(clone, "checkout", "-q", "main");
  assert.equal(run(), "");
});

test("deleting a branch, a dry run, and a push naming only main are not gated; a branch push is", () => {
  const w = (c) => c.split(" ").slice(2);
  for (const c of ["git push origin --delete old", "git push -d origin old", "git push origin :old", "git push --dry-run origin feature", "git push origin main", "git push origin main:main"]) assert.equal(skipsPush(w(c)), true, c);
  for (const c of ["git push", "git push -u origin feature", "git push origin HEAD:feature", "git push origin feature main"]) assert.equal(skipsPush(w(c)), false, c);
});

test("a skippable push chained with one that sends the branch is still gated", () => {
  const run = (command) => execFileSync(process.execPath, [gate], { input: JSON.stringify({ cwd: clone, tool_input: { command } }), encoding: "utf8" });
  git(clone, "checkout", "-q", "feature");
  for (const c of ["git push origin main && git push -u origin feature", "git push --dry-run && git push -u origin feature", "git push origin --delete old; git push origin feature"]) assert.match(run(c), /deny/, c);
  for (const c of ["git push origin main && git push origin --delete old", "git push --dry-run origin feature"]) assert.equal(run(c), "", c);
});
