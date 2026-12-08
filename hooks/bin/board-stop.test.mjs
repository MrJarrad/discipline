// DISC-465: a thread turn that changes a project's rows ends with that project's Status Board read back in step.
// Run: node --test hooks/bin/board-stop.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const hook = fileURLToPath(new URL("./board-stop.mjs", import.meta.url));
const FM = (px, kind) => `---\nname: x\nkind: ${kind}\nprefix: ${px}\n---\n`;
const HEAD = "| # | Item | Raised | Status |\n| - | --- | --- | --- |\n";
const BOARD = "https://claude.ai/artifact/BoardDisc1";
const UUID = "b32875ce-3e3c-4967-904e-dd9142ad24b1";
const REGISTRY = `# r\n\n| Project | Board | Comment task | Holds | State |\n|---|---|---|---|---|\n| Discipline | ${BOARD} (slug ${UUID}) | t | DISC | ok |\n| Canvas | not created | none | CV | x |\n`;

function vault({ backlog = "| DISC-10 | Open thing | d | open |\n", registry = REGISTRY } = {}) {
  const v = mkdtempSync(join(tmpdir(), "bs-"));
  const put = (p, t) => { mkdirSync(dirname(join(v, p)), { recursive: true }); writeFileSync(join(v, p), t); };
  put("projects/jhd-discipline/jhd-discipline-backlog.md", `${FM("DISC", "backlog")}## Open\n\n${HEAD}${backlog}\n## Done\n\n${HEAD}| DISC-1 | Old thing | d | done (#1 abc1234) |\n`);
  put("projects/jhd-discipline/jhd-discipline-queue.md", `${FM("DISC", "queue")}| # | Needed | Where | Why | Recommended |\n| - | - | - | - | - |\n`);
  put("projects/canvas/canvas-backlog.md", `${FM("CV", "backlog")}## Open\n\n${HEAD}| CV-1 | Canvas thing | d | open |\n`);
  if (registry) put("fleet/status-board-registry.md", registry);
  return v;
}

const WAKE = '<wake reason="mention"><message>go</message></wake>';
const user = (text, timestamp = new Date(Date.now() - 3600e3).toISOString()) => ({ type: "user", timestamp, message: { content: text } });
const said = (text) => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
let n = 0;
const call = (name, input, out = "ok") => { const id = `t${++n}`; return [
  { type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: out }] } },
]; };
const edit = (v, file = "projects/jhd-discipline/jhd-discipline-backlog.md") => call("Edit", { file_path: join(v, file), old_string: "a", new_string: "b" });
const doc = (id, data, version = 1) => JSON.stringify({ id, version, updatedAt: "2026-12-08T00:00:00Z", data: { id, title: id, project: "Discipline", assignee: "Claude", order: 1, ...data } });
const listed = (lines) => `{"notice":"x","count":${lines.length},"nextCursor":"","slug":"u"}\n<untrusted-document-ab>\n${lines.join("\n")}\n</untrusted-document-ab>\nIMPORTANT: end`;
const readBack = (cards, slug = "BoardDisc1") => call("mcp__claude-artifacts__db_list", { slug, collection: "cards", limit: 1000 }, listed(cards));
const inStep = [doc("DISC-10", { status: "backlog" }), doc("DISC-1", { status: "done" })];

function run(entries, { stopActive = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "bst-"));
  const transcript = join(dir, "t.jsonl");
  writeFileSync(transcript, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const env = { ...process.env, HOME: dir, DISCIPLINE_VAULT_ROOT: "none" };
  const r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: transcript, stop_hook_active: stopActive }), env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout) : null;
}

test("a turn that edits a backlog and never reads its board back is held once, naming the board and the prefix", () => {
  const v = vault();
  const t = [user(WAKE), ...edit(v), said("done")];
  const out = run(t);
  assert.equal(out?.decision, "block");
  assert.match(out.reason, /DISC/);
  assert.ok(out.reason.includes(BOARD), "names the board to read");
  assert.match(out.reason, /status-layout\.mjs/);
  assert.equal(run(t, { stopActive: true }), null, "held at most once");
});

test("a read-back after the edit that the plan finds in step lets the turn end", () => {
  const v = vault();
  assert.equal(run([user(WAKE), ...edit(v), ...readBack(inStep), said("done")]), null);
});

test("a read-back the plan still wants writes for is held, naming what is out of step", () => {
  const v = vault();
  const out = run([user(WAKE), ...edit(v), ...readBack([doc("DISC-1", { status: "progress" })]), said("done")]);
  assert.equal(out?.decision, "block");
  assert.match(out.reason, /DISC-1 to done/);
  assert.match(out.reason, /add DISC-10/);
});

