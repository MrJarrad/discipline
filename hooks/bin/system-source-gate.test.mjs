// Run: node --test hooks/bin/system-source-gate.test.mjs (DISC-519)
// Jarrad, 14 Dec 2026, on Tally's native selects: "we haven't actually used the component available already", then "i think we
// need to broaden this in discipline and in the not for tally. the dropdown is just an example". In a repo that installs a design
// system: a native control is refused with the component to use; a new UI file must record the system pieces it imports (or a
// custom piece and why); a new UI file needs a search of the system since the last one; files written through Bash meet the same
// rules at commit. shadcn's ui folder, installed registry files, tests and repos with no system pass.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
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
// A vault with real rows and a ruling, so a custom piece's citation is checked against it (set before the first citation).
const vault = mkdtempSync(join(tmpdir(), "system-source-vault-"));
mkdirSync(join(vault, "projects/tally"), { recursive: true });
mkdirSync(join(vault, "fleet/rulings"), { recursive: true });
writeFileSync(join(vault, "projects/tally/tally-backlog.md"), "| TY-12 | journey graph | 2026-12-14 | open |  |\n| TY-67 | site picker | 2026-12-14 | open |  |\n");
writeFileSync(join(vault, "fleet/rulings/2026-12-14-ui-comes-from-the-system.md"), "x");
process.env.DISCIPLINE_VAULT_ROOT = vault;
after(() => { for (const d of [...made, vault]) rmSync(d, { recursive: true, force: true }); });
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

