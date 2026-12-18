/* preview-routes — how each project's previews are made, read from the one place threads read: the project brief's
   frontmatter (vault `projects/<p>/<p>-brief.md`; the vault's brief-preview-check keeps every brief carrying it).
   DISC-544 (operator 18 Dec 2026, Tally screenshot: a thread asked his go to merge and deploy a change he could see, with
   no preview link, and when he asked for one did not know how Tally previews had been made). Fields:
     repos:          [Owner/repo, ...]  the repos whose PRs are this project's work
     preview:        web | artifact | native | figma | missing | none
     preview-hosts:  [host/path glob, ...]  where a web or artifact preview's link lives (`*` = within one segment)
     preview-row:    the backlog row that builds the route, when preview is missing
     preview-stamp:  [host/path glob, ...]  the hosts whose previews serve /api/build (the build's commit), so preview-check can
                     test them and live-walk walks them; DISC-545. A project joins after one clean trial walk of its own preview.
     preview-base:   main's own preview link: the base its branch previews are walked against (given with preview-stamp)
   The brief's **Preview.** line says in words how a thread makes one. Used by preview-link-gate (an ask naming an open PR
   carries that PR's preview) and merge-review-gate (a PR declares its preview before it merges). */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveVault } from "./resolve-vault.mjs";

export const KINDS = ["web", "artifact", "native", "figma", "missing", "none"];
/* Kinds whose preview is a link the operator opens; native and figma are a build on his Mac, none has nothing to view. */
export const LINKED = new Set(["web", "artifact"]);
export const MIRROR = "/mnt/project-files/vault";

/** The briefs' frontmatter fields this module reads, from a YAML subset: `key: value` and `key: [a, b]`. */
export function frontmatter(text) {
  const m = String(text).match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    const v = kv[2].trim();
    out[kv[1]] = v.startsWith("[") ? v.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean) : v.replace(/^["']|["']$/g, "");
  }
  return out;
}

/** Every brief's route: { project, repos, preview, hosts, row, file }. A brief with no `preview:` is left out. */
export function readRoutes(root) {
  const dir = join(root, "projects");
  if (!existsSync(dir)) return [];
  const out = [];
  for (const p of readdirSync(dir)) {
    const file = join(dir, p, `${p}-brief.md`);
    if (!existsSync(file)) continue;
    const fm = frontmatter(readFileSync(file, "utf8"));
    if (!fm.preview) continue;
    out.push({ project: p, repos: [fm.repos ?? []].flat(), preview: fm.preview, hosts: [fm["preview-hosts"] ?? []].flat(), stamp: [fm["preview-stamp"] ?? []].flat(), base: fm["preview-base"] || null, row: fm["preview-row"] || null, file });
  }
  return out;
}

/** The vault whose briefs to read: the thread's clone (resolveVault), else the coordinator's read-only mirror. An explicit
    DISCIPLINE_VAULT_ROOT is final ("none" turns the routes off), as everywhere resolveVault is read. */
export function routesVault({ resolve = resolveVault, exists = existsSync, mirror = MIRROR, env = process.env } = {}) {
  const v = resolve({ env });
  if (v?.root) return v.root;
  if (env.DISCIPLINE_VAULT_ROOT) return null;
  return exists(join(mirror, "projects")) ? mirror : null;
}

export const routeForRepo = (routes, owner, repo) => {
  const key = `${owner}/${repo}`.toLowerCase();
  return routes.find((r) => r.repos.some((x) => x.toLowerCase() === key)) ?? null;
};

/** The project whose stamped previews this link is (DISC-545): its brief lists the host in `preview-stamp:` and gives a
    `preview-base:`. null for any other link. A host belongs to one brief (the vault's brief-preview-check). */
export const stampedRoute = (url, routes) => (routes ?? []).find((r) => r.base && r.stamp.length && onRoute(url, r.stamp)) ?? null;
/** The repo whose PRs a stamped link's build is checked against, else null. */
export const stampedSlug = (url, routes) => stampedRoute(url, routes)?.repos[0] ?? null;
const hostOf = (url) => { try { return new URL(url).host.toLowerCase(); } catch { return ""; } };
/** A stamped branch preview must be walked before its link goes out; main's own preview (the brief's base) is never walked:
    it is what every branch walk compares with. */
export const walkRequired = (url, routes) => { const r = stampedRoute(url, routes); return !!r && hostOf(url) !== hostOf(r.base); };
/** The main preview a stamped branch preview is walked against when no --base is given. */
export const defaultBase = (url, routes) => (walkRequired(url, routes) ? stampedRoute(url, routes).base : null);
/** Every brief's routes from the thread's vault or the coordinator's mirror; null when neither can be read. */
export const loadRoutes = () => { const v = routesVault(); return v ? readRoutes(v) : null; };