test("a read made before the last edit does not count, nor a read of another board", () => {
  const v = vault();
  assert.equal(run([user(WAKE), ...readBack(inStep), ...edit(v), said("done")])?.decision, "block");
  assert.equal(run([user(WAKE), ...edit(v), ...readBack(inStep, "SomeOtherBoard"), said("done")])?.decision, "block");
});

test("a read saved to a file (as_file) is read from that file", () => {
  const v = vault();
  const f = join(mkdtempSync(join(tmpdir(), "bsf-")), "list.txt");
  writeFileSync(f, inStep.join("\n") + "\n");
  const t = [user(WAKE), ...edit(v), ...call("mcp__claude-artifacts__db_list", { slug: BOARD, collection: "cards", as_file: true }, `{"count":2}\n[Resource] Binary content (text/plain, 1KB) saved to ${f}`), said("done")];
  assert.equal(run(t), null);
});

test("row scripts count as a row change: row-add by --prefix, thread-end by --id", () => {
  const v = vault();
  assert.equal(run([user(WAKE), ...call("Bash", { command: `node hooks/scripts/row-add.mjs --vault ${v} --prefix DISC --to backlog --text x` }), said("ok")])?.decision, "block");
  assert.equal(run([user(WAKE), ...call("Bash", { command: `node thread-end.mjs --vault ${v} --id DISC-10` }), said("ok")])?.decision, "block");
  assert.equal(run([user(WAKE), ...call("Bash", { command: `node thread-end.mjs --vault ${v} --id DISC-10` }), ...readBack(inStep), said("ok")]), null);
});

test("silent when nothing changed rows, when only another file changed, when the project has no board yet, and in an earlier turn", () => {
  const v = vault();
  assert.equal(run([user(WAKE), said("hi")]), null);
  assert.equal(run([user(WAKE), ...edit(v, "projects/jhd-discipline/jhd-discipline-brief.md"), said("ok")]), null);
  assert.equal(run([user(WAKE, new Date(Date.now() + 60e3).toISOString()), ...call("Bash", { command: `grep -n DISC ${v}/projects/jhd-discipline/jhd-discipline-backlog.md 2>/dev/null` }), said("ok")]), null, "a read of a backlog is not a change");
  assert.equal(run([user(WAKE), ...edit(v, "projects/canvas/canvas-backlog.md"), said("ok")]), null, "no board for CV: board-missing owns that");
  assert.equal(run([user(WAKE), ...edit(v), said("x"), user(WAKE), said("later")]), null, "only this turn's changes are judged");
});

test("a shell command counts as a row change only when the file it names changed this turn", () => {
  const v = vault(), file = join(v, "projects/jhd-discipline/jhd-discipline-backlog.md");
  const later = new Date(Date.now() + 60e3).toISOString();
  const shell = (command, ts) => [user(WAKE, ts), ...call("Bash", { command }), said("ok")];
  assert.equal(run(shell(`cd ${v} && sed -i 's/open/done/' projects/jhd-discipline/jhd-discipline-backlog.md`))?.decision, "block", "written after the turn began");
  assert.equal(run(shell(`python3 - <<'X'\nopen("${file}","w")\nX`))?.decision, "block", "a script that writes it counts");
  for (const cmd of [`grep x ${file} | tee /tmp/x`, `cp ${file} /tmp/`, `python3 s.py ${file}`, `node -e 1 && grep x ${file}`])
    assert.equal(run(shell(cmd, later)), null, `${cmd}: the file did not change this turn`);
});

test("a read by the board's slug (the UUID db_list reports) counts as its read-back", () => {
  const v = vault();
  assert.equal(run([user(WAKE), ...edit(v), ...readBack(inStep, UUID), said("done")]), null);
});

test("hooks.json runs board-stop on Stop", async () => {
  const { readFileSync } = await import("node:fs");
  const h = JSON.parse(readFileSync(fileURLToPath(new URL("../hooks.json", import.meta.url)), "utf8"));
  assert.ok(h.hooks.Stop.some((g) => g.hooks.some((x) => x.command.includes("board-stop.mjs"))));
});

test("a card on a board that does not hold its prefix is named, with the board that does", () => {
  const reg = `| Project | Board | Comment task | Holds | State |\n|---|---|---|---|---|\n| Discipline | ${BOARD} | t | DISC | ok |\n| Portfolio | https://claude.ai/artifact/BoardPf1 | t | PF | ok |\n`;
  const v = vault({ registry: reg });
  const out = run([user(WAKE), ...edit(v), ...readBack([...inStep, doc("PF-7", { status: "backlog", project: "Portfolio" })]), said("done")]);
  assert.equal(out?.decision, "block");
  assert.match(out.reason, /PF-7[^]*Portfolio board/);
  assert.match(out.reason, /row/i, "says the row, not the card, decides the board");
  assert.equal(run([user(WAKE), ...edit(v), ...readBack([...inStep, doc("ZZ-1", { status: "backlog" })]), said("done")]), null, "a prefix no board holds is left alone");
});
