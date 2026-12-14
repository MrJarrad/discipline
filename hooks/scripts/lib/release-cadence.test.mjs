import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { cadenceProblem, heWrote, lastReleaseAt, WINDOW_H } from "./release-cadence.mjs";

const NOW = 1_800_000_000;
const his = (id) => JSON.stringify({ type: "user", message: { content: `<wake><message from="human" id="${id}">release it now</message></wake>` } });
const relay = (id) => JSON.stringify({ type: "user", message: { content: `<coordinator-relay><cited id="${id}" author="user">go</cited></coordinator-relay>` } });

test("no earlier release, or one a day or more ago, passes", () => {
  assert.equal(cadenceProblem({ command: "git commit -m r", lastS: undefined, nowS: NOW }), null);
  assert.equal(cadenceProblem({ command: "git commit -m r", lastS: NOW - WINDOW_H * 3600, nowS: NOW }), null);
});

test("a last release that cannot be read is refused, never let through", () => {
  assert.match(cadenceProblem({ command: "git commit -m r", lastS: null, nowS: NOW }), /could not be read/);
});

test("a second release inside the window is refused, naming the train", () => {
  const r = cadenceProblem({ command: "git commit -m r", lastS: NOW - 3 * 3600, nowS: NOW });
  assert.match(r, /3\.0 hours ago/);
  assert.match(r, /daily release train/);
});

test("his own message in this thread asking now lets it go early; a relayed or unknown id does not", () => {
  const cmd = "DISCIPLINE_RELEASE_NOW=cmsg_01ABC git commit -m r";
  const last = NOW - 3600;
  assert.equal(cadenceProblem({ command: cmd, lastS: last, nowS: NOW, transcript: his("cmsg_01ABC") }), null);
  assert.match(cadenceProblem({ command: cmd, lastS: last, nowS: NOW, transcript: relay("cmsg_01ABC") }), /not a message Jarrad wrote/);
  assert.match(cadenceProblem({ command: cmd, lastS: last, nowS: NOW, transcript: his("cmsg_01XYZ") }), /not a message Jarrad wrote/);
  assert.equal(heWrote(his("cmsg_01ABC"), "cmsg_01AB"), false, "a prefix is not the id");
  const other = JSON.stringify({ type: "user", message: { content: '<wake><message from="human" id="cmsg_01OK">yes, it is chaos</message></wake>' } });
  assert.match(cadenceProblem({ command: "DISCIPLINE_RELEASE_NOW=cmsg_01OK git commit -m r", lastS: last, nowS: NOW, transcript: other }), /asking for a release/, "a message of his that asks for no release");
});

test("lastReleaseAt reads the last version bump on the ref, not a later commit", () => {
  const d = mkdtempSync(join(tmpdir(), "rc-"));
  const git = (...a) => spawnSync("git", ["-C", d, ...a], { encoding: "utf8", env: { ...process.env, GIT_AUTHOR_DATE: process.env.D, GIT_COMMITTER_DATE: process.env.D } });
  const commit = (date, msg) => spawnSync("git", ["-C", d, "commit", "-qam", msg, "--allow-empty"], { env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
  git("init", "-q", "-b", "main");
  mkdirSync(join(d, ".claude-plugin"));
  writeFileSync(join(d, ".claude-plugin/plugin.json"), '{\n  "version": "1.0.0"\n}\n');
  git("add", ".");
  commit("2026-12-01T10:00:00Z", "first");
  writeFileSync(join(d, ".claude-plugin/plugin.json"), '{\n  "version": "1.1.0"\n}\n');
  commit("2026-12-02T10:00:00Z", "release");
  writeFileSync(join(d, "x.txt"), "x"); git("add", "x.txt");
  commit("2026-12-03T10:00:00Z", "other");
  assert.equal(lastReleaseAt(d, "main"), Date.parse("2026-12-02T10:00:00Z") / 1000);
  assert.equal(lastReleaseAt(d, "nope"), null, "an unreadable ref");
  writeFileSync(join(d, "y.txt"), "y"); git("add", "y.txt");
  git("checkout", "-q", "--orphan", "fresh"); git("rm", "-rq", "--cached", "."); writeFileSync(join(d, "z.txt"), "z"); git("add", "z.txt");
  commit("2026-12-04T10:00:00Z", "no manifest");
  assert.equal(lastReleaseAt(d, "fresh"), undefined, "a ref that never released");
});
