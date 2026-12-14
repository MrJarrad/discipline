// Run: node --test hooks/bin/system-source-gate.test.mjs (DISC-519)
// Jarrad, 14 Dec 2026, on Tally's native selects: "we haven't actually used the component available already", then "i think we
// need to broaden this in discipline and in the not for tally. the dropdown is just an example". In a repo that installs a design
// system: a native control is refused with the component to use; a new UI file must record the system pieces it imports (or a
// custom piece and why); a new UI file needs a search of the system since the last one; files written through Bash meet the same
// rules at commit. shadcn's ui folder, tests and repos with no system pass. Nothing else is trusted for where it came from: a block
// installed from React Bits Pro is judged like any file, and counts as the system's when its own imports are (Jarrad's pick,
// 14 Dec: "Drop installed-file trust", after five rounds found a way through every form of that trust).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decide, lookups } from "./system-source-gate.mjs";
import { rawUi, header, headerProblem, forgetComposed } from "../scripts/lib/system-source-lib.mjs";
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
const go = (input, opts = {}) => { forgetComposed(); return decide({ session_id: "s1", ...input }, { transcript: SEARCHED, ...opts }).deny; };
/* A file on disk, as an install or an earlier build left it. */
function install(root, rel, text) {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}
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

test("the record must be true: each piece imported from the system, each registry item from a block composed of the system, a custom piece citing his agreement", () => {
  const r = repo();
  const sys = { root: r, uiAlias: "@/components/ui", ui: "components/ui", components: "components", registries: ["@reactbits-pro"], icons: "lucide-react" };
  const at = { file: join(r, "src/dashboard/blocks/x.tsx") };
  install(r, "src/dashboard/components/blocks/app-shell-9.tsx", "/* system: Button */\nimport { Button } from '@/components/ui/button';\nexport default () => <aside><Button /></aside>;");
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
  assert.match(headerProblem("// system: installed @acme/thing\n<div />", sys, true, at), /a claim nothing trusts/);
  assert.equal(header('const themes = {\n  system: "System",\n};'), null, "an object key is code, not a record");
});

test("shadcn's ui folder, tests and a repo with no system pass; a Pro block is judged like any file and counts when its imports do", () => {
  const r = repo();
  const native = "<select />";
  assert.equal(go(write(join(r, "src/dashboard/components/ui/native-select.tsx"), native)), null, "shadcn's ui folder is the system's own");
  writeFileSync(join(r, "src/dashboard/components/ui/select.tsx"), native);
  assert.equal(go({ tool_name: "Edit", tool_input: { file_path: join(r, "src/dashboard/components/ui/select.tsx"), old_string: "<select />", new_string: "<select required />" } }), null, "editing a primitive is fine");
  // A Pro block, wherever it sits, is judged: its native controls are swapped or marked, and it needs a true record.
  const shell = join(r, "src/dashboard/components/blocks/app-shell-1.tsx");
  assert.match(go(write(shell, "<aside><button /></aside>")), /app-shell-1\.tsx:1 renders <button>/);
  assert.match(go(write(shell, "<aside><button /></aside>")), /records no `system:` line/);
  const fitted = "/* system: Button */\nimport { Button } from '@/components/ui/button';\nexport default () => <aside><Button />\n{/* system-exempt: Pro app-shell-1's own collapse handle (TY-67) */}\n<button /></aside>;";
  assert.equal(go(write(shell, fitted)), null, "a marked native, naming the item and the row");
  // Round 6, amber 2: a hand-written file in the ui folder by a name shadcn does not ship is judged like any file.
  assert.match(go(write(join(r, "src/dashboard/components/ui/site-select.tsx"), native)), /site-select\.tsx:1 renders <select>/);
  // Round 7, amber 1: shadcn's toast item writes ui/toaster.tsx beside ui/toast.tsx; it is a primitive.
  assert.equal(go(write(join(r, "src/dashboard/components/ui/toaster.tsx"), "<ol><li /></ol>")), null, "the CLI's toaster");
  // Round 7, amber 2: a React file inside a primitive's folder is named by itself, not by the folder.
  assert.match(go(write(join(r, "src/dashboard/components/ui/button/fancy-select.tsx"), native)), /fancy-select\.tsx:1 renders <select>/);
  // Round 7, amber 3: the repo check judges a hand-written ui file too (a stub committed first, markup added later).
  writeFileSync(join(r, "src/dashboard/components/ui/site-select.tsx"), "export const S = () => <select />;\n");
  assert.ok(checkRepo(r).findings.some((f) => f.file === "src/dashboard/components/ui/site-select.tsx" && f.what === "<select>"), "checkRepo lists it");
  assert.ok(!checkRepo(r).findings.some((f) => /ui\/(native-select|select)\.tsx$/.test(f.file)), "primitives stay unlisted");
  // Round 7 delta, amber 1: importing that hand-written ui file through the ui alias does not make it the system's.
  const sitePage = "// system: SiteSelect\nimport { SiteSelect } from '@/components/ui/site-select';\nexport default () => <main><SiteSelect /></main>;";
  assert.match(go(write(join(r, "src/dashboard/blocks/site-page.tsx"), sitePage)), /SiteSelect/, "a hand-written ui file through the alias");
  const okPage = "// system: Select\nimport { Select } from '@/components/ui/select';\nexport default () => <main><Select /></main>;";
  assert.equal(go(write(join(r, "src/dashboard/blocks/ok-page.tsx"), okPage)), null, "a primitive through the alias");
  // Round 6, amber 1: a marked exception says why and cites where he agreed it.
  for (const why of ["x", "Jarrad said fine", "agreed in XX-1 by him"])
    assert.match(go(write(join(r, "src/dashboard/blocks/marked.tsx"), `// system: Card\nimport { Card } from '@/components/ui/card';\n<Card><select /> {/* system-exempt: ${why} */}</Card>`)), /renders <select>/, why);
  assert.equal(go(write(join(r, "src/dashboard/blocks/range.test.tsx"), native)), null);
  assert.equal(go(write(join(repo({ system: false }), "src/dashboard/blocks/range.tsx"), native)), null);
});