test("the record must be true: each piece imported from the system, each registry item from its installed file, a custom piece citing his agreement", () => {
  const r = repo();
  const sys = { root: r, uiAlias: "@/components/ui", ui: "components/ui", components: "components", registries: ["@reactbits-pro"], icons: "lucide-react" };
  const at = { file: join(r, "src/dashboard/blocks/x.tsx") };
  writeFileSync(join(r, "src/dashboard/components/blocks/app-shell-9.tsx"), "// system: installed @reactbits-pro/app-shell-9\nexport default () => <aside />;");
  writeFileSync(join(r, "src/dashboard/blocks/my-card.tsx"), "export const Card = () => <div />;");
  assert.equal(headerProblem(CARD, sys, true, at), null);
  assert.match(headerProblem("// system: Card, Table\nimport { Card } from '@/components/ui/card';\n<Card />", sys, true, at), /names Table \(not imported\)/);
  const shell = "/* system: @reactbits-pro/app-shell-9, Button, ChevronDown */\nimport AppShell from '@/components/blocks/app-shell-9';\nimport { Button } from '@/components/ui/button';\nimport { ChevronDown } from 'lucide-react';\n<AppShell />";
  assert.equal(headerProblem(shell, sys, true, at), null);
  assert.match(headerProblem(shell.replace("app-shell-9'", "app-shell-1'"), sys, true, at), /@reactbits-pro\/app-shell-9 \(no import from it\)/);
  // Review round 2, amber A: a name imported from anywhere passed. A local Card is not the system's.
  assert.match(headerProblem("// system: Card\nimport { Card } from './my-card';\n<Card />", sys, true, at), /Card \(imported from \.\/my-card, which is not the design system/);
  assert.match(headerProblem("// system: Button\nimport { Button } from '@/blocks/my-card';\n<Button />", sys, true, at), /not the design system/);
  assert.match(headerProblem("// system: a nice card\n<div />", sys, true, at), /"a nice card" \(name a component/);
  assert.match(headerProblem("// custom: canvas\n<canvas />", sys, true, at), /custom:` entry that does not say what it is and why and cite/);
  assert.match(headerProblem("// custom: my own dropdown menu\n<div />", sys, true, at), /cite where the operator agreed it/, "a custom piece cites his agreement");
  assert.equal(headerProblem("// custom: journey graph, no system piece draws a node graph (TY-12)\n<svg />", sys, true, at), null);
  assert.equal(headerProblem("// custom: borderless picker, see [[2026-12-14-ui-comes-from-the-system]]\n<svg />", sys, true, at), null);
  // Delta review, amber 2: the citation's form alone passed (UTF-8, a made-up XX-1). It must be a real row or ruling.
  assert.match(headerProblem("// custom: my own dropdown, encoded as UTF-8\n<div />", sys, true, at), /that exists in the vault/);
  assert.match(headerProblem("// custom: my own dropdown, agreed in XX-1\n<div />", sys, true, at), /that exists in the vault/);
  assert.match(headerProblem("// system: installed @acme/thing\n<div />", sys, true, at), /not a registry item of this repo/);
  assert.equal(header('const themes = {\n  system: "System",\n};'), null, "an object key is code, not a record");
});

test("shadcn's ui folder, a file the thread installed, tests and a repo with no system pass; a claimed install that never happened does not", () => {
  const r = repo();
  const native = "<select />";
  const shell = `// system: installed @reactbits-pro/app-shell-1\n<aside><button /></aside>`;
  assert.equal(go(write(join(r, "src/dashboard/components/ui/native-select.tsx"), native), { transcript: call("Bash", { command: "npx shadcn@latest add select" }) }), null);
  // Delta review, amber 1: the ui folder was trusted for any new file. A new one the thread did not install is not a primitive.
  assert.match(go(write(join(r, "src/dashboard/components/ui/site-select.tsx"), native)), /new in the ui folder .* not a primitive the thread installed/);
  // Round 3, amber 1: any add let any new file in. After `add button`, a hand-built site-select is still refused; button passes.
  assert.match(go(write(join(r, "src/dashboard/components/ui/site-select.tsx"), native), { transcript: call("Bash", { command: "npx shadcn@latest add button" }) }), /not a primitive the thread installed/);
  assert.equal(go(write(join(r, "src/dashboard/components/ui/table.tsx"), "<table />"), { transcript: call("Bash", { command: "npx shadcn@latest add data-table -p src/dashboard/components/ui" }) }), null, "a dependency the add brought in");
  writeFileSync(join(r, "src/dashboard/components/ui/select.tsx"), native);
  assert.equal(go({ tool_name: "Edit", tool_input: { file_path: join(r, "src/dashboard/components/ui/select.tsx"), old_string: "<select />", new_string: "<select required />" } }, { transcript: "" }), null, "editing a primitive is fine");
  const added = call("mcp__plugin_discipline_react-bits-pro__install_command", { name: "app-shell-1" });
  assert.equal(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), shell), { transcript: added }), null);
  // Review round 2, amber B: any slug excused any file. The thread must have installed it, and the file must be that item's.
  assert.match(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), shell)), /the thread has not installed it/);
  assert.match(go(write(join(r, "src/dashboard/blocks/range.tsx"), "// system: installed @reactbits-pro/app-shell-1\n<select />"), { transcript: added }), /sits outside components\/, where the registry writes/);
  assert.equal(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), shell), { transcript: call("Bash", { command: "npx shadcn@latest add @reactbits-pro/app-shell-1" }) }), null);
  // Delta review, amber 2: a text match counted. An echo, a dry run or a failed add is not an install.
  for (const command of ["echo npx shadcn add @reactbits-pro/app-shell-1", "npx shadcn@latest add @reactbits-pro/app-shell-1 --dry-run"])
    assert.match(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), shell), { transcript: call("Bash", { command }) }), /has not installed it/, command);
  const failed = [JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npx shadcn@latest add @reactbits-pro/app-shell-1" } }] } }),
    JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "403" }] } })].join("\n");
  assert.match(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), shell), { transcript: failed }), /has not installed it/, "a failed add");
  // Delta review, red 1: a block installed before this thread (Tally's App Shell 1) gets its record by an edit adding only that line.
  const before = join(r, "src/dashboard/components/blocks/app-shell-9.tsx");
  writeFileSync(before, "// React Bits Pro App Shell 9 (`@reactbits-pro/app-shell-9`), fitted to the app.\nexport default () => <aside><button /></aside>;\n");
  const mark = (extra = "") => ({ tool_name: "Edit", tool_input: { file_path: before, old_string: "export default", new_string: `// system: installed @reactbits-pro/app-shell-9\nexport default${extra}` } });
  assert.equal(go(mark(), { transcript: "" }), null);
  assert.match(go(mark(" /* and a change */"), { transcript: "" }), /has not installed it/, "the record and a change together are not just the record");
  // Round 3, red 1: a bare record line relabelled any file. It must sit where the registry writes, and name the item already
  // or cite the row that records the install.
  const app = join(r, "src/dashboard/App.tsx");
  writeFileSync(app, "export const App = () => <select />;\n");
  const relabel = (f, item, note = "") => ({ tool_name: "Edit", tool_input: { file_path: f, old_string: "export const", new_string: `// system: installed ${item}${note}\nexport const` } });
  assert.match(go(relabel(app, "app"), { transcript: "" }), /sits outside components\//);
  const chat = join(r, "src/dashboard/components/chat.tsx");
  writeFileSync(chat, "export const Chat = () => <button />;\n");
  assert.match(go(relabel(chat, "@reactbits-pro/chat"), { transcript: "" }), /does not name that item/, "an app file in the components folder");
  assert.match(go(relabel(chat, "@reactbits-pro/chat", " (XX-1)"), { transcript: "" }), /does not name that item/, "a made-up row");
  const count = join(r, "src/dashboard/components/react-bits/CountUp.tsx");
  mkdirSync(dirname(count), { recursive: true });
  writeFileSync(count, "export const CountUp = () => <span />;\n");
  assert.equal(go(relabel(count, "@reactbits-pro/count-up", " (TY-67)"), { transcript: "" }), null, "an earlier install with its row cited");
  assert.match(go(write(join(r, "src/dashboard/components/blocks/app-shell-1.tsx"), `<aside><button /></aside>`)), /renders <button>/);
  assert.equal(go(write(join(r, "src/dashboard/blocks/range.test.tsx"), native)), null);
  assert.equal(go(write(join(repo({ system: false }), "src/dashboard/blocks/range.tsx"), native)), null);
});

