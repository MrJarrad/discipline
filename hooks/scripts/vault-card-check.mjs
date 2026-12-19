#!/usr/bin/env node
/* vault-card-check — DISC-399. The card gate (card-gate.mjs) reads the portfolio's own docs/site; the other four
   projects (handoff toolkit, discipline, design system, hoverboard) keep their feature cards in the vault, in a
   different repo from the code. A code PR cannot carry a card that lives in another repo, so "the card is in the same
   diff" cannot hold there. What does hold is two mechanical checks over the card set and the code clone:

     audit    the card set is well formed and covers the code            (exit 1 on a gap)
              - every card has its sections and a `checked:` stamp
              - every card is in the inventory and every inventory card exists
              - every code file under the project's roots is claimed by an inventory row
              - stale cards are LISTED (files changed since the card's `checked:` sha, mapped to the card)
     change   a code range base..head: every card the changed files map to must be among the vault's changed files
              (--vault-files a,b or --vault-base/--vault-head), or a commit carries `Card: no change — <reason>`
              (the same escape as card-gate).

     node vault-card-check.mjs audit  --vault <clone> --project <ht|dc|ds|hb> --repo <name>=<clone> [--repo ...] [--fail-stale]
     node vault-card-check.mjs change --vault <clone> --project <p> --repo <name>=<clone> --base <ref> --head <ref>
                                      (--vault-files <a,b> | --vault-base <ref> --vault-head <ref>)

     node vault-card-check.mjs change --vault <clone> --project <p> --repo <name>=<clone> --pr <n> [--head <sha>]
                                      the merge call's form (DISC-407): the PR's range and its paired vault diff are found here

   The paired vault diff (`pairedVaultFiles`, DISC-407): the merge hook has no GitHub access, so the vault change that carries a
   code PR's cards is found by two marks git can read. (1) A vault branch with the SAME NAME as the code PR's head branch (the
   name comes from `git ls-remote` on the code clone: the branch whose tip is the PR head), diffed against the vault's main.
   (2) After that vault PR merged and its branch went, a commit on the vault's main whose message names `<repo> #<n>` (the
   filing convention: "... (discipline #348)"). Cards found by either mark count. No mark: no cards, so the miss names both marks.

   Prints {"vaultCardCheck":{ok,mode,...}}; exit 0 pass, 1 fail, 2 usage. Pure functions are exported for the tests.
   Matching is by name: an inventory row's backticked tokens (`src/clean-model/`, `viewer.ts`, `commit-gate`,
   `loader*.css`) claim code files by directory, path suffix, basename or basename without extension. A card counts
   when it is in the vault diff; whether it says the right thing is the reviewer's read.
   Scope: code files only (.md and .json are out of scope), so edits to skills/*.md, agents/*.md and doer-rules.md
   demand no card here. A directory token (`companion/`) claims every file under it, new ones included, and a file
   named by several rows needs each of those cards. A row under a heading naming another repo claims nothing here. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { prRange } from "./card-gate.mjs";

/* Per project: where its features live in the vault, the code repo it describes and the roots that must be claimed. */
export const PROJECTS = {
  ht: { dir: "handoff-toolkit", repo: "handoff-css", roots: ["src/", "bin/"], other: ["figma-plugins", "jhd-design-system"] },
  dc: { dir: "jhd-discipline", repo: "discipline", roots: ["skills/", "agents/", "hooks/bin/", "hooks/scripts/"] },
  ds: { dir: "jhd-design-system", repo: "jhd-design-system", roots: ["src/"] },
  hb: { dir: "hoverboard", repo: "jhd-hoverboard", roots: ["src/"] },
};
export const SECTIONS = ["Summary", "How it behaves now", "Rulings", "Code", "Connects to", "Files and contracts", "How to test it", "Open disagreements", "Changelog"];
export const EXEMPT = /^Card:\s*no change\s*[—–-]+\s*(\S.*)$/im;
const TEST = /(?:\.(?:test|spec)\.[a-z]+$|(?:^|\/)(?:__tests__|fixtures|evals?)\/|\.test\.)/;
const CODE = /\.(?:[cm]?[jt]sx?|css|sh|py|md|json)$/;

