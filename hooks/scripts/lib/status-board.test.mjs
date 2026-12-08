// DISC-426: the Status checks bind on a Status Board (cards and goals in the board's database), not only on a Claude Doc.
// Run: node --test hooks/scripts/lib/status-board.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boardPlan, boardLayoutIssue, briefGoals, parseBoardRead, registryBoards } from "./status-board.mjs";
import { parseGoals } from "../status-layout.mjs";

const FM = (px, kind) => `---\nname: x\nkind: ${kind}\nprefix: ${px}\n---\n`;
const HEAD = "| # | Item | Raised | Status |\n| - | --- | --- | --- |\n";
function vault({ backlog = "", queue = "", brief = null, registry = null } = {}) {
  const v = mkdtempSync(join(tmpdir(), "sb-"));
  const put = (p, t) => { mkdirSync(join(v, p, ".."), { recursive: true }); writeFileSync(join(v, p), t); };
  put("projects/jhd-discipline/jhd-discipline-backlog.md", `${FM("DISC", "backlog")}## Open\n\n${HEAD}${backlog}\n## Done\n\n${HEAD}| DISC-1 | Old thing | d | done (#1 abc1234) |\n| ~~DISC-2~~ | Struck thing | d | moot (dup) |\n`);
  put("projects/jhd-discipline/jhd-discipline-queue.md", `${FM("DISC", "queue")}| # | Needed | Where | Why | Recommended |\n| - | - | - | - | - |\n${queue}`);
  if (brief) put("projects/discipline/discipline-brief.md", brief);
  if (registry) put("fleet/status-board-registry.md", registry);
  return v;
}
const card = (id, data, version = 1) => ({ id, version, data: { id, title: id, line: "", project: "Discipline", assignee: "Claude", order: 1, body: "", ...data } });

