/* system-source-lib — DISC-518. UI comes from the design system the repo installs, never the browser's own element or one built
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
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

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

const strip = (a) => String(a).replace(/^[@~#]\//, "").replace(/^\.\//, "").replace(/\/$/, "");
/* The repo's design system, from the nearest components.json at or above `file` (stopping at a .git folder): its root, the
   `ui` alias folder (shadcn's primitives) and the registries it names. null when the repo installs none. */
export function systemOf(file) {
  let dir = dirname(file);
  for (let i = 0; i < 40; i++) {
    const cfg = join(dir, "components.json");
    if (existsSync(cfg)) {
      let ui = "components/ui", registries = [];
      try {
        const j = JSON.parse(readFileSync(cfg, "utf8"));
        if (j?.aliases?.ui) ui = strip(j.aliases.ui);
        else if (j?.aliases?.components) ui = `${strip(j.aliases.components)}/ui`;
        registries = Object.keys(j?.registries || {});
      } catch {}
      return { root: dir, ui, registries };
    }
    if (existsSync(join(dir, ".git"))) return null;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

/* Whether a path is in the `ui` alias folder (src/, app/ or any parent prefix allowed: the alias resolves through tsconfig). */
export const inUiFolder = (rel, ui) => `/${rel.split(sep).join("/")}`.includes(`/${ui}/`);

/* Whether text holds markup a person sees: a closing or self-closing tag (a TypeScript generic has neither). */
export const isUi = (file, text) => /\.html?$/i.test(file) || /<\/[A-Za-z][\w.:-]*\s*>|\/>/.test(String(text || ""));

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
    const inst = /^installed\s+(\S+)/.exec(m[2]);
    if (inst) { out.installed = inst[1]; continue; }
    out.pieces.push(...m[2].replace(/\([^)]*\)/g, "").split(/,|\band\b/).map((p) => p.trim()).filter(Boolean));
  }
  return found ? out : null;
}

/* The names a file imports and the paths it imports from. */
export function importsOf(text) {
  const names = new Set(), paths = [];
  for (const m of String(text || "").matchAll(/\bimport\s+(?:type\s+)?([\s\S]*?)\s*\bfrom\s*["']([^"']+)["']/g)) {
    paths.push(m[2]);
    for (const w of m[1].replace(/\bas\b/g, ",").matchAll(/[A-Za-z_$][\w$]*/g)) if (w[0] !== "type") names.add(w[0]);
  }
  for (const m of String(text || "").matchAll(/\bimport\s*\(?\s*["']([^"']+)["']/g)) paths.push(m[1]);
  return { names, paths };
}

const COMPONENT = /^[A-Z][\w$]*(\.[A-Z][\w$]*)?$/;
const ITEM = /^(@[\w-]+\/)?[a-z0-9][\w.-]*$/;
/* What is wrong with a file's record, or null: missing, naming a piece it does not import, or a custom piece without a reason.
   `required` is whether the file must carry one (a new UI file). */
export function headerProblem(text, sys, required) {
  const h = header(text);
  if (!h) return required ? "records no `system:` line naming the system components or blocks it composes (or a `custom: <what and why>`)" : null;
  if (h.installed) {
    const reg = /^(@[\w-]+)\//.exec(h.installed)?.[1];
    if (reg ? !sys.registries.includes(reg) : !ITEM.test(h.installed)) return `says installed ${h.installed}, which is not a registry item of this repo's components.json (${sys.registries.join(", ") || "shadcn's own only"})`;
    return null;
  }
  const { names, paths } = importsOf(text);
  const bad = [];
  for (const p of h.pieces) {
    if (COMPONENT.test(p)) { if (!names.has(p.split(".")[0])) bad.push(`${p} (not imported)`); }
    else if (ITEM.test(p)) { const slug = p.split("/").pop(); if (!paths.some((q) => q.split("/").some((s) => s.replace(/\.[jt]sx?$/, "") === slug))) bad.push(`${p} (no import from it)`); }
    else bad.push(`"${p}" (name a component, like Card, or a registry item, like @reactbits-pro/app-shell-9)`);
  }
  if (bad.length) return `names ${bad.join(", ")} on its \`system:\` line`;
  const reasons = h.custom.filter((c) => c.split(/\s+/).filter(Boolean).length >= 3);
  if (h.custom.length > reasons.length) return "has a `custom:` entry without what it is and why (three words at least)";
  if (!h.pieces.length && !reasons.length) return "has an empty record: name the system pieces it composes, or the custom piece and why";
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

/* What a change to one file breaks, as sentences: native controls it adds, and its record when it is new UI or already had
   one (an installed claim is checked too, so it cannot excuse a file the registry never named). `before` is "" for a new
   file. Used at edit time and on staged files. */
export function changeProblems(file, before, after, sys = systemOf(file)) {
  if (!sys || !MARKUP.test(file)) return [];
  const rel = relative(sys.root, file);
  if (rel.startsWith("..") || SKIP.test(rel) || inUiFolder(rel, sys.ui)) return [];
  const isNew = !String(before || "").trim();
  const out = [];
  if ((isNew && isUi(file, after)) || header(before) || header(after)) {
    const p = headerProblem(after, sys, true);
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
  "`custom: <what and why>` line, and a file the registry installed says `system: installed @<registry>/<item>`. A native " +
  "element the operator agreed is marked `system-exempt: <why>` on its line.";