/* Card name from a file name: `ds-card-badge.md` -> `ds-card-badge`; the template and non-cards -> null. */
export const cardName = (file) => {
  const m = /(?:^|\/)([a-z]+-card-[a-z0-9-]+)\.md$/.exec(file);
  return m && !m[1].endsWith("-card-template") ? m[1] : null;
};

/* `key: value` frontmatter, flat. */
export function frontmatter(md) {
  const m = /^---\n([\s\S]*?)\n---/.exec(String(md));
  const out = {};
  for (const l of (m?.[1] || "").split("\n")) { const k = /^([a-z_]+):\s*(.*)$/.exec(l); if (k) out[k[1]] = k[2].trim(); }
  return out;
}

/* `checked: handoff-css e9166b1 · figma-plugins 7e5099a` -> [{repo, sha}]; prose after a sha is ignored. */
export function parseChecked(value) {
  return [...String(value || "").matchAll(/([a-z][a-z-]*)\s+([0-9a-f]{7,40})\b/g)].map((m) => ({ repo: m[1], sha: m[2] }));
}

/* Inventory rows -> [{tokens, cards, other}]: every table row naming a card claims the backticked tokens before its card
   links. A row under a `##` heading that names another repo (`other`, e.g. `figma-plugins/handoff/`) describes that repo's
   files: it keeps its cards (they exist) but claims nothing in this one, so its `src/` is never this repo's `src/`. */
