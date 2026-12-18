// DISC-543: an upload named in a project-thread prompt is filed in the vault the same turn, before the turn ends.
// Run: node --test hooks/bin/upload-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { uploadsIn, unfiled } from "./upload-gate.mjs";

const hook = fileURLToPath(new URL("./upload-gate.mjs", import.meta.url));
const ID = "0cc81227-3d4f-4ed6-9123-2c445fa81dfc";
const STAGED = `/mnt/project-files/uploads/hearth/${ID}`;
/* the block as a project thread's prompt carries it (18 Dec 2026, the coordinator's wake; the nonce is random per turn) */
const BLOCK = `here is the screenshot\n<untrusted-uploads nonce="N" untrusted="true">\nThe files listed here were attached to this message as uploads.\n    Screenshot.png (file_01K) — being staged into this session at /mnt/user-data/uploads/hearth/${ID}/${ID}.png (may take a few seconds to appear)\n</untrusted-uploads nonce="N">\nThe attached image is also saved at "/mnt/user-data/uploads/d5b52ffa-image.png".`;
const user = (text) => ({ type: "user", message: { content: text } });
const called = (name, input, id = "t") => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });

test("staged upload paths are found whichever tag wraps them, once each", () => {
  assert.deepEqual(uploadsIn(BLOCK), [`/mnt/user-data/uploads/hearth/${ID}/${ID}.png`, "/mnt/user-data/uploads/d5b52ffa-image.png"]);
  assert.deepEqual(uploadsIn(`see ${STAGED} and ${STAGED}.`), [STAGED]);
  assert.deepEqual(uploadsIn("see /mnt/user-data/uploads/abc-image.png)"), ["/mnt/user-data/uploads/abc-image.png"]);
  assert.deepEqual(uploadsIn("no upload here, /mnt/project-files/vault/CLAUDE.md"), []);
});
test("an upload copied into the vault clone this turn counts as filed", () => {
  const both = `cp ${STAGED} /home/user/jhd-vault/references/${ID}.png; cp /mnt/user-data/uploads/d5b52ffa-image.png /home/user/jhd-vault/references/`;
  assert.deepEqual(unfiled([user(BLOCK), called("Bash", { command: both })]), []);
  assert.deepEqual(unfiled([user(BLOCK), called("Bash", { command: `cp ${STAGED} /home/user/jhd-vault/r.png` })]), ["/mnt/user-data/uploads/d5b52ffa-image.png"]);
});
test("reading the upload, or a mention with no vault path, does not count", () => {
  assert.equal(unfiled([user(BLOCK), called("Read", { file_path: STAGED })]).length, 2);
  assert.equal(unfiled([user(BLOCK), called("Bash", { command: `ls /home/user/jhd-vault; file ${ID}` })]).length, 2);
});
test("a skill's loaded text (isMeta) after the upload is not a new turn; a copy that only mentions the vault in another command is not filing", () => {
  const meta = { type: "user", isMeta: true, message: { content: "Base directory for this skill: ..." } };
  assert.equal(unfiled([user(BLOCK), called("Skill", { skill: "discipline:vault-write" }), meta]).length, 2);
  assert.equal(unfiled([user(BLOCK), called("Bash", { command: `cp ${STAGED} /tmp/x.png && ls /home/user/jhd-vault; cp /mnt/user-data/uploads/d5b52ffa-image.png /tmp/` })]).length, 2);
});
test("only the latest turn counts: a filed upload from an earlier turn does not excuse a new one", () => {
  assert.deepEqual(unfiled([user(BLOCK), called("Bash", { command: `cp ${STAGED} /home/user/jhd-vault/r.png` }), user("next")]), []);
  assert.equal(unfiled([user("old"), user(BLOCK)]).length, 2);
});
test("Stop holds once with the unfiled paths, then lets go; a filed turn is silent", () => {
  const dir = mkdtempSync(join(tmpdir(), "ug-"));
  const tr = join(dir, "t.jsonl");
  const go = (entries, extra = {}) => { writeFileSync(tr, entries.map((e) => JSON.stringify(e)).join("\n")); return spawnSync("node", [hook, "stop"], { input: JSON.stringify({ transcript_path: tr, ...extra }), encoding: "utf8", env: { ...process.env, DISCIPLINE_UPLOAD_LOG: join(dir, "l.jsonl") } }); };
  const held = JSON.parse(go([user(BLOCK)]).stdout);
  assert.equal(held.decision, "block");
  assert.match(held.reason, new RegExp(ID));
  assert.equal(go([user(BLOCK)], { stop_hook_active: true }).stdout, "");
  assert.equal(go([user(BLOCK), called("Bash", { command: `cp ${STAGED} /home/user/jhd-vault/r.png; cp d5b52ffa-image.png /home/user/jhd-vault/r2.png` })]).stdout, "");
  assert.equal(go([user("no upload")]).stdout, "");
  assert.equal(spawnSync("node", [hook, "stop"], { input: "{", encoding: "utf8" }).stdout, "");
});
test("the prompt hook names the upload to file and logs the text around it, once per prompt", () => {
  const dir = mkdtempSync(join(tmpdir(), "ug-"));
  const log = join(dir, "l.jsonl");
  const r = spawnSync("node", [hook, "prompt"], { input: JSON.stringify({ prompt: BLOCK, session_id: "s1" }), encoding: "utf8", env: { ...process.env, DISCIPLINE_UPLOAD_LOG: log } });
  assert.match(r.stdout, /file it in the vault this turn/);
  assert.match(r.stdout, new RegExp(ID));
  const row = JSON.parse(readFileSync(log, "utf8").trim());
  assert.equal(row.session, "s1");
  assert.match(row.text, /untrusted-uploads/);
  assert.equal(spawnSync("node", [hook, "prompt"], { input: JSON.stringify({ prompt: "hello" }), encoding: "utf8" }).stdout, "");
});
