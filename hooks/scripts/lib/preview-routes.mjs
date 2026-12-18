/* preview-routes — how each project's previews are made, read from the one place threads read: the project brief's
   frontmatter (vault `projects/<p>/<p>-brief.md`; the vault's brief-preview-check keeps every brief carrying it).
   DISC-542 (operator 18 Dec 2026, Tally screenshot: a thread asked his go to merge and deploy a change he could see, with
   no preview link, and when he asked for one did not know how Tally previews had been made). Fields:
     repos:          [Owner/repo, ...]  the repos whose PRs are this project's work
     preview:        web | artifact | native | figma | missing | none
     preview-hosts:  [host/path glob, ...]  where a web or artifact preview's link lives (`*` = within one segment)
     preview-row:    the backlog row that builds the route, when preview is missing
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
    out.push({ project: p, repos: [fm.repos ?? []].flat(), preview: fm.preview, hosts: [fm["preview-hosts"] ?? []].flat(), row: fm["preview-row"] || null, file });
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
  const urls = [...value.matchAll(/https:\/\/[^\s)\]>"'`]+/g)].map((x) => x[0]);
  if (urls.length) return { kind: "url", urls };
  const none = value.match(/^none\b[\s,:;.\u2014-]*(.*)$/i);
  if (none) return none[1].trim().length >= 12 ? { kind: "none", why: none[1].trim() } : null;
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

/** How a route reads in a refusal: the brief's file and its preview kind. */
const routeWords = (route) => route.preview === "missing"
  ? `${route.project} has no preview route yet (${route.row || "its brief names no row"}): build that first, since nothing he can look at can be asked about`
  : `${route.project}'s brief says how its previews are made (projects/${route.project}/${route.project}-brief.md, **Preview.**)`;

/** null, or why a message naming PRs may not go out. readPr(owner, repo, number) → { state, draft, body } or throws.
    An open, ready PR of a project with something to view must declare its preview (`Preview:` in its body), and a
    message naming it carries that link, so no ask for his go on a change he could see goes out without the thing to see.
    A PR GitHub will not show falls back to the brief: the message must carry a link on the route's hosts. */
export function previewHeld(input, routes, readPr) {
  const sent = links(input);
  const why = [];
  for (const ref of prRefs(input, routes)) {
    const route = routeForRepo(routes, ref.owner, ref.repo);
    if (!route || route.preview === "none") continue;
    const name = `${ref.owner}/${ref.repo}#${ref.number}`;
    let pr;
    try { pr = readPr(ref.owner, ref.repo, ref.number); } catch (e) {
      if (LINKED.has(route.preview) && !sent.some((u) => onRoute(u, route.hosts)))
        why.push(`${name}: GitHub would not show it (${String(e?.message || e).split("\n")[0]}), and the message carries no preview link on ${route.project}'s route (${route.hosts.join(", ")}); ${routeWords(route)}`);
      else if (route.preview === "missing") why.push(`${name}: ${routeWords(route)}`);
      continue;
    }
    if (pr?.state !== "open" || pr?.draft) continue;
    const decl = prPreview(pr.body);
    if (!decl) { why.push(`${name} declares no preview. ${routeWords(route)}. Make it, put \`Preview: <link>\` in the PR body (a native or Figma build: \`Preview: <the build he ran>\`; nothing anyone sees or does changes: \`Preview: none, <why>\`), then send the message with the link`); continue; }
    if (decl.kind === "url" && !decl.urls.some((d) => sent.some((u) => same(u, d))))
      why.push(`${name}'s preview is ${decl.urls[0]}: carry that link in the message, opening it (present-for-review § 4)`);
  }
  return why.length ? why.join(" | ") : null;
}