test("a page composing a block: the block counts as the system's only when its own record is true, names no custom piece and renders no native control", () => {
  const r = repo();
  const sys = { root: r, uiAlias: "@/components/ui", ui: "components/ui", components: "components", registries: ["@reactbits-pro"], icons: "lucide-react" };
  const at = { file: join(r, "src/dashboard/pages/home.tsx") };
  const page = "/* system: @reactbits-pro/app-shell-1 */\nimport AppShell from '@/components/blocks/app-shell-1';\n<AppShell />";
  install(r, "src/dashboard/components/blocks/app-shell-1.tsx", "/* system: Button */\nimport { Button } from '@/components/ui/button';\nexport default () => <aside><Button /></aside>;");
  assert.equal(headerProblem(page, sys, true, at), null);
  forgetComposed();
  install(r, "src/dashboard/components/blocks/app-shell-1.tsx", "/* system: Button\n   custom: collapse rail drawn by hand, see TY-12 */\nimport { Button } from '@/components/ui/button';\nexport default () => <aside><Button /></aside>;");
  assert.match(headerProblem(page, sys, true, at), /not composed of the design system/, "a block with a custom piece is not the system's");
  forgetComposed();
  install(r, "src/dashboard/components/blocks/app-shell-1.tsx", "export default () => <aside><div /></aside>;");
  assert.match(headerProblem(page, sys, true, at), /not composed of the design system/, "a block with no record");
  forgetComposed();
  install(r, "src/dashboard/components/blocks/app-shell-1.tsx", "/* system: Button */\nimport { Button } from '@/components/ui/button';\nexport default () => <aside><Button /><select /></aside>;");
  assert.match(headerProblem(page, sys, true, at), /not composed of the design system/, "a block with a native control");
  // Round 6, red: two pieces from one block, and a diamond, were refused because the second visit read as a cycle.
  forgetComposed();
  install(r, "src/dashboard/components/blocks/stats.tsx", "/* system: Card */\nimport { Card } from '@/components/ui/card';\nexport const StatCard = () => <Card />;\nexport const StatGrid = () => <div><Card /></div>;");
  assert.equal(headerProblem("/* system: StatCard, StatGrid */\nimport { StatCard, StatGrid } from '@/components/blocks/stats';\n<StatGrid><StatCard /></StatGrid>", sys, true, at), null, "two names from one block");
  install(r, "src/dashboard/components/blocks/left.tsx", "/* system: StatCard */\nimport { StatCard } from './stats';\nexport const Left = () => <StatCard />;");
  install(r, "src/dashboard/components/blocks/right.tsx", "/* system: StatCard */\nimport { StatCard } from './stats';\nexport const Right = () => <StatCard />;");
  forgetComposed();
  assert.equal(headerProblem("/* system: Left, Right */\nimport { Left } from '@/components/blocks/left';\nimport { Right } from '@/components/blocks/right';\n<Left /><Right />", sys, true, at), null, "a diamond");
  forgetComposed();
  // Two blocks naming each other do not vouch for each other.
  install(r, "src/dashboard/components/blocks/a.tsx", "/* system: B */\nimport { B } from './b';\nexport const A = () => <B />;");
  install(r, "src/dashboard/components/blocks/b.tsx", "/* system: A */\nimport { A } from './a';\nexport const B = () => <A />;");
  assert.match(headerProblem("/* system: A */\nimport { A } from '@/components/blocks/a';\n<A />", sys, true, at), /not the design system/);
});