/** A host/path glob as a RegExp over `host + pathname`, matching at a segment end. */
export function hostRe(glob) {
  const body = String(glob).replace(/^https?:\/\//, "").replace(/\/+$/, "").split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*");
  return new RegExp(`^${body}(?:/|$)`, "i");
}
export function onRoute(url, hosts) {
  try { const u = new URL(url); return hosts.some((h) => hostRe(h).test(`${u.host}${u.pathname}`)); } catch { return false; }
}

/** A PR body's `Preview:` line (not `Preview scope:`): { kind: "url", urls } | { kind: "none", why } | { kind: "text", text } | null.
    `none` must say why nothing anyone sees or does changes: a bare "none" is no declaration. */
export function prPreview(body) {
  const m = String(body ?? "").match(/^\s*[-*]?\s*\**preview\**:\**[ \t]*(.+)$/im);
  if (!m) return null;
  const value = m[1].trim();
  const none = value.match(/^none\b[\s,:;.\u2014-]*(.*)$/i); // read first: a reason may carry a link
  if (none) return none[1].trim().length >= 12 ? { kind: "none", why: none[1].trim() } : null;
  const urls = [...value.matchAll(/https:\/\/[^\s)\]>"'`]+/g)].map((x) => x[0]);
  if (urls.length) return { kind: "url", urls };
  return { kind: "text", text: value };
}

/** Every PR a message names: github.com/<o>/<r>/pull/<n>, <o>/<r>#<n>, or <r>#<n> for a repo a brief lists. */
export function prRefs(input, routes) {
  const known = new Map(routes.flatMap((r) => r.repos).map((x) => [x.split("/")[1]?.toLowerCase(), x.split("/")[0]]));
  const out = new Map();
  const add = (o, r, n) => { const k = `${o}/${r}#${n}`.toLowerCase(); if (!out.has(k)) out.set(k, { owner: o, repo: r, number: Number(n) }); };
  const walk = (v) => {
    if (typeof v === "string") {
      for (const m of v.matchAll(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/g)) add(m[1], m[2], m[3]);
      for (const m of v.matchAll(/(?<![\w./-])([\w.-]+)\/([\w.-]+)#(\d+)\b/g)) add(m[1], m[2], m[3]);
      for (const m of v.matchAll(/(?<![\w./-])([\w.-]+)#(\d+)\b/g)) { const o = known.get(m[1].toLowerCase()); if (o) add(o, m[1], m[2]); }
    } else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(input);
  return [...out.values()];
}

/** Every https link in a tool input, from any string field. */
export function links(input) {
  const out = [];
  const walk = (v) => {
    if (typeof v === "string") for (const m of v.matchAll(/https:\/\/[^\s)\]>"'`]+/g)) out.push(m[0]);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(input);
  return out;
}

const same = (a, b) => { try { const x = new URL(a), y = new URL(b); return x.host === y.host && x.pathname.replace(/\/+$/, "") === y.pathname.replace(/\/+$/, ""); } catch { return false; } };

/* A placeholder is no declaration: a preview still to come is not one he can look at. */
const PLACEHOLDER = /^(?:pending|tbd|tba|todo|to come|to follow|soon|later|after\b|once\b|coming|not yet\b|awaiting\b|will\b|n\/?a\b|-+$|\?+$)/i;

/** null, or why a PR body's preview declaration does not stand for this route. The one test both gates use.
    web, artifact: a link on the brief's preview-hosts, or `none, <why>`. native, figma: the build he runs, named by its
    number or version (a digit) and not opening with a placeholder, or `none, <why>`. missing: only `none, <why>` (there is no route to make one by). */
export function declarationProblem(route, body) {
  const decl = prPreview(body);
  const how = route.preview === "missing"
    ? `${route.project} has no preview route yet (${route.row || "its brief names no row"}): build that first; only \`Preview: none, <why nothing anyone sees or does changes>\` passes until then`
    : LINKED.has(route.preview)
      ? `put \`Preview: <link>\` in the PR body, the link on ${route.project}'s preview hosts (${route.hosts.join(", ")}; projects/${route.project}/${route.project}-brief.md, **Preview.**), or \`Preview: none, <why nothing anyone sees or does changes>\``
      : `put \`Preview: <the build he runs, by its number or version>\` in the PR body (${route.project}'s brief, **Preview.**), or \`Preview: none, <why nothing anyone sees or does changes>\``;
  if (!decl) return `declares no preview: ${how}`;
  if (decl.kind === "none") return null;
  if (route.preview === "missing") return `declares a preview, but ${how}`;
  if (LINKED.has(route.preview)) {
    if (decl.kind !== "url" || !decl.urls.some((u) => onRoute(u, route.hosts))) return `declares no preview link on ${route.project}'s preview hosts: ${how}`;
    return null;
  }
  const words = decl.kind === "text" ? decl.text : decl.urls.join(" ");
  return PLACEHOLDER.test(words.trim()) || !/\d/.test(words) ? `declares "${words}", which names no build he can run (a number or version): ${how}` : null;
}

/** null, or why a message naming PRs may not go out. readPr(owner, repo, number) → { state, draft, body } or throws.
    An open, ready PR of a project with something to view must declare its preview (declarationProblem), and a message
    naming it carries that link, so no ask for his go on a change he could see goes out without the thing to see.
    A PR GitHub will not show (a coordinator has no GitHub access) is not held here: merge-review-gate reads it at merge. */
export function previewHeld(input, routes, readPr) {
  const sent = links(input);
  const why = [];
  for (const ref of prRefs(input, routes)) {
    const route = routeForRepo(routes, ref.owner, ref.repo);
    if (!route || route.preview === "none") continue;
    const name = `${ref.owner}/${ref.repo}#${ref.number}`;
    let pr;
    try { pr = readPr(ref.owner, ref.repo, ref.number); } catch { continue; }
    if (pr?.state !== "open" || pr?.draft) continue;
    const bad = declarationProblem(route, pr.body);
    if (bad) { why.push(`${name} ${bad}; then send the message with that link`); continue; }
    const decl = prPreview(pr.body);
    if (decl.kind === "url" && LINKED.has(route.preview)) {
      const own = decl.urls.filter((u) => onRoute(u, route.hosts));
      if (!own.some((d) => sent.some((u) => same(u, d)))) why.push(`${name}'s preview is ${own[0]}: carry that link in the message, opening it (present-for-review § 4)`);
    }
  }
  return why.length ? why.join(" | ") : null;
}
