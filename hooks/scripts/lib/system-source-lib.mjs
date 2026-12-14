/* system-source-lib — DISC-519. UI comes from the design system the repo installs, never the browser's own element or one built
   by hand. Jarrad, 14 Dec 2026, on Tally's selects: "what concerns when i see small details gone wrong like chevrons sitting right
   next button edges is that we haven't actually used the component available already", then: "i think we need to broaden this in
   discipline and in the not for tally. the dropdown is just an example". design-craft's "never hand-roll what the system
   provides" was prose nothing checked.

   No list of class patterns can tell a hand-built card from a composed one (review round 1 found 24 of 26 hand-rolled pieces
   missed), so the check is on the decision, not the markup:
   1. Native controls are refused outright: <select> <dialog> <details> <button> <textarea> <table> <hr> <progress> <meter>,
      <input> of a shown type, widget roles (menu, listbox, combobox, dialog, tablist, tooltip, switch, slider), and Recharts
      without the system's ChartContainer. Each has a system component; the finding names it.
   2. Every UI file records where its pieces come from, in a comment in its first 30 lines:
        system: Card, Table, @reactbits-pro/app-shell-9     the system's components and blocks it composes; each is checked
                                                            against the file's imports (a component by its imported name,
                                                            a registry item by its slug in an import path)
        custom: <what and why>                              a piece the system does not have, with the reason (the operator
                                                            agreed it: design-craft)
        system: installed @reactbits-pro/<slug>             a file the registry installed, which is then the system's own
      A new UI file must carry it; a file that carries it must keep it true.
   The system's own files are the `ui` alias folder (shadcn's primitives) and files marked installed; everything else is judged.
   A native element the operator agreed is marked `system-exempt: <why>` on its line, or on a comment-only line just above.
   A repo has a system when a components.json sits at or above the file, up to the repo root.
   Pure apart from systemOf (reads the disk); shared by system-source-gate (edit time), commit-gate (staged files) and
   system-source-check (a repo). */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { shellCommands } from "./git-command-target.mjs";
import { resolveVault } from "./resolve-vault.mjs";