test("other layouts: SvelteKit's $lib ui folder and a monorepo's shared ui package are the system's own, an app beside it is not", () => {
  // Review round 2, amber C: only @/, ~/ and #/ aliases were read, so these primitives were judged.
  const sk = repo({ system: false });
  mkdirSync(join(sk, "src/lib/components/ui/select"), { recursive: true });
  writeFileSync(join(sk, "components.json"), JSON.stringify({ aliases: { components: "$lib/components", ui: "$lib/components/ui" } }));
  assert.equal(go(write(join(sk, "src/lib/components/ui/select/select.svelte"), "<select></select>"), { transcript: call("Bash", { command: "npx shadcn@latest add select" }) }), null);
  const mono = repo({ system: false });
  mkdirSync(join(mono, "packages/ui/src/components"), { recursive: true });
  mkdirSync(join(mono, "apps/web/components"), { recursive: true });
  writeFileSync(join(mono, "packages/ui/package.json"), JSON.stringify({ name: "@workspace/ui" }));
  writeFileSync(join(mono, "packages/ui/components.json"), JSON.stringify({ aliases: { components: "@workspace/ui/components", ui: "@workspace/ui/components" } }));
  writeFileSync(join(mono, "apps/web/components.json"), JSON.stringify({ aliases: { components: "@/components", ui: "@workspace/ui/components" } }));
  assert.equal(go(write(join(mono, "packages/ui/src/components/button.tsx"), "<button />"), { transcript: call("Bash", { command: "npx shadcn@latest add select" }) }), null);
  assert.match(go(write(join(mono, "apps/web/components/nav.tsx"), "<button />")), /renders <button>/);
  assert.equal(go(write(join(mono, "apps/web/components/nav.tsx"), "// system: Button\nimport { Button } from '@workspace/ui/components/button';\n<Button />")), null);
  // Delta review, note 1: an `@components/ui` alias, or a bare `components/ui`, named no folder.
  const at = repo({ system: false });
  mkdirSync(join(at, "components/ui"), { recursive: true });
  writeFileSync(join(at, "components.json"), JSON.stringify({ aliases: { ui: "@components/ui" } }));
  assert.equal(go(write(join(at, "components/ui/select.tsx"), "<select />"), { transcript: call("Bash", { command: "npx shadcn@latest add select" }) }), null);
});

