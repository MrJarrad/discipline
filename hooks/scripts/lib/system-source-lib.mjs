/* system-source-lib — DISC-518. UI comes from the design system the repo installs: its controls, surfaces, tables, charts,
   shells and states, never the browser's own or one built by hand. Jarrad, 14 Dec 2026, on Tally's selects: "what concerns
   when i see small details gone wrong like chevrons sitting right next button edges is that we haven't actually used the
   component available already", then: "i think we need to broaden this in discipline and in the not for tally. the dropdown
   is just an example". design-craft's "never hand-roll what the system provides" was prose nothing checked.

   A repo has a system when a components.json (the shadcn CLI's, which React Bits Pro installs through) sits at or above the
   file, up to the repo root. Its `components` alias folder is where the registry installs (ui/, Pro's blocks and components):
   those files are the system, never findings. Elsewhere, each opening tag in markup is read with its classes:
     native controls   <select> <dialog> <details> <button> <textarea> <table> <hr> <progress> <meter>, <input> of any shown
                       type (checkbox, radio, range, date...: their own component; text and the rest: Input)
     hand-built widgets role="menu|menubar|listbox|combobox|dialog|alertdialog|tablist|tooltip|switch|slider"
     hand-built pieces a raw element whose classes paint a surface (border, rounding, fill or shadow, padding): Card, or
                       the Sidebar when it is a fixed or full-height <aside>/<nav>; a small rounded label with text-xs: Badge;
                       a link styled as a button: Button; animate-pulse: Skeleton; animate-spin: Spinner; a 1px filled rule:
                       Separator
     a hand-drawn chart an <svg> whose marks (rect, circle, line, polyline) are drawn in a .map over data; Recharts used
                       without the system's ChartContainer
   Not findings: the system's own files (the components alias folder, a wrapper over a primitive library: Radix, Base UI,
   React Aria, Headless UI, Ark, cmdk, vaul), tests and stories, and a tag marked on its own line or the line above with
   `system-exempt: <why>` (a reason is required: the operator agreed it, as Tally's borderless sidebar site picker).
   Pure apart from systemOf (reads the disk); shared by system-source-gate (edit time) and system-source-check (a repo). */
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
  card: "Card (or a Pro card block)",
  sidebar: "Sidebar (or a Pro app-shell block)",
  badge: "Badge",
  "link-button": "Button (asChild around the link)",
  skeleton: "Skeleton",
  spinner: "Spinner",
  chart: "Chart (ChartContainer over Recharts, or a Pro chart block)",
};
const INPUT_KIND = { checkbox: "checkbox", radio: "radio", range: "range", date: "date", time: "date", "datetime-local": "date", month: "date", week: "date", submit: "button", button: "button", reset: "button", hidden: null, file: null, image: null, color: null };
const ROLE_KIND = { menu: "menu", menubar: "menu", listbox: "listbox", combobox: "combobox", dialog: "dialog", alertdialog: "dialog", tablist: "tablist", tooltip: "tooltip", switch: "switch", slider: "slider" };
const NATIVE = { select: "select", dialog: "dialog", details: "details", button: "button", textarea: "textarea", table: "table", hr: "separator", progress: "progress", meter: "progress" };
const SURFACE_TAGS = /^(div|section|article|li|aside|nav|header|footer|a|span|ul|form|fieldset|label)$/;
export const MARKUP = /\.(tsx|jsx|vue|svelte|astro|html?|mdx)$/i;
export const SKIP = /(^|[\/\\])(node_modules|\.git|\.next|dist|build|out|coverage|__tests__|tests?|e2e|fixtures|stories)[\/\\]|\.(test|spec|stories)\.[a-z]+$|\.d\.ts$/i;
export const PRIMITIVES = /from\s+["'](@radix-ui\/[\w-]+|radix-ui|@base-ui-components\/[\w-]+|@base-ui\/[\w-]+|react-aria(-components)?|@react-aria\/[\w-]+|@headlessui\/[\w-]+|@ark-ui\/[\w-]+|cmdk|vaul)["']/;
const EXEMPT = /system-exempt:\s*[A-Za-z0-9]/;

const strip = (a) => String(a).replace(/^[@~#]\//, "").replace(/^\.\//, "").replace(/\/$/, "");
/* The repo's design system, from the nearest components.json at or above `file` (stopping at a .git folder): its root, the
   folder the registry installs into and whether it names registries. null when the repo installs none. */
export function systemOf(file) {
  let dir = dirname(file);
  for (let i = 0; i < 40; i++) {
    const cfg = join(dir, "components.json");
    if (existsSync(cfg)) {
      let components = "components", registries = [];
      try {
        const j = JSON.parse(readFileSync(cfg, "utf8"));
        if (j?.aliases?.components) components = strip(j.aliases.components);
        else if (j?.aliases?.ui) components = strip(j.aliases.ui).replace(/\/ui$/, "");
        registries = Object.keys(j?.registries || {});
      } catch {}
      return { root: dir, components, registries };
    }
    if (existsSync(join(dir, ".git"))) return null;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

/* Whether a file is the system's own: in the folder the registry installs into (src/, app/ or any parent prefix allowed,
   since the alias resolves through tsconfig), or a wrapper over a primitive library. */
export function isSystemSource(rel, text, components) {
  const p = `/${rel.split(sep).join("/")}`;
  return p.includes(`/${components}/`) || PRIMITIVES.test(String(text || ""));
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

/* The classes a tag sets: every word of every string in its className or class attribute (cn(...) and template parts too). */
export function classesOf(attrs) {
  const m = /\b(?:className|class)\s*=\s*/.exec(attrs);
  if (!m) return new Set();
  let rest = attrs.slice(m.index + m[0].length);
  if (rest[0] === "{") { let d = 0, i = 0; for (; i < rest.length; i++) { if (rest[i] === "{") d++; else if (rest[i] === "}" && --d === 0) break; } rest = rest.slice(0, i + 1); }
  else rest = rest.match(/^(["'`])[\s\S]*?\1/)?.[0] ?? "";
  const words = [...rest.matchAll(/(["'`])([\s\S]*?)\1/g)].flatMap((q) => q[2].split(/\s+/));
  return new Set(words.filter(Boolean).map((w) => w.replace(/^[a-z0-9-]+:/g, "")));
}

const has = (set, re) => [...set].some((c) => re.test(c));
/* What a raw element built by hand is, from its tag and classes, or null. */
export function handBuilt(tag, cls) {
  if (has(cls, /^animate-pulse$/)) return "skeleton";
  if (has(cls, /^animate-spin$/)) return "spinner";
  if (!SURFACE_TAGS.test(tag)) return null;
  const border = has(cls, /^border(-[xytrbl])?(-\d)?$/), rounded = has(cls, /^rounded(-(?!none)[\w\[\].-]+)?$/);
  const fill = has(cls, /^bg-(?!transparent$|none$|clip|fixed|cover|contain|center|no-repeat|gradient)/), shadow = has(cls, /^shadow(-(?!none)[\w-]+)?$/);
  const pad = has(cls, /^p[xytrbl]?-/), small = has(cls, /^text-(xs|\[1[01]px\])$/);
  if ((has(cls, /^(h|w)-(px|\[1px\])$/)) && fill && !pad) return "separator";
  if (tag === "a" && has(cls, /^inline-flex$/) && has(cls, /^(h-\d|py-)/) && has(cls, /^px-/) && rounded && (fill || border)) return "link-button";
  if ((tag === "span" || tag === "div") && small && rounded && has(cls, /^px-/) && (fill || border) && !has(cls, /^py-([3-9]|\d\d)/)) return "badge";
  if ((tag === "aside" || tag === "nav") && (has(cls, /^(fixed|sticky)$/) || has(cls, /^(h-screen|min-h-screen|h-svh|h-dvh)$/)) && (border || fill)) return "sidebar";
  if (border && rounded && (fill || shadow) && pad) return "card";
  return null;
}

/* Whether a position sits inside an open system <Card> (more <Card> opened than closed before it). */
const insideCard = (s, index) => {
  const before = s.slice(0, index);
  return (before.match(/<Card(?=[\s>])/g) || []).length > (before.match(/<\/Card>/g) || []).length;
};

/* Every hand-built or native piece of UI in a piece of markup: [{ line, kind, what, use }]. A tag with the exempt mark on its
   line or the line above is left out. */
export function rawUi(text) {
  const s = String(text || "");
  const lines = s.split(/\r?\n/);
  const lineOf = (i) => s.slice(0, i).split("\n").length;
  const out = [];
  const push = (index, kind, what) => {
    const n = lineOf(index);
    if (EXEMPT.test(lines[n - 1] || "") || (n > 1 && EXEMPT.test(lines[n - 2] || ""))) return;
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
    if (role && ROLE_KIND[role]) { push(index, ROLE_KIND[role], `role="${role}"`); continue; }
    const kind = handBuilt(tag, classesOf(attrs));
    // A panel inside the system's Card (a QR code's frame on shadcn's own cards page) is composition, not a second card.
    if (kind === "card" && insideCard(s, index)) continue;
    if (kind) push(index, kind, `a hand-built ${kind === "link-button" ? "button link" : kind} (<${tag}>)`);
  }
  // A chart drawn by hand: marks mapped over data inside a raw <svg>.
  for (const m of s.matchAll(/<svg\b[\s\S]*?<\/svg>/g)) {
    // Marks sized or placed from data (a bar's height, a dot's radius, a line's end), not a fixed grid of cells (a QR code).
    if (/\.map\([\s\S]{0,400}?<(rect\b[^>]*\b(height|width)=\{|circle\b[^>]*\b(r|cy)=\{|line\b[^>]*\b(x2|y2)=\{|polyline\b[^>]*\bpoints=\{)/.test(m[0])) push(m.index, "chart", "a hand-drawn chart (<svg> marks mapped over data)");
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

/* The findings for one file's text: [] when the repo has no system, the file is not markup, is skipped, or is the system's. */
export function fileFindings(file, text, sys = systemOf(file)) {
  if (!sys || !MARKUP.test(file)) return [];
  const rel = relative(sys.root, file);
  if (rel.startsWith("..") || SKIP.test(rel) || isSystemSource(rel, text, sys.components)) return [];
  return rawUi(text).map((c) => ({ ...c, file: rel }));
}

export const advice = (c) => `${c.file}:${c.line} renders ${c.what}; the system ships ${c.use}`;
export const HOW =
  "Install the system's component or block and compose it: for React Bits Pro, the react-bits-pro MCP (recommend or " +
  "search_library, then get_item and install_command); for shadcn, `npx shadcn@latest add <name>`. Only where the operator " +
  "agreed a native or custom piece, mark it on its line or the line above with `system-exempt: <why>`.";
