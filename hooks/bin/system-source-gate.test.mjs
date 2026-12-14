// Run: node --test hooks/bin/system-source-gate.test.mjs (DISC-518)
// Jarrad, 14 Dec 2026, on Tally's native selects: "we haven't actually used the component available already", then "i think we
// need to broaden this in discipline and in the not for tally. the dropdown is just an example". In a repo that installs a design
// system: a native control is refused with the component to use; a new UI file must record the system pieces it imports (or a
// custom piece and why); a new UI file needs a search of the system since the last one; files written through Bash meet the same
// rules at commit. shadcn's ui folder, installed registry files, tests and repos with no system pass.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decide, lookups } from "./system-source-gate.mjs";
import { rawUi, header, headerProblem } from "../scripts/lib/system-source-lib.mjs";
import { stagedSystemProblems } from "../scripts/lib/system-source-staged.mjs";
import { checkRepo } from "../scripts/system-source-check.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
// Tally's layout: components.json aliases resolve under src/dashboard; shadcn's primitives in components/ui, Pro's blocks beside.
function repo({ system = true, git = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "system-source-"));
  made.push(root);
  if (git) spawnSync("git", ["init", "-q", root]); else mkdirSync(join(root, ".git"));
  for (const d of ["src/dashboard/components/ui", "src/dashboard/components/blocks", "src/dashboard/blocks"]) mkdirSync(join(root, d), { recursive: true });
  if (system) writeFileSync(join(root, "components.json"), JSON.stringify({ aliases: { components: "@/components", ui: "@/components/ui" }, registries: { "@reactbits-pro": { url: "x" } } }));
  return root;
}
const write = (file, content) => ({ tool_name: "Write", tool_input: { file_path: file, content } });
const call = (name, input = {}) => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", name, input }] } });
const SEARCHED = call("mcp__plugin_discipline_react-bits-pro__search_library", { query: "select" });
const go = (input, opts = {}) => decide({ session_id: "s1", ...input }, { transcript: SEARCHED, ...opts }).deny;
const CARD = `/* system: Card, CardContent */\nimport { Card, CardContent } from "@/components/ui/card";\nexport const Empty = () => <Card><CardContent>No visits yet</CardContent></Card>;\n`;
const TALLY = `// system: Card\nimport { Card } from "@/components/ui/card";\nexport function Range() {\n  return <Card><select value={v}><option>Last 7 days</option></select></Card>;\n}\n`;

test("a native select in a dashboard block is refused, naming the system's Select (Tally's case)", () => {
  const r = repo();
  const deny = go(write(join(r, "src/dashboard/blocks/range.tsx"), TALLY));
  assert.match(deny, /^system-source-gate: UI in this repo comes from its design system \(@reactbits-pro\)/);
  assert.match(deny, /src\/dashboard\/blocks\/range\.tsx:4 renders <select>; the system ships Select/);
  assert.match(deny, /react-bits-pro MCP/);
});