export const USE = {
  select: "Select (Combobox when it filters)",
  dialog: "Dialog (AlertDialog to confirm, Sheet or Drawer from an edge)",
  details: "Collapsible or Accordion",
  button: "Button",
  input: "Input",
  textarea: "Textarea",
  checkbox: "Checkbox",
  radio: "RadioGroup",
  range: "Slider",
  date: "Date Picker (Calendar in a Popover)",
  table: "Table (a Pro data-table block when it sorts, filters or pages)",
  separator: "Separator",
  progress: "Progress",
  menu: "DropdownMenu (Menubar for a bar, ContextMenu on right-click)",
  listbox: "Select or Combobox",
  combobox: "Combobox (Command in a Popover)",
  tablist: "Tabs",
  tooltip: "Tooltip (HoverCard for rich content)",
  switch: "Switch",
  slider: "Slider",
  chart: "Chart (ChartContainer over Recharts, or a Pro chart block)",
};
const INPUT_KIND = { checkbox: "checkbox", radio: "radio", range: "range", date: "date", time: "date", "datetime-local": "date", month: "date", week: "date", submit: "button", button: "button", reset: "button", hidden: null, file: null, image: null, color: null };
const ROLE_KIND = { menu: "menu", menubar: "menu", listbox: "listbox", combobox: "combobox", dialog: "dialog", alertdialog: "dialog", tablist: "tablist", tooltip: "tooltip", switch: "switch", slider: "slider" };
const NATIVE = { select: "select", dialog: "dialog", details: "details", button: "button", textarea: "textarea", table: "table", hr: "separator", progress: "progress", meter: "progress" };
export const MARKUP = /\.(tsx|jsx|vue|svelte|astro|html?|mdx)$/i;
export const SKIP = /(^|[\/\\])(node_modules|\.git|\.next|dist|build|out|coverage|__tests__|tests?|e2e|fixtures|stories)[\/\\]|\.(test|spec|stories)\.[a-z]+$|\.d\.ts$/i;
const EXEMPT = /system-exempt:\s*[A-Za-z0-9]/;
const COMMENT_ONLY = /^\s*(\/\/|\/\*|\*|\{\s*\/\*|<!--)/;

const ICONS = { lucide: "lucide-react", tabler: "@tabler/icons-react", radix: "@radix-ui/react-icons", phosphor: "@phosphor-icons/react", hugeicons: "@hugeicons/react", remixicon: "@remixicon/react" };
const pkgName = (root) => { try { return JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name || null; } catch { return null; } };
/* The folder an import alias names, relative to the system root, or null when it points outside it: `@/components/ui`,
   `~/…`, `#/…` drop the token; `$lib/…` (SvelteKit) is `lib/…`; `@scope/pkg/…` or `pkg/…` (a monorepo's shared ui
   package, shadcn's own template) is the rest only inside that package, and outside it nothing here is that folder. */
export function aliasFolder(alias, root) {
  const a = String(alias).replace(/\/$/, "");
  if (/^\.\//.test(a)) return a.slice(2);
  if (/^[@~#]\//.test(a)) return a.slice(2);
  if (/^\$lib(\/|$)/.test(a)) return a.slice(1);
  const m = /^(@[\w.-]+\/[\w.-]+|[\w.-]+)(\/(.*))?$/.exec(a);
  if (m && pkgName(root) === m[1]) return m[3] ?? "";
  // `@components/ui` or a bare `components/ui`: a folder under the root (or its src/) of that name.
  const bare = a.replace(/^[@~#]/, "");
  for (const base of ["", "src"]) if (bare && existsSync(join(root, base, bare))) return bare;
  return null;
}

/* The repo's design system, from the nearest components.json at or above `file` (stopping at a .git folder): its root, the
   `ui` alias as written and the folder it names (shadcn's primitives; null when they live in another package), the icon
   package and the registries it names. null when the repo installs none. */
export function systemOf(file) {
  let dir = dirname(file);
  for (let i = 0; i < 40; i++) {
    const cfg = join(dir, "components.json");
    if (existsSync(cfg)) {
      let uiAlias = "@/components/ui", compAlias = "@/components", registries = [], icons = null;
      try {
        const j = JSON.parse(readFileSync(cfg, "utf8"));
        if (j?.aliases?.components) compAlias = j.aliases.components;
        if (j?.aliases?.ui) uiAlias = j.aliases.ui;
        else if (j?.aliases?.components) uiAlias = `${String(j.aliases.components).replace(/\/$/, "")}/ui`;
        registries = Object.keys(j?.registries || {});
        icons = ICONS[j?.iconLibrary] || null;
      } catch {}
      return { root: dir, uiAlias: String(uiAlias).replace(/\/$/, ""), ui: aliasFolder(uiAlias, dir), components: aliasFolder(compAlias, dir), registries, icons };
    }
    if (existsSync(join(dir, ".git"))) return null;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

/* Whether a path is in the `ui` alias folder (src/, app/ or any parent prefix allowed: the alias resolves through tsconfig). */
export const inUiFolder = (rel, ui) => ui != null && `/${rel.split(sep).join("/")}`.includes(ui ? `/${ui}/` : "/");

/* Whether a path is in the folder a registry installs into: the `components` alias folder, where shadcn add writes an item's
   files (Pro: components/blocks/app-shell-1.tsx, components/react-bits/CountUp.tsx). */
export const inComponentsFolder = (rel, components) => components != null && `/${rel.split(sep).join("/")}`.includes(components ? `/${components}/` : "/");

/* shadcn's own ui items (https://ui.shadcn.com/r/index.json, type registry:ui, read 14 Dec 2026): a new file in the ui folder
   with one of these names is a primitive an add brought in, even one the command did not name (sidebar brings button). */
export const SHADCN_UI = new Set("accordion alert alert-dialog aspect-ratio attachment avatar badge breadcrumb bubble button button-group calendar card carousel chart checkbox code-block collapsible combobox command context-menu dialog direction drawer dropdown-menu empty field form hover-card input input-group input-otp item kbd label marker menubar message message-scroller native-select navigation-menu pagination popover progress questionnaire radio-group resizable scroll-area select separator sheet sidebar skeleton slider sonner spinner switch table tabs textarea toast toggle toggle-group tooltip trace use-mobile use-toast".split(" "));

/* Whether text holds markup a person sees: a closing or self-closing tag (a TypeScript generic has neither). */
const uncomment = (t) => String(t || "").replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
export const isUi = (file, text) => (/\.html?$/i.test(file) ? /<[a-z]/i : /<\/[A-Za-z][\w.:-]*\s*>|\/>/).test(uncomment(text));

/* The `system:` / `custom:` record in a file's first 30 lines: { installed, pieces, custom } or null when it has none. */
export function header(text) {
  const head = String(text || "").split(/\r?\n/).slice(0, 30);
  let found = false;
  const out = { installed: null, pieces: [], custom: [] };
  let inBlock = false;
  for (const line of head) {
    // Only comment text counts (a `system: "dark"` key in an object is code): a line inside a block comment, or one opening one.
    const comment = inBlock || /^\s*(\/\/|\/\*|\{\s*\/\*|<!--)/.test(line);
    if (/\/\*|<!--/.test(line)) inBlock = true;
    if (/\*\/|-->/.test(line)) inBlock = false;
    const m = comment && /^[\s\/*{!<-]*\b(system|custom):\s*(.*?)\s*(\*\/\s*\}?|-->)?\s*$/.exec(line);
    if (!m) continue;
    found = true;
    if (m[1] === "custom") { out.custom.push(m[2]); continue; }
    const inst = /^installed\s+(\S+)\s*(.*)$/.exec(m[2]);
    if (inst) { out.installed = inst[1]; out.installedNote = inst[2]; continue; }
    out.pieces.push(...m[2].replace(/\([^)]*\)/g, "").split(/,|\band\b/).map((p) => p.trim()).filter(Boolean));
  }
  return found ? out : null;
}

/* The names a file imports, each with the path it comes from, and every path it imports from. */
export function importsOf(text) {
  const names = new Map(), paths = [];
  for (const m of String(text || "").matchAll(/\bimport\s+(?:type\s+)?([\s\S]*?)\s*\bfrom\s*["']([^"']+)["']/g)) {
    paths.push(m[2]);
    for (const w of m[1].replace(/\bas\b/g, ",").matchAll(/[A-Za-z_$][\w$]*/g)) if (w[0] !== "type") names.set(w[0], m[2]);
  }
  for (const m of String(text || "").matchAll(/\bimport\s*\(?\s*["']([^"']+)["']/g)) paths.push(m[1]);
  return { names, paths };
}

const CODE = /\.(tsx|ts|jsx|js|mjs|vue|svelte|astro)$/;
const listings = new Map();
/* Every code file under a root (dependencies and build output skipped), listed once per process. */
function codeFiles(root) {
  if (listings.has(root)) return listings.get(root);
  const out = [];
  const walk = (d, n) => { if (n > 12) return; let es = []; try { es = readdirSync(d, { withFileTypes: true }); } catch {}
    for (const e of es) { if (e.name.startsWith(".") || /^(node_modules|dist|build|out|coverage|\.next)$/.test(e.name)) continue;
      const p = join(d, e.name); if (e.isDirectory()) walk(p, n + 1); else if (CODE.test(e.name)) out.push(relative(root, p).split(sep).join("/")); } };
  walk(root, 0);
  listings.set(root, out);
  return out;
}
const noExt = (p) => p.replace(CODE, "").replace(/\/index$/, "");
/* The file an import resolves to, from the system root, or null for a package: a relative path from the importing file,
   or an alias (`@/`, `~/`, `#/`, `$lib/`, the repo's own package name) matched against the files under the root. */
export function resolveImport(file, spec, sys) {
  const files = codeFiles(sys.root);
  if (spec.startsWith(".")) { const want = noExt(relative(sys.root, resolve(dirname(file), spec)).split(sep).join("/")); return files.find((f) => noExt(f) === want) || null; }
  const tail = aliasFolder(spec, sys.root);
  if (tail == null) return null;
  return files.find((f) => noExt(f) === tail || noExt(f).endsWith(`/${tail}`)) || null;
}

/* Whether an import comes from the design system: the `ui` alias, the icon package, or a file in the ui folder or one the
   registry installed. */
export function fromSystem(file, spec, sys) {
  if (spec === sys.uiAlias || spec.startsWith(`${sys.uiAlias}/`)) return true;
  if (sys.icons && (spec === sys.icons || spec.startsWith(`${sys.icons}/`))) return true;
  const hit = resolveImport(file, spec, sys);
  if (!hit) return false;
  if (inUiFolder(hit, sys.ui)) return true;
  // An installed record counts only where the registry writes (a record written outside the gates elsewhere does not).
  try { return inComponentsFolder(hit, sys.components) && !!header(readFileSync(join(sys.root, hit), "utf8"))?.installed; } catch { return false; }
}

/* The tool calls the assistant made in a transcript: [{ name, input, failed }] (a prompt or tool result that mentions one is
   not a call; `failed` when its result came back as an error). */
export function toolCalls(transcript) {
  const out = [], failed = new Set();
  for (const line of String(transcript || "").split("\n")) {
    if (!line.includes('"tool_use"') && !line.includes('"tool_result"')) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    const content = Array.isArray(entry?.message?.content) ? entry.message.content : [];
    for (const c of content) {
      if (c?.type === "tool_result" && c.is_error) failed.add(c.tool_use_id);
      if (c?.type === "tool_use" && entry.message.role === "assistant") out.push({ id: c.id, name: String(c.name), input: c.input || {} });
    }
  }
  return out.map((c) => ({ ...c, failed: failed.has(c.id) }));
}

const norm = (x) => String(x).toLowerCase().replace(/\.[a-z]+$/, "").replace(/[^a-z0-9]/g, "");
/* The registry items a Bash command really installs: a `shadcn add` run through npx, pnpm, bunx, yarn or npm (not echoed,
   not --dry-run, --diff or --view), each item argument as written. */
export function shadcnAdds(command) {
  const out = [];
  for (const { words: w } of shellCommands(String(command || ""), "/")) {
    if (!/^(npx|pnpx|pnpm|bunx|bun|yarn|npm|shadcn)$/.test(basename(w[0] || ""))) continue;
    const i = w.findIndex((x, n) => n <= 3 && /^shadcn(@[\w.-]+)?$/.test(x));
    if (i < 0 || w[i + 1] !== "add" || w.some((x) => /^--(dry-run|diff|view)$/.test(x))) continue;
    const args = w.slice(i + 2);
    for (let n = 0; n < args.length; n++) {
      if (/^(-p|--path|-c|--cwd)$/.test(args[n])) { n++; continue; } // takes a value
      if (!args[n].startsWith("-")) out.push(args[n]);
    }
  }
  return out;
}

/* Whether the thread installed a registry item (a `shadcn add` naming it that did not fail, or the react-bits-pro
   install_command for it), and the file is that item's: its name, or a folder it sits in, is the item's slug. */
export function installed(transcript, item, file) {
  const slug = String(item).split("/").pop();
  if (file && ![basename(file), ...dirname(file).split(/[\/\\]/).slice(-3)].some((x) => norm(x) === norm(slug))) return false;
  const same = (x) => x === item || (!item.includes("/") || !x.includes("/") ? x.split("/").pop() === slug : false);
  return toolCalls(transcript).some(({ name, input, failed }) => !failed && (
    (name === "Bash" && shadcnAdds(input.command).some(same)) ||
    (/react-bits-pro__install_command$/.test(name) && Object.values(input).some((v) => typeof v === "string" && same(v)))));
}

/* The record line marking an installed file, taken out, so an edit that only adds it can be told apart. */
const withoutRecord = (t) => String(t || "").split(/\r?\n/).filter((l, i) => !(i < 30 && /\bsystem:\s*installed\s/.test(l))).join("\n").trim();

const vaultIds = { root: undefined, ids: null };
/* Whether a custom piece's citation names a real backlog row or ruling, when a vault is on this machine (else its form). */
function citesReal(c) {
  const ids = c.match(/\b[A-Z]{2,}-\d+\b/g) || [], links = [...c.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1].trim());
  if (!ids.length && !links.length) return false;
  if (vaultIds.root === undefined) {
    vaultIds.root = resolveVault()?.root || null;
    if (vaultIds.root) {
      vaultIds.ids = new Set();
      // The working tree, and the clone's origin/main (a fetch from any of its worktrees moves it), so a clone left behind
      // on an old branch still knows today's rows.
      const add = (text) => { for (const m of String(text || "").matchAll(/^\|\s*([A-Z]{2,}-\d+)\s*\|/gm)) vaultIds.ids.add(m[1]); };
      try { for (const proj of readdirSync(join(vaultIds.root, "projects"))) for (const f of readdirSync(join(vaultIds.root, "projects", proj))) if (/backlog.*\.md$/.test(f)) {
        add(readFileSync(join(vaultIds.root, "projects", proj, f), "utf8"));
        add(spawnSync("git", ["-C", vaultIds.root, "show", `origin/main:projects/${proj}/${f}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout);
      } } catch {}
    }
  }
  if (!vaultIds.root) return true;
  const ruling = (l) => existsSync(join(vaultIds.root, "fleet", "rulings", `${l}.md`)) || spawnSync("git", ["-C", vaultIds.root, "cat-file", "-e", `origin/main:fleet/rulings/${l}.md`]).status === 0;
  return ids.some((id) => vaultIds.ids.has(id)) || links.some(ruling);
}

const COMPONENT = /^[A-Z][\w$]*(\.[A-Z][\w$]*)?$/;
const ITEM = /^(@[\w-]+\/)?[a-z0-9][\w.-]*$/;
/* What is wrong with a file's record, or null. `required`: the file must carry one (it became UI). opts.file: its path, to
   resolve imports. opts.transcript and opts.before: an installed claim the file did not already make needs the install in the
   thread's transcript (null: not judged). A record is true when each named component is imported from the system (the ui
   alias or folder, the icon package, an installed registry file), each named registry item is imported from an installed
   file of that item, and each custom piece says what it is and cites where the operator agreed it (a backlog row or ruling). */
export function headerProblem(text, sys, required, opts = {}) {
  const h = header(text);
  if (!h) return required ? "records no `system:` line naming the system components or blocks it composes (or a `custom: <what and why, with the row or ruling where the operator agreed it>`)" : null;
  const file = opts.file || join(sys.root, "_.tsx");
  if (h.installed) {
    const reg = /^(@[\w-]+)\//.exec(h.installed)?.[1];
    if (reg ? !sys.registries.includes(reg) : !ITEM.test(h.installed)) return `says installed ${h.installed}, which is not a registry item of this repo's components.json (${sys.registries.join(", ") || "shadcn's own only"})`;
    const slug = h.installed.split("/").pop();
    const rel = relative(sys.root, file);
    // Where the registry writes: inside the components alias folder (App.tsx or a blocks/ folder of the app's own is not).
    if (!inComponentsFolder(rel, sys.components))
      return `says installed ${h.installed}, but sits outside ${sys.components == null ? "this package's components folder" : `${sys.components}/`}, where the registry writes its files`;
    if (![basename(file), ...dirname(file).split(/[\/\\]/).slice(-3)].some((x) => norm(x) === norm(slug)))
      return `says installed ${h.installed}, but neither its name nor its folder is that item's (${slug})`;
    if (header(opts.before)?.installed === h.installed) return null;
    // A file installed before this thread (Tally's App Shell 1) gets its record by an edit that adds only that line, when the
    // file already names the item or the line cites the row or ruling that records it (an app file in the components folder,
    // as Vercel's chatbot keeps them, cannot be relabelled by a bare line).
    if (String(opts.before || "").trim() && withoutRecord(opts.before) === withoutRecord(text)) {
      if (String(opts.before).includes(h.installed) || citesReal(h.installedNote || "")) return null;
      return `says installed ${h.installed} on a file that does not name that item: cite the backlog row or ruling that records the install on the same line (\`system: installed ${h.installed} (TY-75)\`), or reinstall it`;
    }
    if (opts.transcript != null && !installed(opts.transcript, h.installed, file))
      return `says installed ${h.installed}, but the thread has not installed it (\`npx shadcn@latest add ${h.installed}\`, or the react-bits-pro install_command; a file installed earlier gets the record by an edit that adds only that line): only a file the registry wrote is the system's own`;
    return null;
  }
  const { names, paths } = importsOf(text);
  const bad = [];
  for (const p of h.pieces) {
    if (COMPONENT.test(p)) {
      const spec = names.get(p.split(".")[0]);
      if (!spec) bad.push(`${p} (not imported)`);
      else if (!fromSystem(file, spec, sys)) bad.push(`${p} (imported from ${spec}, which is not the design system: its ui folder, an installed registry file or the icon package)`);
    } else if (ITEM.test(p)) {
      const slug = p.split("/").pop();
      const from = paths.filter((q) => q.split("/").some((s) => s.replace(CODE, "") === slug));
      if (!from.length) bad.push(`${p} (no import from it)`);
      else if (!from.some((q) => fromSystem(file, q, sys))) bad.push(`${p} (imported from ${from[0]}, which is not a file the registry installed)`);
    } else bad.push(`"${p}" (name a component, like Card, or a registry item, like @reactbits-pro/app-shell-9)`);
  }
  if (bad.length) return `names ${bad.join(", ")} on its \`system:\` line`;
  const weak = h.custom.filter((c) => c.split(/\s+/).filter(Boolean).length < 3 || !citesReal(c));
  if (weak.length) return `has a \`custom:\` entry that does not say what it is and why and cite where the operator agreed it (a backlog row like TY-67, or a [[ruling]], that exists in the vault): "${weak[0]}"`;
  if (!h.pieces.length && !h.custom.length) return "has an empty record: name the system pieces it composes, or the custom piece and why";
  return null;
}

/* Each opening tag of a lowercase element: { tag, attrs, index }, read past braces and quotes so a multi-line tag is whole. */
export function openingTags(text) {
  const out = [];
  const s = String(text || "");
  const re = /<([a-z][a-z0-9-]*)(?=[\s>\/])/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    let i = re.lastIndex, depth = 0, q = null;
    for (; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === q && s[i - 1] !== "\\") q = null; continue; }
      if (c === '"' || c === "'" || c === "`") q = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth <= 0) break;
    }
    out.push({ tag: m[1], attrs: s.slice(re.lastIndex, i), index: m.index });
    re.lastIndex = Math.max(re.lastIndex, i);
  }
  return out;
}

/* Every native control in a piece of markup: [{ line, kind, what, use }]. Fenced code in markdown is left out, and so is a tag
   marked on its own line, or on a comment-only line just above, with `system-exempt: <why>`. */
export function rawUi(text) {
  const s = String(text || "").replace(/^```[\s\S]*?^```/gm, (b) => b.replace(/[^\n]/g, " "));
  const lines = s.split(/\r?\n/);
  const lineOf = (i) => s.slice(0, i).split("\n").length;
  const out = [];
  const push = (index, kind, what) => {
    const n = lineOf(index), above = lines[n - 2] || "";
    if (EXEMPT.test(lines[n - 1] || "") || (n > 1 && COMMENT_ONLY.test(above) && EXEMPT.test(above))) return;
    out.push({ line: n, kind, what, use: USE[kind] });
  };
  for (const { tag, attrs, index } of openingTags(s)) {
    if (tag === "input") {
      const t = /\btype\s*=\s*\{?\s*["'`]([a-z-]+)["'`]/i.exec(attrs)?.[1]?.toLowerCase() || "text";
      const kind = t in INPUT_KIND ? INPUT_KIND[t] : "input";
      if (kind) push(index, kind, `<input type="${t}">`);
      continue;
    }
    if (NATIVE[tag]) { push(index, NATIVE[tag], `<${tag}>`); continue; }
    const role = /\brole\s*=\s*\{?\s*["'`]([a-z]+)["'`]/.exec(attrs)?.[1];
    if (role && ROLE_KIND[role]) push(index, ROLE_KIND[role], `role="${role}"`);
  }
  const rc = /from\s+["']recharts["']/.exec(s);
  if (rc && !/\bChartContainer\b/.test(s)) push(rc.index, "chart", "Recharts without the system's ChartContainer");
  return out;
}

/* Counts by what was found, so an edit is judged on what it adds, not what the file already holds. */
export function countKinds(list) {
  const n = {};
  for (const c of list) n[c.what] = (n[c.what] || 0) + 1;
  return n;
}

/* Where a file stands: null when the rule does not reach it (no system, not markup, skipped, the system's own); else its
   path from the system root. */
export function judged(file, text, sys = systemOf(file)) {
  if (!sys || !MARKUP.test(file)) return null;
  const rel = relative(sys.root, file);
  if (rel.startsWith("..") || SKIP.test(rel) || inUiFolder(rel, sys.ui) || header(text)?.installed) return null;
  return rel;
}

/* The native controls in one file's text, each with the file's path from the system root. */
export function fileFindings(file, text, sys = systemOf(file)) {
  const rel = judged(file, text, sys);
  return rel === null ? [] : rawUi(text).map((c) => ({ ...c, file: rel }));
}

/* Whether a change makes a file UI it was not before (a new file, or a stub with no markup that markup is edited into). */
export const becomesUi = (file, before, after) => !isUi(file, before) && !header(before) && isUi(file, after);

/* What a change to one file breaks, as sentences: native controls it adds, and its record when it becomes UI or has one
   (an installed claim included, so it cannot excuse a file the registry never wrote). `before` is "" for a new file.
   opts.transcript: the thread's, to check an installed claim (null: not checked). Used at edit time and on staged files. */
export function changeProblems(file, before, after, sys = systemOf(file), opts = {}) {
  if (!sys || !MARKUP.test(file)) return [];
  const rel = relative(sys.root, file);
  if (rel.startsWith("..") || SKIP.test(rel)) return [];
  if (inUiFolder(rel, sys.ui)) {
    // shadcn's primitives are trusted because the CLI wrote them; a new file there the thread did not install is not one.
    if (String(before || "").trim() || opts.transcript == null) return [];
    // An add also writes the primitives the item depends on (sidebar brings button, sheet, tooltip), which the command does not
    // name: a new file there is an install when an add ran and the file is one the add named or one of shadcn's own ui items.
    const name = basename(file).replace(/\.[a-z]+$/i, "");
    const adds = toolCalls(opts.transcript).filter(({ name: n, failed }) => !failed && n === "Bash").flatMap(({ input }) => shadcnAdds(input.command));
    if (adds.length && (SHADCN_UI.has(name) || adds.some((x) => norm(x.split("/").pop()) === norm(name)))) return [];
    return [`${rel} is new in the ui folder (${sys.ui}), which holds what \`shadcn add\` installs, and it is not a primitive the thread installed: add the primitive with \`npx shadcn@latest add <name>\`, or build your piece outside the ui folder with its \`system:\` record`];
  }
  const out = [];
  if (becomesUi(file, before, after) || header(before) || header(after)) {
    const p = headerProblem(after, sys, true, { file, before, transcript: opts.transcript ?? null });
    if (p) out.push(`${rel} ${p}`);
  }
  if (judged(file, after, sys) === null) return out;
  const had = countKinds(fileFindings(file, before, sys));
  const seen = {};
  const added = fileFindings(file, after, sys).filter((c) => (seen[c.what] = (seen[c.what] || 0) + 1) > (had[c.what] || 0));
  return [...added.map(advice), ...out];
}

export const advice = (c) => `${c.file}:${c.line} renders ${c.what}; the system ships ${c.use}`;
export const HOW =
  "Search the system for the piece (React Bits Pro: the react-bits-pro MCP's recommend, search_library or plan_page; shadcn: " +
  "`npx shadcn@latest search`), install it (install_command, or `npx shadcn@latest add <name>`) and compose it. Open each UI " +
  "file with a comment line `system: <the components and blocks it imports>`; a piece the system lacks goes on a " +
  "`custom: <what and why, citing the row or ruling where the operator agreed it>` line (an email template, an OG image or a " +
  "static page is one), and a file the registry installed says `system: installed @<registry>/<item>`. A native element the " +
  "operator agreed is marked `system-exempt: <why>` on its line.";