test("round 4, red: no comment relabels a file; the old `system: installed` line is refused wherever it sits", () => {
  const r = repo();
  const relabel = (f, item, note = "") => { writeFileSync(f, "export const X = () => <button />;\n"); return { tool_name: "Edit", tool_input: { file_path: f, old_string: "export const", new_string: `// system: installed ${item}${note}\nexport const` } }; };
  // A folder named like the item ("installed components"), an item named in the file's text, a real row cited: each passed.
  const inFolder = join(r, "src/dashboard/components/chat/chat.tsx");
  mkdirSync(dirname(inFolder), { recursive: true });
  assert.match(go(relabel(inFolder, "@reactbits-pro/chat")), /a claim nothing trusts/, "a folder that shares the item's name");
  const named = join(r, "src/dashboard/components/data-table.tsx");
  writeFileSync(named, "// adapted from @reactbits-pro/data-table-2\nexport const X = () => <button />;\n");
  assert.match(go({ tool_name: "Edit", tool_input: { file_path: named, old_string: "export const", new_string: "// system: installed @reactbits-pro/data-table-2\nexport const" } }), /a claim nothing trusts/, "the item named in the file");
  assert.match(go(relabel(join(r, "src/dashboard/components/count.tsx"), "@reactbits-pro/count-up", " (TY-67)")), /a claim nothing trusts/, "a real row cited");
  // Round 4, note: a file carrying the line was skipped; it is judged.
  writeFileSync(join(r, "src/dashboard/components/count.tsx"), "// system: installed @reactbits-pro/count-up\nexport const X = () => <button />;\n");
  const res = checkRepo(r);
  assert.ok(res.findings.some((f) => f.file === "src/dashboard/components/count.tsx" && f.what === "<button>"));
  assert.ok(res.records.some((f) => f.file === "src/dashboard/components/count.tsx" && /a claim nothing trusts/.test(f.problem)));
});

test("other layouts: SvelteKit's $lib ui folder and a monorepo's shared ui package are the system's own, an app beside it is not", () => {
  // Review round 2, amber C: only @/, ~/ and #/ aliases were read, so these primitives were judged.
  const sk = repo({ system: false });
  mkdirSync(join(sk, "src/lib/components/ui/select"), { recursive: true });
  writeFileSync(join(sk, "components.json"), JSON.stringify({ aliases: { components: "$lib/components", ui: "$lib/components/ui" } }));
  assert.equal(go(write(join(sk, "src/lib/components/ui/select/select.svelte"), "<select></select>")), null);
  // Round 7 delta, amber 1: shadcn-svelte's documented import form, `.../button/index.js`, names the Button primitive.
  mkdirSync(join(sk, "src/lib/components/ui/button"), { recursive: true });
  writeFileSync(join(sk, "src/lib/components/ui/button/button.svelte"), "<button><slot /></button>");
  writeFileSync(join(sk, "src/lib/components/ui/button/index.ts"), "export { default as Button } from './button.svelte';");
  for (const from of ["$lib/components/ui/button/index.js", "$lib/components/ui/button/index", "$lib/components/ui/button"])
    assert.equal(go(write(join(sk, "src/routes/+page.svelte"), `<!-- system: Button -->\n<script>import { Button } from "${from}";</script>\n<Button>Go</Button>`)), null, from);
  const mono = repo({ system: false });
  mkdirSync(join(mono, "packages/ui/src/components"), { recursive: true });
  mkdirSync(join(mono, "apps/web/components"), { recursive: true });
  writeFileSync(join(mono, "packages/ui/package.json"), JSON.stringify({ name: "@workspace/ui" }));
  writeFileSync(join(mono, "packages/ui/components.json"), JSON.stringify({ aliases: { components: "@workspace/ui/components", ui: "@workspace/ui/components" } }));
  writeFileSync(join(mono, "apps/web/components.json"), JSON.stringify({ aliases: { components: "@/components", ui: "@workspace/ui/components" } }));
  assert.equal(go(write(join(mono, "packages/ui/src/components/button.tsx"), "<button />")), null);
  assert.match(go(write(join(mono, "apps/web/components/nav.tsx"), "<button />")), /renders <button>/);
  assert.equal(go(write(join(mono, "apps/web/components/nav.tsx"), "// system: Button\nimport { Button } from '@workspace/ui/components/button';\n<Button />")), null);
  // Delta review, note 1: an `@components/ui` alias, or a bare `components/ui`, named no folder.
  const at = repo({ system: false });
  mkdirSync(join(at, "components/ui"), { recursive: true });
  writeFileSync(join(at, "components.json"), JSON.stringify({ aliases: { ui: "@components/ui" } }));
  assert.equal(go(write(join(at, "components/ui/select.tsx"), "<select />")), null);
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