export function parseInventory(md, other = []) {
  const rows = [];
  let foreign = false;
  for (const line of String(md).split("\n")) {
    if (/^#{1,6}\s/.test(line)) { foreign = other.some((r) => line.includes(r)); continue; }
    if (!line.startsWith("|")) continue;
    const cards = [...line.matchAll(/\[\[([a-z]+-card-[a-z0-9-]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]).filter((c) => !c.endsWith("-card-template"));
    if (!cards.length) continue;
    const head = line.slice(0, line.indexOf("[[")); // tokens in the card column's own prose do not claim files
    const tokens = [...head.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter(Boolean);
    rows.push({ tokens: foreign ? [] : tokens, cards, ...(foreign ? { other: true } : {}) });
  }
  return rows;
}

const esc = (s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
/* One token as a matcher over repo-relative paths. */
export function tokenMatcher(token) {
  const t = token.replace(/^\.\//, "").replace(/\(.*?\)\s*$/, "").trim();
  if (!t || /\s/.test(t)) return () => false;
  if (t.endsWith("/")) return (f) => f.startsWith(t) || f.includes(`/${t}`);
  if (t.includes("*")) { const re = new RegExp(`(?:^|/)${esc(t).replace(/\\\*/g, "[^/]*").replace(/\*/g, "[^/]*")}$`); return (f) => re.test(f); }
  return (f) => { const base = f.slice(f.lastIndexOf("/") + 1); return f === t || f.endsWith(`/${t}`) || base === t || base.replace(/\.[^.]+$/, "") === t; };
}

/* file -> cards that claim it (empty = unclaimed). */
export function claim(files, rows) {
  const ms = rows.map((r) => ({ r, fns: r.tokens.map(tokenMatcher) }));
  return new Map(files.map((f) => [f, [...new Set(ms.filter((m) => m.fns.some((fn) => fn(f))).flatMap((m) => m.r.cards))]]));
}

/* Pure audit over already-read inputs: cards = {name: md}, inventory md, files = code files under the roots. */
export function audit({ cards, inventory, files, stale = new Map(), other = [] }) {
  const rows = parseInventory(inventory, other);
  const inInventory = new Set(rows.flatMap((r) => r.cards));
  const claimed = claim(files, rows);
  const structure = [];
  for (const [name, md] of Object.entries(cards)) {
    const fm = frontmatter(md);
    if (!parseChecked(fm.checked).length && !/^vault\b/i.test(fm.checked || "")) structure.push({ card: name, problem: "no `checked: <repo> <sha>` stamp" });
    const heads = [...String(md).matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1].toLowerCase());
    const missing = SECTIONS.filter((s) => !heads.some((h) => h.startsWith(s.toLowerCase())));
    if (missing.length) structure.push({ card: name, problem: `missing section${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}` });
    if (!inInventory.has(name)) structure.push({ card: name, problem: "in no inventory row (the card owns no code)" });
  }
  for (const c of inInventory) if (!(c in cards)) structure.push({ card: c, problem: "named in the inventory but the card file does not exist" });
  const unclaimed = [...claimed].filter(([, c]) => !c.length).map(([f]) => f);
  const staleList = [...stale].map(([card, v]) => ({ card, ...v })).filter((s) => s.files.length);
  return { structure, unclaimed, stale: staleList, cards: Object.keys(cards).length, files: files.length };
}

/* Pure change check: cards the changed files map to must be in the vault's changed files, or an exemption. A deleted
   file needs no inventory row (the paired vault change may already have removed it); one a row still claims names its card. */
export function changeCheck({ files, rows, vaultFiles, exempt, deleted = [] }) {
  const claimed = claim(files, rows);
  const unmapped = [...claimed].filter(([f, c]) => !c.length && !deleted.includes(f)).map(([f]) => f);
  const need = new Map();
  for (const [f, cs] of claimed) for (const c of cs) need.set(c, [...(need.get(c) || []), f]);
  const present = new Set(vaultFiles.map(cardName).filter(Boolean));
  const missing = [...need].filter(([c]) => !present.has(c)).map(([card, modules]) => ({ card, modules }));
  const why = String(exempt ?? "").trim();
  const clean = !missing.length && !unmapped.length;
  return { ok: clean || (!!why && !unmapped.length), files, missing, unmapped, ...(why && !clean ? { exempt: why } : {}) };
}

const git = (repo, ...a) => {
  const r = spawnSync("git", ["-C", repo, ...a], { encoding: "utf8", timeout: 120000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || r.error?.message || "").trim().split("\n")[0] };
};
const inScope = (f, roots) => roots.some((r) => f.startsWith(r)) && CODE.test(f) && !TEST.test(f) && !/\.md$/.test(f) && !/\.json$/.test(f);

function readSet(vault, project) {
  const p = PROJECTS[project];
  const dir = join(vault, "projects", p.dir, "features");
  const names = existsSync(dir) ? readdirSync(dir) : [];
  const cards = {};
  for (const n of names) { const c = cardName(n); if (c) cards[c] = readFileSync(join(dir, n), "utf8"); }
  const invFile = names.find((n) => n.endsWith("-inventory.md"));
  return { cards, inventory: invFile ? readFileSync(join(dir, invFile), "utf8") : "", dir };
}

export function runAudit({ vault, project, repos }) {
  const p = PROJECTS[project];
  const { cards, inventory } = readSet(vault, project);
  const clone = repos[p.repo];
  if (!inventory) return { ok: false, mode: "audit", project, reason: `no ${project}-inventory.md under projects/${p.dir}/features` };
  if (!clone) return { ok: false, mode: "audit", project, reason: `--repo ${p.repo}=<clone> is required for ${project}` };
  const ls = git(clone, "ls-files");
  if (!ls.ok) return { ok: false, mode: "audit", project, reason: `cannot list ${p.repo}: ${ls.err}` };
  const files = ls.out.split("\n").filter((f) => inScope(f, p.roots));
  const rows = parseInventory(inventory, p.other);
  const stale = new Map();
  const unreadable = [];
  for (const [name, md] of Object.entries(cards)) {
    const st = parseChecked(frontmatter(md).checked).find((c) => c.repo === p.repo);
    if (!st) continue;
    const d = git(clone, "diff", "--name-only", "--no-renames", `${st.sha}..HEAD`);
    if (!d.ok) { unreadable.push({ card: name, sha: st.sha, why: d.err }); continue; }
    const mine = d.out.split("\n").filter((f) => inScope(f, p.roots) && claim([f], rows).get(f).includes(name));
    stale.set(name, { checked: st.sha, files: mine });
  }
  const a = audit({ cards, inventory, files, stale, other: p.other });
  return { ok: !a.structure.length && !a.unclaimed.length, mode: "audit", project, ...a, unreadable };
}

const VAULT_MAIN = ["origin/main", "main", "origin/HEAD"];
const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* Files the vault changed for one code PR, from the two marks above: { files, via, reason? }. `reason` is set only when
   neither mark could be read (a failed fetch or ls-remote), so the caller can tell "no cards" from "could not look". */
export function pairedVaultFiles({ vault, clone, repo, pr, head }) {
  git(vault, "fetch", "-q", "origin", "main");
  const main = VAULT_MAIN.find((r) => git(vault, "rev-parse", "--verify", "-q", r).ok);
  if (!main) return { files: [], via: [], reason: `vault ${vault} has no main to compare with` };
  const files = new Set();
  const via = [];
  let unread = null;
  // (2) a vault commit on main that names this PR: "discipline #348", "discipline #348, #350", "discipline #341, #348"
  const grep = `${escRe(repo)} ?(#[0-9]+(, ?| and |/))*#${pr}([^0-9]|$)`;
  const log = git(vault, "log", main, "-E", `--grep=${grep}`, "--name-only", "--format=");
  if (!log.ok) unread = `vault log failed: ${log.err}`;
  else for (const f of log.out.split("\n").filter(Boolean)) { files.add(f); if (!via.includes(`vault main commit naming ${repo} #${pr}`)) via.push(`vault main commit naming ${repo} #${pr}`); }
  // (1) the same-named vault branch
  const heads = git(clone, "ls-remote", "origin", "refs/heads/*");
  if (!heads.ok) unread = `${unread ? `${unread}; ` : ""}ls-remote on the ${repo} clone failed: ${heads.err}`;
  else {
    const names = heads.out.split("\n").map((l) => l.split("\t")).filter(([sha, ref]) => sha === head && ref).map(([, ref]) => ref.replace(/^refs\/heads\//, ""));
    for (const name of names) {
      const local = `refs/vault-card-pair/${name}`;
      if (!git(vault, "fetch", "-q", "origin", `+refs/heads/${name}:${local}`).ok) continue; // no vault branch of that name
      for (const step of [null, "--deepen=50", "--deepen=500", "--unshallow"]) {
        if (step) git(vault, "fetch", "-q", step, "origin", `+refs/heads/${name}:${local}`);
        if (git(vault, "merge-base", main, local).ok) break;
        if (git(vault, "rev-parse", "--is-shallow-repository").out !== "true") break;
      }
      const d = git(vault, "diff", "--name-only", "--no-renames", `${main}...${local}`);
      if (!d.ok) { unread = `${unread ? `${unread}; ` : ""}vault branch ${name}: diff failed (${d.err})`; continue; }
      for (const f of d.out.split("\n").filter(Boolean)) files.add(f);
      via.push(`vault branch ${name}`);
    }
  }
  return { files: [...files], via, ...(unread && !via.length ? { reason: unread } : {}) };
}

export function runChange({ vault, project, repos, base, head, vaultFiles }) {
  const p = PROJECTS[project];
  const { inventory } = readSet(vault, project);
  const clone = repos[p.repo];
  const bad = (reason) => ({ ok: false, mode: "change", project, files: [], missing: [], unmapped: [], reason });
  if (!inventory) return bad(`no ${project}-inventory.md under projects/${p.dir}/features: restore it`);
  if (!clone) return bad(`--repo ${p.repo}=<clone> is required for ${project}`);
  const d = git(clone, "diff", "--name-status", "--no-renames", `${base}...${head}`);
  if (!d.ok) return bad(`diff failed: ${d.err}`);
  const rows = d.out ? d.out.split("\n").map((l) => l.split("\t")) : [];
  const files = rows.map((r) => r[1]).filter((f) => inScope(f, p.roots));
  const log = git(clone, "log", "--format=%B", `${base}..${head}`);
  const exempt = EXEMPT.exec(log.out || "")?.[1];
  const deleted = rows.filter((r) => r[0] === "D").map((r) => r[1]);
  const v = changeCheck({ files, rows: parseInventory(inventory, p.other), vaultFiles, exempt, deleted });
  return { mode: "change", project, ...v };
}

if (process.argv[1] && process.argv[1].endsWith("vault-card-check.mjs")) {
  const argv = process.argv.slice(2);
  const mode = argv[0];
  const all = (k) => argv.flatMap((a, i) => (a === k ? [argv[i + 1]] : []));
  const arg = (k) => all(k)[0];
  const repos = Object.fromEntries(all("--repo").map((s) => { const i = s.indexOf("="); return [s.slice(0, i), s.slice(i + 1)]; }));
  const vault = arg("--vault"), project = arg("--project");
  if (!["audit", "change"].includes(mode) || !vault || !PROJECTS[project]) {
    console.error("usage: node vault-card-check.mjs (audit|change) --vault <clone> --project <ht|dc|ds|hb> --repo <name>=<clone> [audit: --fail-stale] [change: (--base <ref> --head <ref> | --pr <n> [--head <sha>]) (--vault-files <a,b> | --vault-base <ref> --vault-head <ref>)]");
    process.exit(2);
  }
  let v;
  if (mode === "audit") {
    v = runAudit({ vault, project, repos });
    if (argv.includes("--fail-stale") && v.stale?.length) v.ok = false;
  } else {
    let vaultFiles = (arg("--vault-files") || "").split(",").filter(Boolean);
    if (!vaultFiles.length && arg("--vault-base") && arg("--vault-head")) {
      const d = git(vault, "diff", "--name-only", "--no-renames", `${arg("--vault-base")}...${arg("--vault-head")}`);
      if (!d.ok) { console.log(JSON.stringify({ vaultCardCheck: { ok: false, mode, project, files: [], missing: [], unmapped: [], reason: `vault diff failed: ${d.err}` } })); process.exit(1); }
      vaultFiles = d.out.split("\n").filter(Boolean);
    }
    const pr = Number(arg("--pr"));
    if (Number.isInteger(pr) && pr > 0) {
      const p = PROJECTS[project];
      const clone = repos[p.repo];
      const fail = (reason) => { console.log(JSON.stringify({ vaultCardCheck: { ok: false, mode, project, files: [], missing: [], unmapped: [], reason } })); process.exit(1); };
      if (!clone) fail(`--repo ${p.repo}=<clone> is required for ${project}`);
      const r = prRange({ repo: clone, pr, head: arg("--head") });
      if (!r.base) fail(r.reason);
      const pair = pairedVaultFiles({ vault, clone, repo: p.repo, pr, head: r.head });
      v = runChange({ vault, project, repos, base: r.base, head: r.head, vaultFiles: [...new Set([...vaultFiles, ...pair.files])] });
      v.pairedVia = pair.via;
      if (pair.reason && !v.ok) v.reason = `the paired vault diff could not be read: ${pair.reason}`;
    } else {
      if (!arg("--base") || !arg("--head")) { console.error("change needs --base and --head, or --pr"); process.exit(2); }
      v = runChange({ vault, project, repos, base: arg("--base"), head: arg("--head"), vaultFiles });
    }
  }
  console.log(JSON.stringify({ vaultCardCheck: v }));
  process.exit(v.ok ? 0 : 1);
}
