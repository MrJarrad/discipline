// Run: node --test hooks/bin/system-source-gate.test.mjs (DISC-518)
// Jarrad, 14 Dec 2026, on Tally's native selects: "we haven't actually used the component available already", then "i think we
// need to broaden this in discipline and in the not for tally. the dropdown is just an example". In a repo that installs a design
// system, an edit that builds by hand what the system ships is refused with the component to use, and a thread's first UI is held
// until it has searched the registry. The system's own files, primitives wrappers, what a file already holds, a marked exception
// and repos with no system pass.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decide, looked } from "./system-source-gate.mjs";
import { rawUi } from "../scripts/lib/system-source-lib.mjs";
import { checkRepo } from "../scripts/system-source-check.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// Tally's layout: components.json aliases resolve under src/dashboard; the registry installs into components/.
function repo({ system = true, registries = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "system-source-"));
  mkdirSync(join(root, ".git"));
  for (const d of ["src/dashboard/components/ui", "src/dashboard/components/blocks", "src/dashboard/blocks"]) mkdirSync(join(root, d), { recursive: true });
  if (system) writeFileSync(join(root, "components.json"), JSON.stringify({ aliases: { components: "@/components", ui: "@/components/ui" }, registries: registries ? { "@reactbits-pro": { url: "x" } } : {} }));
  return root;
}
const write = (file, content) => ({ tool_name: "Write", tool_input: { file_path: file, content } });
const SEARCHED = JSON.stringify({ type: "tool_use", name: "mcp__plugin_discipline_react-bits-pro__search_library", input: { query: "select" } });
const go = (input, opts = {}) => decide({ session_id: "s1", ...input }, { transcript: SEARCHED, ...opts }).deny;
const TALLY = `export function Range() {\n  return <select className={pro.select} value={v}><option>Last 7 days</option></select>;\n}\n`;

test("a native select in a dashboard block is refused, naming the system's Select (Tally's case)", () => {
  const r = repo();
  const deny = go(write(join(r, "src/dashboard/blocks/range.tsx"), TALLY));
  assert.match(deny, /^system-source-gate: this edit builds by hand/);
  assert.match(deny, /src\/dashboard\/blocks\/range\.tsx:2 renders <select>; the system ships Select/);
  assert.match(deny, /react-bits-pro MCP/);
});

test("beyond the dropdown: controls, surfaces, tables, states and charts are each named with what the system ships", () => {
  const text = [
    '<div role="menu">', "<dialog open>", "<details>", '<input type="checkbox" />', '<input type="date"/>', '<input placeholder="Search" />',
    "<textarea />", "<button onClick={go}>", '<input type="hidden" />', "<table>", '<div role="tablist">',
    '<div className="rounded-xl border bg-card p-6 shadow-sm">',
    '<aside className="fixed inset-y-0 w-64 border-r bg-sidebar">',
    '<span className="rounded-full border px-2 text-xs">',
    '<a href="/x" className="inline-flex h-9 items-center rounded-md bg-primary px-4">',
    '<div className="h-4 w-32 animate-pulse rounded bg-muted" />', '<div className="h-px bg-border" />',
    '<svg viewBox="0 0 100 40">{data.map((d, i) => <rect key={i} x={i * 10} height={d.v} />)}</svg>',
    '<div className="flex items-center gap-2">', '<SelectTrigger className="w-40" />', "<Card>", '<div className="rounded-md bg-muted">',
  ].join("\n");
  assert.deepEqual(rawUi(text).map((c) => `${c.line} ${c.kind}`), [
    "1 menu", "2 dialog", "3 details", "4 checkbox", "5 date", "6 input", "7 textarea", "8 button", "10 table", "11 tablist",
    "12 card", "13 sidebar", "14 badge", "15 link-button", "16 skeleton", "17 separator", "18 chart",
  ]);
  // Not findings, from shadcn's own v4 app: a QR code drawn as fixed cells, and its framed panel inside the system's Card.
  const qr = '<Card>\n<div className="rounded-xl border bg-white p-4">\n<svg viewBox="0 0 21 21">{cells.map((row, y) => [...row].map((c, x) => <rect key={x} x={x} y={y} width="1" height="1" />))}</svg>\n</div>\n</Card>';
  assert.deepEqual(rawUi(qr), []);
  assert.match(rawUi("import { LineChart } from \"recharts\";\n<LineChart />")[0].what, /Recharts without the system's ChartContainer/);
  assert.equal(rawUi("import { LineChart } from \"recharts\";\n<ChartContainer><LineChart /></ChartContainer>").length, 0);
});

test("a multi-line tag is read whole, its cn() classes included", () => {
  const text = `<div\n  className={cn(\n    "rounded-lg border bg-card",\n    open && "p-4 shadow"\n  )}\n>`;
  assert.deepEqual(rawUi(text).map((c) => `${c.line} ${c.kind}`), ["1 card"]);
});

test("the system's own files, a primitives wrapper, tests and a repo with no system pass", () => {
  const r = repo();
  assert.equal(go(write(join(r, "src/dashboard/components/ui/native-select.tsx"), TALLY)), null);
  assert.equal(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), '<aside className="fixed w-64 border-r bg-sidebar">')), null);
  assert.equal(go(write(join(r, "src/dashboard/blocks/menu.tsx"), `import * as M from "@radix-ui/react-dropdown-menu";\n<div role="menu" />`)), null);
  assert.equal(go(write(join(r, "src/dashboard/blocks/range.test.tsx"), TALLY)), null);
  assert.equal(go(write(join(repo({ system: false }), "src/dashboard/blocks/range.tsx"), TALLY)), null);
});

