// status-layout is board-only since 1.229.0: the helpers it exports, and its usage line.
// Run: node --test hooks/scripts/status-layout.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseGoals, parseGoLive, setFlags, displayName } from "./status-layout.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const BRIEF = (goals) => `---\nkind: brief\n---\n# Brief\n\n**Goals.** (accepted)\n${goals}\n\n**Never contradict.**\n- x\n`;
const PF = "1. **Launch jarrad.design.** Target: every line in groups 1-4 of [[portfolio-go-live]] ticked (0 open). Number now: 12 open of 53 lines (41 ticked). Lifting Coming Soon is Jarrad's call.";

test("DISC-415: parseGoals reads the brief's numbered Goals block; 'None written yet' reads as none", () => {
  assert.deepEqual(parseGoals(BRIEF(PF)), [{ name: "Launch jarrad.design", target: "every line in groups 1-4 of portfolio-go-live ticked (0 open)", now: "12 open of 53 lines (41 ticked)" }]);
  assert.deepEqual(parseGoals("# B\n\n**Goals.** None written yet.\n\n**Never contradict.**\n"), []);
  assert.equal(parseGoals(BRIEF(`${PF}\n2. **Second.** Target: 0 left. Now: 3.`)).length, 2);
});

test("parseGoLive counts groups 1-4 only, ticked of all", () => {
  const g = parseGoLive("## 1. First\n- [x] PF-1 · a\n- [ ] PF-2 · b\n## 5. Later\n- [ ] PF-9 · z\n");
  assert.equal(g.done, 1); assert.equal(g.total, 2); assert.equal(g.lines.length, 3);
});

test("setFlags pairs --set with --line, and refuses a --line with no --set", () => {
  assert.deepEqual(setFlags(["--set", "PF-5=done", "--line", "PF-5=Shipped."]), { "PF-5": { state: "done", line: "Shipped." } });
  assert.throws(() => setFlags(["--line", "PF-5=x"]), /no --set/);
  assert.equal(displayName("jhd-discipline"), "Discipline");
});

test("with no --board-json the script prints the board-only usage and fails", () => {
  const r = spawnSync(process.execPath, [join(HERE, "status-layout.mjs"), "--vault", "/tmp", "--doc", "x"], { encoding: "utf8" });
  assert.equal(r.status, 1); assert.match(r.stderr, /--board-json/); assert.doesNotMatch(r.stderr, /--doc/);
});