test("a board in step with the vault needs no writes", () => {
  const v = vault({ backlog: "| DISC-10 | Open thing | d | open |\n" });
  const p = boardPlan({ vault: v, prefixes: ["DISC"], cards: [card("DISC-10", { status: "backlog" }), card("DISC-1", { status: "done" })] });
  assert.deepEqual(p.writes, []);
});
test("an open row with no card gets one, in the column its status names", () => {
  const v = vault({ backlog: "| DISC-10 | Open thing. More words | d | open |\n| DISC-11 | Waiting one | d | waiting on operator |\n| DISC-12 | Flying | d | in flight (discipline #9) |\n| DISC-13 | An idea | d | idea |\n" });
  const p = boardPlan({ vault: v, prefixes: ["DISC"], cards: [], now: "T" });
  assert.deepEqual(p.added, ["DISC-10", "DISC-11", "DISC-12", "DISC-13"]);
  const by = Object.fromEntries(p.writes.map((w) => [w.path.split("/")[1], w]));
  assert.equal(by["DISC-10"].op, "set");
  assert.equal(by["DISC-10"].data.title, "Open thing");
  assert.deepEqual([by["DISC-10"].data.status, by["DISC-11"].data.status, by["DISC-12"].data.status, by["DISC-13"].data.status], ["backlog", "review", "progress", "idea"]);
  assert.equal(by["DISC-11"].data.assignee, "Jarrad");
  assert.equal(by["DISC-10"].ifVersion, undefined, "a create carries no pin");
  assert.equal(p.writes.some((w) => w.path.split("/")[1] === "DISC-1"), false, "a closed row with no card is not added");
});
test("a card whose row closed moves to done, pinned to the version read; a review card with a look is listed, not moved", () => {
  const v = vault();
  const p = boardPlan({ vault: v, prefixes: ["DISC"], cards: [card("DISC-1", { status: "progress" }, 4), card("DISC-2", { status: "review", lookUrl: "https://x" })] });
  assert.deepEqual(p.toDone, ["DISC-1"]);
  assert.deepEqual(p.writes.map((w) => [w.op, w.path.split("/")[1], w.data.status, w.ifVersion]), [["update", "DISC-1", "done", 4]]);
  assert.deepEqual(p.lookPending, ["DISC-2"]);
});
test("an open queue ask is in review with Jarrad; a card he moved to done while the ask is open is listed as answered", () => {
  const v = vault({ queue: "| DISC-20 | Pick the hero | | | |\n| DISC-21 | Pick the font | | | |\n| DISC-22 | ~~Old ask~~ answered | | | |\n" });
  const p = boardPlan({ vault: v, prefixes: ["DISC"], cards: [card("DISC-20", { status: "backlog" }), card("DISC-21", { status: "done" }), card("DISC-22", { status: "review" })] });
  assert.deepEqual(p.toReview, ["DISC-20"]);
  assert.equal(p.writes.find((w) => w.path.split("/")[1] === "DISC-20").data.assignee, "Jarrad");
  assert.deepEqual(p.answered, ["DISC-21"]);
  assert.deepEqual(p.toDone, ["DISC-22"], "a struck queue ask with no backlog row is closed");
});
test("a row in flight lifts its card out of backlog; a card for a row no file holds is unknown, never landed", () => {
  const v = vault({ backlog: "| DISC-12 | Flying | d | in flight (discipline #9) |\n" });
  const p = boardPlan({ vault: v, prefixes: ["DISC"], cards: [card("DISC-12", { status: "backlog" }), card("DISC-99", { status: "progress" }), card("PF-1", { status: "progress" })] });
  assert.deepEqual(p.toProgress, ["DISC-12"]);
  assert.deepEqual(p.unknown, ["DISC-99"]);
  assert.equal(p.writes.some((w) => w.path.split("/")[1] === "PF-1"), false, "a card of another project is left alone");
});
test("--set writes column, assignee and line together; done needs a line; a row with no card is created", () => {
  const v = vault({ backlog: "| DISC-10 | Open thing | d | open |\n" });
  const p = boardPlan({ vault: v, prefixes: ["DISC"], cards: [card("DISC-10", { status: "backlog" }, 3)], set: { "DISC-10": { state: "claude", line: "building" } }, now: "T" });
  assert.deepEqual(p.writes, [{ op: "update", path: "cards/DISC-10", data: { status: "progress", assignee: "Claude", line: "building", moved: "T" }, ifVersion: 3 }]);
  assert.throws(() => boardPlan({ vault: v, prefixes: ["DISC"], cards: [], set: { "DISC-10": { state: "done" } } }), /needs --line/);
  assert.equal(boardPlan({ vault: v, prefixes: ["DISC"], cards: [], set: { "DISC-10": { state: "ready" } } }).writes[0].op, "set");
});
test("a brief goal missing from the goals collection is added; a re-worded one already there is not; none written gets needs-a-goal wording", () => {
  const brief = "# x\n\n**Goals.**\n1. **Outcome: share a Figma link and get a brief that builds the design exactly, with nothing to export by hand.** Target: 0 open parity rows. Number now: 0.\n2. **Ship the board checks.** Target: 0 boards unchecked. Number now: 4.\n3. **House design system: needs a goal.**\n\n**Next.**\n";
  const v = vault({ brief });
  const goals = [{ id: "g1", version: 1, data: { order: 1, title: "A Figma link gives a brief that builds the design exactly, nothing exported by hand", short: "Figma link" } }];
  const list = briefGoals(v, ["DISC"], parseGoals);
  assert.equal(list.length, 3);
  const p = boardPlan({ vault: v, prefixes: ["DISC"], cards: [], goals, briefGoalList: list });
  assert.deepEqual(p.goalsAdded, ["Ship the board checks", "House design system: needs a goal"]);
  const g = p.writes.filter((w) => w.path.startsWith("goals/"));
  assert.deepEqual(g.map((w) => [w.path.split("/")[1], w.data.kind]), [["g2", "unmeasured"], ["g3", "unset"]]);
  assert.equal(boardPlan({ vault: v, prefixes: ["DISC"], cards: [], goals: null, briefGoalList: list }).writes.length, 0, "goals are only checked when a goals read is given");
});
test("parseBoardRead takes the tool's text, a JSON array of documents, or plain cards", () => {
  const text = "4 documents from collection \"cards\":\n=== BEGIN ARTIFACT DB 1 ===\n{\"id\":\"DISC-1\",\"data\":{\"status\":\"done\"},\"version\":2}\n=== END ARTIFACT DB 1 ===";
  assert.deepEqual(parseBoardRead(text).cards, [{ id: "DISC-1", data: { status: "done" }, version: 2 }]);
  assert.deepEqual(parseBoardRead(JSON.stringify([{ id: "DISC-1", status: "done" }])).cards, [{ id: "DISC-1", data: { id: "DISC-1", status: "done" }, version: null }]);
  assert.deepEqual(parseBoardRead({ cards: [], goals: [{ id: "g1", data: { title: "x" }, version: 1 }] }).goals.length, 1);
});
test("registryBoards reads each board link from the registry table", () => {
  const v = vault({ registry: "# r\n\n**Master:** https://claude.ai/artifact/MASTER\n\n| Project | Board | Comment task | State |\n|---|---|---|---|\n| Discipline | https://claude.ai/artifact/BoardDisc1 | t | ok |\n| Canvas | not created | none | x |\n" });
  assert.deepEqual(registryBoards(v), [{ project: "Discipline", url: "https://claude.ai/artifact/BoardDisc1", id: "BoardDisc1", slug: null, prefixes: [] }]);
  const held = vault({ registry: "| Project | Board | Holds |\n|---|---|---|\n| Discipline | https://claude.ai/artifact/B1 | DISC, HT |\n" });
  assert.deepEqual(registryBoards(held)[0].prefixes, ["DISC", "HT"]);
  assert.deepEqual(registryBoards(mkdtempSync(join(tmpdir(), "none-"))), []);
});
test("boardLayoutIssue names the wanted writes, passes a board in step, and fails open on junk", () => {
  const v = vault();
  assert.match(boardLayoutIssue({ vault: v, cards: [card("DISC-1", { status: "progress" })] }), /DISC-426[^]*DISC-1 to done/);
  assert.equal(boardLayoutIssue({ vault: v, cards: [card("DISC-1", { status: "done" })] }), null);
  assert.equal(boardLayoutIssue({ vault: v, cards: "nope" }), null);
  assert.equal(boardLayoutIssue({ vault: v, cards: [card("ZZ-1", { status: "progress" })] }), null, "a card no vault project owns cannot be judged");
});