test("only what an edit adds counts; a file with no record keeps working until it becomes UI; a marked exception needs a reason", () => {
  const r = repo();
  const file = join(r, "src/dashboard/blocks/range.tsx");
  writeFileSync(file, "export const R = () => <select><option>Last 7 days</option></select>;\n");
  assert.equal(go({ tool_name: "Edit", tool_input: { file_path: file, old_string: "Last 7 days", new_string: "Last 30 days" } }), null);
  assert.match(go({ tool_name: "Edit", tool_input: { file_path: file, old_string: "</select>;", new_string: "</select><table />;" } }), /renders <table>/);
  const recorded = join(r, "src/dashboard/blocks/empty.tsx");
  writeFileSync(recorded, CARD);
  assert.match(go({ tool_name: "Edit", tool_input: { file_path: recorded, old_string: "CardContent }", new_string: "}" } }), /names CardContent \(not imported\)/, "a record is kept true");
  // Review round 2, amber E: a stub with no markup, then markup edited in, skipped the record and the search.
  const stub = join(r, "src/dashboard/blocks/stub.tsx");
  writeFileSync(stub, "export const S = () => null;\n");
  assert.match(decide({ session_id: "s9", tool_name: "Edit", tool_input: { file_path: stub, old_string: "null", new_string: "<div className=\"rounded border p-4\">hi</div>" } }, { transcript: "", state: {} }).deny, /stub\.tsx records no `system:` line.*has not searched/s);
  const commented = join(r, "src/dashboard/blocks/commented.tsx");
  writeFileSync(commented, "// renders <Thing /> later\nexport const S = () => null;\n");
  assert.match(go({ tool_name: "Edit", tool_input: { file_path: commented, old_string: "null", new_string: "<div>hi</div>" } }), /commented\.tsx records no `system:` line/, "markup in a comment is not UI");
  const marked = `// system: Card\nimport { Card } from "@/components/ui/card";\n{/* system-exempt: borderless sidebar site picker, Jarrad agreed native (TY-67) */}\n<Card><select /></Card>`;
  assert.equal(go(write(join(r, "src/dashboard/site.tsx"), marked)), null);
  assert.match(go(write(join(r, "src/dashboard/site.tsx"), marked.replace(/system-exempt: [^*]*/, "system-exempt: "))), /renders <select>/);
  assert.match(go(write(join(r, "src/dashboard/site.tsx"), "// system: Card\nimport { Card } from '@/components/ui/card';\nconst a = 1; // system-exempt: two lines up\n<Card><select /></Card>")), /renders <select>/, "the mark covers only its line or a comment line just above");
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

test("files written through Bash meet the same rules at commit: staged natives, a new file's record, and what the command stages first", () => {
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
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "clean");
  // Review round 2, amber D: the gate runs before the command, so `git add -A && git commit` and `commit -a` staged nothing yet.
  writeFileSync(join(r, "src/dashboard/blocks/late.tsx"), "export const L = () => <div><select /></div>;\n");
  assert.ok(stagedSystemProblems(r, { command: "git add -A && git commit -m x" }).some((p) => /late\.tsx:1 renders <select>/.test(p)));
  assert.ok(stagedSystemProblems(join(r, "src"), { command: "git add dashboard/blocks/late.tsx && git commit -m x" }).some((p) => /late\.tsx/.test(p)), "a pathspec from a subfolder");
  assert.deepEqual(stagedSystemProblems(r, { command: "git add src/dashboard/components && git commit -m x" }), [], "a path that leaves it out");
  writeFileSync(join(r, "src/dashboard/blocks/range.tsx"), CARD.replace("No visits yet", "<table />"));
  assert.ok(stagedSystemProblems(r, { command: "git commit -am x" }).some((p) => /range\.tsx:\d renders <table>/.test(p)), "commit -a takes tracked changes");
  // Delta review, amber 3: other forms that stage on the way to the commit.
  assert.ok(stagedSystemProblems(r, { command: "git stage -A && git commit -m x" }).some((p) => /late\.tsx/.test(p)));
  // A commit naming paths takes their working-tree text (tracked files: git refuses an untracked path there).
  for (const command of ["git commit -m x src/dashboard/blocks/range.tsx", "git commit -m x -- src/dashboard/blocks/range.tsx", "git commit -i -m x src/dashboard/blocks/range.tsx"])
    assert.ok(stagedSystemProblems(r, { command }).some((p) => /range\.tsx:\d renders <table>/.test(p)), command);
  g("add", "src/dashboard/blocks/late.tsx");
  g("rm", "-q", "--cached", "src/dashboard/blocks/late.tsx");
  assert.ok(stagedSystemProblems(join(r, "src/dashboard/components"), { command: "git add -A && git commit -m x" }).some((p) => /late\.tsx/.test(p)), "-A from a subfolder stages the whole tree");
  // Delta review, note 3: a file moved with plain mv keeps its history, so an unrecorded file is not judged new.
  const m = repo({ git: true });
  const gm = (...a) => spawnSync("git", ["-C", m, ...a], { encoding: "utf8" });
  writeFileSync(join(m, "src/dashboard/blocks/old-name.tsx"), "export const O = () => <div>legacy</div>;\n");
  gm("add", "-A"); gm("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "base");
  mkdirSync(join(m, "src/dashboard/pages"), { recursive: true });
  renameSync(join(m, "src/dashboard/blocks/old-name.tsx"), join(m, "src/dashboard/pages/old-name.tsx"));
  assert.deepEqual(stagedSystemProblems(m, { command: "git add -A && git commit -m mv" }), []);
  // Round 3, amber 2: a name match alone kept a deleted file's history. An unrelated new file of the same name is new.
  writeFileSync(join(m, "src/dashboard/pages/old-name.tsx"), "export const Other = () => <section><h2>new</h2><p>unrelated</p></section>;\n");
  assert.ok(stagedSystemProblems(m, { command: "git add -A && git commit -m mv" }).some((p) => /old-name\.tsx records no `system:` line/.test(p)));
  // Round 3, note 1: update-index stages too.
  writeFileSync(join(m, "src/dashboard/blocks/new.tsx"), "export const N = () => <div><select /></div>;\n");
  assert.ok(stagedSystemProblems(m, { command: "git update-index --add src/dashboard/blocks/new.tsx && git commit -m x" }).some((p) => /new\.tsx:1 renders <select>/.test(p)));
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