test("only what an edit adds counts; a marked exception with a reason passes, a bare mark does not", () => {
  const r = repo();
  const file = join(r, "src/dashboard/blocks/range.tsx");
  writeFileSync(file, TALLY);
  assert.equal(go({ tool_name: "Edit", tool_input: { file_path: file, old_string: "Last 7 days", new_string: "Last 30 days" } }), null);
  assert.match(go({ tool_name: "Edit", tool_input: { file_path: file, old_string: "</select>;", new_string: "</select><table />;" } }), /renders <table>/);
  const marked = `{/* system-exempt: borderless sidebar site picker, Jarrad agreed native (TY-67) */}\n<select />`;
  assert.equal(go(write(join(r, "src/dashboard/site.tsx"), marked)), null);
  assert.match(go(write(join(r, "src/dashboard/site.tsx"), "{/* system-exempt: */}\n<select />")), /renders <select>/);
});

test("look first: a thread's first UI in a registry repo is held until it has searched the system, once a thread", () => {
  const r = repo();
  const input = { session_id: "s2", ...write(join(r, "src/dashboard/blocks/empty.tsx"), "<Card><CardContent>No visits yet</CardContent></Card>") };
  const first = decide(input, { transcript: "", state: {}, now: 1 });
  assert.match(first.deny, /first UI in a repo that installs @reactbits-pro, and the thread has not searched it/);
  assert.equal(decide(input, { transcript: "", state: first.state, now: 2 }).deny, null, "held once only");
  assert.equal(decide(input, { transcript: SEARCHED, state: {}, now: 1 }).deny, null);
  assert.equal(decide(input, { transcript: null, state: {}, now: 1 }).deny, null, "no transcript: pass");
  const shadcn = JSON.stringify({ type: "tool_use", name: "Bash", input: { command: "npx shadcn@latest search @reactbits-pro -q table" } });
  assert.equal(looked(shadcn), true);
  assert.equal(looked(JSON.stringify({ type: "tool_use", name: "Bash", input: { command: "ls components/ui" } })), false);
  assert.equal(decide(input, { sys: { root: r, components: "components", registries: [] }, transcript: "", state: {} }).deny, null, "no registries: no look hold");
});

test("the hook refuses through Claude Code's PreToolUse output, and passes silently otherwise", () => {
  const r = repo();
  const t = join(r, "t.jsonl");
  writeFileSync(t, SEARCHED + "\n");
  const run = (input) => spawnSync(process.execPath, [join(here, "system-source-gate.mjs")], { input: JSON.stringify({ session_id: "s3", transcript_path: t, ...input }), encoding: "utf8", env: { ...process.env, HOME: r } });
  const out = run(write(join(r, "src/dashboard/blocks/range.tsx"), TALLY));
  assert.equal(out.status, 0);
  assert.equal(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.equal(run(write(join(r, "src/dashboard/blocks/range.tsx"), "<Select />")).stdout, "");
  assert.equal(run({ tool_name: "Bash", tool_input: { command: "ls" } }).stdout, "");
});

test("the repo check lists what is already in place and skips the system's own (exit 1, then 0 when clean, 3 without a system)", () => {
  const r = repo();
  writeFileSync(join(r, "src/dashboard/blocks/range.tsx"), TALLY);
  writeFileSync(join(r, "src/dashboard/blocks/grid.tsx"), "<div>\n<table>\n</table></div>");
  writeFileSync(join(r, "src/dashboard/components/ui/select.tsx"), "<select />");
  assert.deepEqual(checkRepo(r).map((f) => `${f.file}:${f.line} ${f.what}`).sort(), ["src/dashboard/blocks/grid.tsx:2 <table>", "src/dashboard/blocks/range.tsx:2 <select>"]);
  const cli = (p) => spawnSync(process.execPath, [join(here, "..", "scripts", "system-source-check.mjs"), "--repo", p], { encoding: "utf8" });
  assert.equal(cli(r).status, 1);
  const clean = repo();
  writeFileSync(join(clean, "src/dashboard/blocks/range.tsx"), "<Select><SelectTrigger /></Select>");
  assert.equal(cli(clean).status, 0);
  assert.equal(cli(repo({ system: false })).status, 3);
});