// Review round 1 of #303.
test("R1: the stop check judges only prefixes with a card not in done, so a kept done card from another project pulls nothing in", () => {
  const v = vault({ backlog: "| DISC-10 | Open thing | d | open |\n" });
  const put = (p, t) => { mkdirSync(join(v, p, ".."), { recursive: true }); writeFileSync(join(v, p), t); };
  put("projects/canvas/canvas-backlog.md", `${FM("CV", "backlog")}## Open\n\n${HEAD}| CV-30 | Canvas thing | d | open |\n| CV-132 | Hand-off | d | open |\n`);
  const cards = [card("DISC-10", { status: "backlog" }), card("CV-132", { status: "done" })];
  assert.equal(boardLayoutIssue({ vault: v, cards }), null);
});
test("R2: an ask in progress with Jarrad (You're on it) is his already; --set yours sticks", () => {
  const v = vault({ backlog: "| DISC-11 | Waiting one | d | waiting on operator |\n" });
  assert.deepEqual(boardPlan({ vault: v, prefixes: ["DISC"], cards: [card("DISC-11", { status: "progress", assignee: "Jarrad" })] }).writes, []);
  assert.deepEqual(boardPlan({ vault: v, prefixes: ["DISC"], cards: [card("DISC-11", { status: "progress", assignee: "Claude" })] }).toReview, ["DISC-11"]);
});
test("A2: a read with no versions cannot plan updates (the CLI refuses); the stop check still judges it", () => {
  const v = vault();
  const bare = [{ id: "DISC-1", version: null, data: { id: "DISC-1", status: "progress" } }];
  assert.throws(() => boardPlan({ vault: v, prefixes: ["DISC"], cards: bare }), /no version[^]*without out_dir/);
  assert.match(boardLayoutIssue({ vault: v, cards: bare }), /DISC-1 to done/);
});
test("A3: writes come split into batches of at most 50", () => {
  const rows = Array.from({ length: 71 }, (_, i) => `| DISC-${100 + i} | Row ${i} | d | open |\n`).join("");
  const p = boardPlan({ vault: vault({ backlog: rows }), prefixes: ["DISC"], cards: [] });
  assert.equal(p.writes.length, 71);
  assert.deepEqual(p.batches.map((b) => b.length), [50, 21]);
});