test("beyond the dropdown: native controls, widget roles and a bare Recharts each name what the system ships", () => {
  const text = ['<div role="menu">', "<dialog open>", "<details>", '<input type="checkbox" />', '<input type="date"/>', '<input placeholder="Search" />',
    "<textarea />", "<button onClick={go}>", '<input type="hidden" />', "<table>", '<div role="tablist">', "<hr />", "<SelectTrigger />"].join("\n");
  assert.deepEqual(rawUi(text).map((c) => `${c.line} ${c.kind}`), ["1 menu", "2 dialog", "3 details", "4 checkbox", "5 date", "6 input", "7 textarea", "8 button", "10 table", "11 tablist", "12 separator"]);
  assert.match(rawUi('import { LineChart } from "recharts";\n<LineChart />')[0].what, /Recharts without the system's ChartContainer/);
  assert.equal(rawUi('import { LineChart } from "recharts";\n<ChartContainer><LineChart /></ChartContainer>').length, 0);
  assert.equal(rawUi("Use a select:\n```tsx\n<select />\n```\n").length, 0, "fenced code in markdown is an example, not UI");
});

test("hand-built UI no pattern names (a card from divs) is refused as a new file with no record of what it composes", () => {
  const r = repo();
  const div = 'export const Stat = () => <div className="rounded-xl border bg-card p-6 shadow-sm">42</div>;\n';
  assert.match(go(write(join(r, "src/dashboard/blocks/stat.tsx"), div)), /stat\.tsx records no `system:` line/);
  assert.equal(go(write(join(r, "src/dashboard/blocks/stat.tsx"), CARD)), null);
});

test("the record must be true: each named component imported, each registry item imported from, a custom piece with its why", () => {
  const sys = { root: "/r", ui: "components/ui", registries: ["@reactbits-pro"] };
  assert.equal(headerProblem(CARD, sys, true), null);
  assert.match(headerProblem("// system: Card, Table\nimport { Card } from '@/components/ui/card';\n<Card />", sys, true), /names Table \(not imported\)/);
  const shell = "/* system: @reactbits-pro/app-shell-9, Button */\nimport AppShell from '@/components/blocks/app-shell-9';\nimport { Button } from '@/components/ui/button';\n<AppShell />";
  assert.equal(headerProblem(shell, sys, true), null);
  assert.match(headerProblem(shell.replace("app-shell-9'", "app-shell-1'"), sys, true), /@reactbits-pro\/app-shell-9 \(no import from it\)/);
  assert.match(headerProblem("// system: a nice card\n<div />", sys, true), /"a nice card" \(name a component/);
  assert.match(headerProblem("// custom: canvas\n<canvas />", sys, true), /custom:` entry without what it is and why/);
  assert.equal(headerProblem("// custom: journey graph, no system piece draws a node graph (TY-12)\n<svg />", sys, true), null);
  assert.match(headerProblem("// system: installed @acme/thing\n<div />", sys, true), /not a registry item of this repo/);
  assert.equal(header('const themes = {\n  system: "System",\n};'), null, "an object key is code, not a record");
});

test("shadcn's ui folder, an installed registry file, tests and a repo with no system pass; Pro's block folder does not by path", () => {
  const r = repo();
  const native = "<select />";
  assert.equal(go(write(join(r, "src/dashboard/components/ui/native-select.tsx"), native)), null);
  assert.equal(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), `// system: installed @reactbits-pro/app-shell-1\n<aside><button /></aside>`)), null);
  assert.match(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), `<aside><button /></aside>`)), /renders <button>/);
  assert.equal(go(write(join(r, "src/dashboard/blocks/range.test.tsx"), native)), null);
  assert.equal(go(write(join(repo({ system: false }), "src/dashboard/blocks/range.tsx"), native)), null);
});

test("only what an edit adds counts; a file with no record keeps working until it is made anew; a marked exception needs a reason", () => {
  const r = repo();
  const file = join(r, "src/dashboard/blocks/range.tsx");
  writeFileSync(file, "export const R = () => <select><option>Last 7 days</option></select>;\n");
  assert.equal(go({ tool_name: "Edit", tool_input: { file_path: file, old_string: "Last 7 days", new_string: "Last 30 days" } }), null);
  assert.match(go({ tool_name: "Edit", tool_input: { file_path: file, old_string: "</select>;", new_string: "</select><table />;" } }), /renders <table>/);
  const recorded = join(r, "src/dashboard/blocks/empty.tsx");
  writeFileSync(recorded, CARD);
  assert.match(go({ tool_name: "Edit", tool_input: { file_path: recorded, old_string: "CardContent }", new_string: "}" } }), /names CardContent \(not imported\)/, "a record is kept true");
  const marked = `// system: Card\nimport { Card } from "x";\n{/* system-exempt: borderless sidebar site picker, Jarrad agreed native (TY-67) */}\n<Card><select /></Card>`;
  assert.equal(go(write(join(r, "src/dashboard/site.tsx"), marked)), null);
  assert.match(go(write(join(r, "src/dashboard/site.tsx"), marked.replace(/system-exempt: [^*]*/, "system-exempt: "))), /renders <select>/);
  assert.match(go(write(join(r, "src/dashboard/site.tsx"), "// system: Card\nimport { Card } from 'x';\nconst a = 1; // system-exempt: two lines up\n<Card><select /></Card>")), /renders <select>/, "the mark covers only its line or a comment line just above");
});

test("search first: each new UI file needs a lookup of the system since the last one, and a retry without one is refused again", () => {
  const r = repo();
  const input = (n) => ({ session_id: "s2", ...write(join(r, `src/dashboard/blocks/empty-${n}.tsx`), CARD) });
  const first = decide(input(1), { transcript: "", state: {} });
  assert.match(first.deny, /new UI and the thread has not searched the system since it started/);
  assert.match(decide(input(1), { transcript: "", state: first.state }).deny, /has not searched/, "a retry is refused too");
  const ok = decide(input(1), { transcript: SEARCHED, state: {} });
  assert.equal(ok.deny, null);
  assert.match(decide(input(2), { transcript: SEARCHED, state: ok.state }).deny, /since its last new UI file/, "one search covers one new file");
  assert.equal(decide(input(2), { transcript: `${SEARCHED}\n${call("Bash", { command: "npx shadcn@latest search @reactbits-pro -q table" })}`, state: ok.state }).deny, null);
  assert.equal(decide(input(1), { transcript: null, state: {} }).deny, null, "no transcript: the hold is not made");
  assert.equal(lookups(call("Bash", { command: "npx shadcn@latest add select" })), 0, "an install is not a search");
  assert.equal(lookups(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", content: '"tool_use" mcp__x_react-bits-pro__search_library' }] } })), 0, "a mention is not a call");
  const edit = { session_id: "s2", tool_name: "Edit", tool_input: { file_path: join(r, "src/dashboard/blocks/empty-1.tsx"), old_string: "No visits", new_string: "No sessions" } };
  writeFileSync(edit.tool_input.file_path, CARD);
  assert.equal(decide(edit, { transcript: "", state: {} }).deny, null, "editing an existing file needs no new search");
});

test("the hook refuses through Claude Code's PreToolUse output, and passes silently otherwise", () => {
  const r = repo();
  const t = join(r, "t.jsonl");
  writeFileSync(t, SEARCHED + "\n");
  const run = (input) => spawnSync(process.execPath, [join(here, "system-source-gate.mjs")], { input: JSON.stringify({ session_id: "s3", transcript_path: t, ...input }), encoding: "utf8", env: { ...process.env, HOME: r } });
  const out = run(write(join(r, "src/dashboard/blocks/range.tsx"), TALLY));
  assert.equal(out.status, 0);
  assert.equal(JSON.parse(out.stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.equal(run(write(join(r, "src/dashboard/blocks/empty.tsx"), CARD)).stdout, "");
  assert.match(run(write(join(r, "src/dashboard/blocks/empty-2.tsx"), CARD)).stdout, /has not searched/, "the count is remembered between calls");
  assert.equal(run({ tool_name: "Bash", tool_input: { command: "ls" } }).stdout, "");
});

test("files written through Bash meet the same rules at commit: staged natives and a new file's record", () => {
  const r = repo({ git: true });
  const g = (...a) => spawnSync("git", ["-C", r, ...a], { encoding: "utf8" });
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "base");
  writeFileSync(join(r, "src/dashboard/blocks/range.tsx"), "export const R = () => <div><select /></div>;\n");
  writeFileSync(join(r, "src/dashboard/components/ui/select.tsx"), "<select />");
  g("add", "-A");
  const problems = stagedSystemProblems(r);
  assert.ok(problems.some((p) => /range\.tsx:1 renders <select>/.test(p)), problems.join("\n"));
  assert.ok(problems.some((p) => /range\.tsx records no `system:` line/.test(p)));
  assert.ok(!problems.some((p) => /components\/ui\/select/.test(p)), "shadcn's ui folder is the system's own");
  writeFileSync(join(r, "src/dashboard/blocks/range.tsx"), CARD);
  g("add", "-A");
  assert.deepEqual(stagedSystemProblems(r), []);
  assert.deepEqual(stagedSystemProblems(repo({ system: false, git: true })), []);
});

test("the repo check lists native controls and false records (exit 1), lists files with no record without failing, 3 with no system", () => {
  const r = repo();
  writeFileSync(join(r, "src/dashboard/blocks/range.tsx"), TALLY);
  writeFileSync(join(r, "src/dashboard/blocks/grid.tsx"), "// system: Table\n<div>\n<table>\n</table></div>");
  writeFileSync(join(r, "src/dashboard/blocks/old.tsx"), "export const Old = () => <div>legacy</div>;");
  writeFileSync(join(r, "src/dashboard/components/ui/select.tsx"), "<select />");
  const res = checkRepo(r);
  assert.deepEqual(res.findings.map((f) => `${f.file}:${f.line} ${f.what}`).sort(), ["src/dashboard/blocks/grid.tsx:3 <table>", "src/dashboard/blocks/range.tsx:4 <select>"]);
  assert.deepEqual(res.records.map((f) => f.file), ["src/dashboard/blocks/grid.tsx"]);
  assert.deepEqual(res.unrecorded, ["src/dashboard/blocks/old.tsx"]);
  const cli = (p) => spawnSync(process.execPath, [join(here, "..", "scripts", "system-source-check.mjs"), "--repo", p], { encoding: "utf8" });
  assert.equal(cli(r).status, 1);
  const clean = repo();
  writeFileSync(join(clean, "src/dashboard/blocks/empty.tsx"), CARD);
  writeFileSync(join(clean, "src/dashboard/blocks/old.tsx"), "export const Old = () => <div>legacy</div>;");
  assert.equal(cli(clean).status, 0);
  assert.equal(cli(repo({ system: false })).status, 3);
  // A monorepo: the system sits in a package, not at the root.
  const mono = repo({ system: false });
  mkdirSync(join(mono, "apps/web/src"), { recursive: true });
  writeFileSync(join(mono, "apps/web/components.json"), "{}");
  writeFileSync(join(mono, "apps/web/src/page.tsx"), "<button />");
  assert.equal(checkRepo(mono).findings[0].file, "src/page.tsx");
});
