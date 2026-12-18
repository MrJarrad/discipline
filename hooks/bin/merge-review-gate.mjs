#!/usr/bin/env node
/* PreToolUse (Bash, and a GitHub MCP `merge_pull_request` call) — makes "every merge has a reviewer verdict first"
   (HARD-RULES 6, `2026-10-09-every-merge-reviewed`) mechanical for every way a thread can merge.
   Which merge: a Bash command is read by the shared walker (`mergeTargets` in lib/git-command-target.mjs):
   `gh api -X PUT repos/<o>/<r>/pulls/<n>/merge` (and `…/ccr/auto_merge`), curl PUT to the same path, `gh pr merge`,
   `node …/merge-after-review.mjs --pr`, each through `bash -c`, `command`, an absolute path, `env VAR=…`, eval, a pipe
   or heredoc into a shell. A merge-shaped command whose PR cannot be told (a graphql mutation, a variable for the
   number) is refused with the form to use; it is never passed as unparsed. A command that merges nothing costs no
   GitHub call.
   What it needs: the merge pins one literal 40-hex head (merge-after-review.mjs pins the live head itself), and the
   latest review on that head, read from GitHub with gh (issue comments and PR reviews, every page), says `merge: yes`
   in the shape `reviewVerdict` reads (skills/merge-review/SKILL.md § Verdict). Only the repo owner and the
   authenticated gh user count as authors. Limit: every fleet agent posts as that login, so the gate proves a verdict
   on the head exists, not who wrote it.
   MrJarrad/jhd-vault: a records-only PR (`notesOnly` over every changed file, read from GitHub) needs no verdict; a PR
   touching text agents follow does (`2026-11-29-vault-prs-reviewed-when-agents-follow-the-text`); no operator go is
   read (`2026-11-30-vault-only-changes-merge-on-independent-review`). Every vault merge also needs a list-drift-check
   stamp in this session (DISC-395: a foreground Bash run of a Discipline install's list-drift-check.mjs with --vault
   and --new-vs and nothing after it, read by the shared walker, DISC-489) naming the pinned head, a clean tree and no failing finding added over its base, and no red or unfinished
   check run on the head (DISC-360 R15; none at all is fine, the vault runs no PR-triggered Actions).
   Every merge is also refused when its title, body or a commit message puts a closing keyword before an open PR, or an
   open issue in another repo, since merging would close it (`closingRefs` below; DISC-502).
   Every merge is also refused when its changed paths include evidence, a root probe script or a handover
   (`repoClean` below; DISC-444 repos stay clean by default).
   Every merge of a PR in a repo whose project has something to view (its brief's `preview:`, scripts/lib/preview-routes.mjs)
   is also refused until the PR body declares its preview (`Preview: <link>`, the build he ran, or `none, <why>`; DISC-544):
   the backstop for a go asked without naming the PR. No vault to read briefs from: not checked.
   Fails closed: unreadable input, a PR gh cannot read, or any crash denies, naming why. Every import is inside the
   try, so a module that fails to load denies too. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
/* list-drift-check.mjs as installed beside this gate: the path a refusal names. */
const OWN_LIST_CHECK = resolve(HERE, "..", "scripts", "list-drift-check.mjs");
/* The clone the stamp came from must fetch from MrJarrad/jhd-vault. */
const VAULT_ORIGIN = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)mrjarrad\/jhd-vault(?:\.git)?\/?$/i;
const SHA = /^[0-9a-f]{40}$/;
const NAME = /^[\w.-]+$/;

function deny(reason) {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `merge-review-gate: ${reason}` } }));
  process.exit(0);
}

/* The gate answers inside its hook timeout (hooks.json: 90 s), because a hook that times out does not block the call:
   every GitHub read shares one 60 s budget, and a read past it throws, which denies. */
const DEADLINE = Date.now() + 60000;
/* One GitHub REST read through gh (the session's own credentials); throws with gh's first error line. */
function api(path) {
  const left = DEADLINE - Date.now();
  if (left < 1000) throw new Error(`gh api ${path}: GitHub did not answer within the gate's 60 s`);
  try {
    return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", timeout: Math.min(15000, left), maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }));
  } catch (e) {
    throw new Error(`gh api ${path}: ${String(e.stderr || e.message).trim().split("\n")[0]}`);
  }
}
/* Every row of a paged list, page 1 through the first short page; `pick` takes the rows out of one page's JSON. */
function pages(path, pick = (j) => j) {
  const rows = [];
  for (let page = 1; page <= 100; page++) {
    const got = pick(api(`${path}?per_page=100&page=${page}`));
    if (!Array.isArray(got)) throw new Error(`gh api ${path}: page ${page} is not a list`);
    rows.push(...got);
    if (got.length < 100) return rows;
  }
  throw new Error(`gh api ${path}: more than 100 pages`);
}

/* A Discipline install's own list-drift-check.mjs: the one beside this gate, or the same script in another install
   under the Claude plugins folder (another release in the cache, the marketplace clone, an account-synced copy). An
   update between the check and the merge moves this gate to a new release folder, and a cloud thread can load the
   plugin from the cache or by account sync, so the path a thread ran is not always this gate's own (DISC-489). A copy
   anywhere else is not proof. */
const PLUGINS = resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "plugins");
const INSTALLED = /^(?:cache\/discipline\/discipline\/(\d+\.\d+\.\d+)|marketplaces\/discipline|synced\/[\w.-]+\/discipline)\/hooks\/scripts\/list-drift-check\.mjs$/;
function ownListCheck(path) {
  if (path === OWN_LIST_CHECK) return true;
  const rel = relative(PLUGINS, path).split(sep).join("/");
  const m = !rel.startsWith("../") && !isAbsolute(rel) && INSTALLED.exec(rel);
  if (!m) return false;
  /* The install's own manifest names the plugin (and, for a release folder, that release), as the plugin manager
     writes it; a folder made by hand under the plugins folder without one is not an install. */
  try {
    const manifest = JSON.parse(readFileSync(resolve(dirname(path), "..", "..", ".claude-plugin", "plugin.json"), "utf8"));
    return manifest?.name === "discipline" && (!m[1] || manifest.version === m[1]);
  } catch { return false; }
}

/* Why one Bash run is not a list-drift-check proof run, or null when it is. Read by the shared walker, so quoting, a
   leading `cd`, a relative or `~` path and `bash -c` read as the shell runs them. It is one: the line runs this plugin's
   script with node once, with only --vault, --new-vs (and --repo) and their values, and nothing else but `cd`, so no
   other command can print after it, change its output or stand in for it. */
function notAProofRun(input, cwd, shellCommands) {
  if (input?.run_in_background) return "it ran in the background, so its stamp is not in its result: run it in the foreground";
  const command = String(input?.command || "");
  if (/[$`]/.test(command)) return "it uses a shell variable or substitution, so the gate cannot tell what ran: write every path out in full";
  if (/[<>]/.test(command)) return "its input or output is redirected, so the result is not the check's own output: run it with no redirect";
  if (/(^|[^&])&([^&]|$)/.test(command)) return "it is sent to the background with `&`, so its stamp is not in its result: run it in the foreground";
  const cmds = shellCommands(command, cwd);
  /* Nothing may stand in front of node or change what it runs: no VAR=value (NODE_OPTIONS, PATH), no wrapper word
     (env, exec, timeout, sudo, xargs), and node by that name, not a path to another binary. `bash -c '…'` lists itself
     and the command it runs; the walker already listed what runs inside it. */
  const name = (c) => c.words[0];
  const plain = (c) => !c.lead.length && !Object.keys(c.env).length;
  const wrapper = (c) => plain(c) && (["cd", "pushd"].includes(name(c)) || (["bash", "sh", "zsh"].includes(name(c)) && c.words.length === 3 && /^-[a-z]*c[a-z]*$/.test(c.words[1])));
  const runs = cmds.filter((c) => basename(name(c)) === "node");
  if (runs.length !== 1 || cmds.some((c) => !runs.includes(c) && !wrapper(c))) return "the line runs other commands too (a pipe, a wrapper or a second command), so its output is not the check's alone: run the check by itself (a leading `cd` is fine)";
  const [run] = runs;
  if (name(run) !== "node" || !plain(run)) return "something stands in front of node or replaces it (a VAR=value, a wrapper such as env or timeout, or a path to node), so the gate cannot tell what ran: start the command with `node`";
  if (String(run.words[1] || "").startsWith("-")) return "node is given options of its own, which can change what the script prints: run `node <script>` with no node options";
  const script = resolve(run.cwd, run.words[1] === "~" || String(run.words[1]).startsWith("~/") ? join(homedir(), run.words[1].slice(1)) : String(run.words[1] || ""));
  if (!ownListCheck(script)) return `it ran ${script}, which is not a Discipline install's list-drift-check.mjs (a copy is not proof)`;
  const w = run.words.slice(2);
  const flags = w.filter((_, k) => k % 2 === 0);
  if (w.length % 2 || !flags.every((x) => ["--vault", "--new-vs", "--repo"].includes(x)) || !flags.includes("--vault") || !flags.includes("--new-vs") || w.some((x, k) => k % 2 && x.startsWith("-"))) return "it does not run the check with exactly --vault <PR head worktree> --new-vs <fresh origin/main worktree> (and --repo); --fix and other flags are not a merge proof";
  return null;
}

/* The list-drift-check stamps this session printed (the JSON line that ends the output of each proof run), and the
   runs that mention the script but are not proof runs, each with why, so a refusal can say what to change. */
function driftStamps(transcriptPath, shellCommands) {
  let lines = [];
  try { lines = readFileSync(transcriptPath, "utf8").split("\n"); } catch {}
  const runs = new Map(), stamps = [], skipped = [];
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    for (const part of Array.isArray(e?.message?.content) ? e.message.content : []) {
      if (part?.type === "tool_use" && part.name === "Bash") runs.set(part.id, { input: part.input, cwd: String(e.cwd || process.cwd()) });
      if (part?.type !== "tool_result" || !runs.has(part.tool_use_id)) continue;
      const { input, cwd } = runs.get(part.tool_use_id);
      const command = String(input?.command || "");
      if (!command.includes("list-drift-check")) continue;
      const why = notAProofRun(input, cwd, shellCommands);
      if (why) { skipped.push({ command, why }); continue; }
      const text = Array.isArray(part.content) ? part.content.map((p) => p?.text || "").join("") : String(part.content || "");
      let d;
      try { d = JSON.parse(text.trim().split("\n").pop()).listDriftCheck; } catch {}
      if (!d) { skipped.push({ command, why: "its output does not end in the check's stamp line" }); continue; }
      if (VAULT_ORIGIN.test(String(d.origin || ""))) stamps.push(d);
      else skipped.push({ command, why: `it checked a clone whose origin is ${d.origin || "unset"}, not MrJarrad/jhd-vault` });
    }
  }
  return { stamps, skipped };
}

/* DISC-395: null when a stamp names the pinned head, a base other than it, a clean tree and no failing finding added,
   else the reason. Limit: the stamp's base is whatever worktree the run named; the gate cannot tell it is current
   origin/main, so the command in the reason says to build it from a fresh fetch. */
function driftProblem({ stamps, skipped }, head) {
  const how = `run \`node ${OWN_LIST_CHECK} --vault <worktree of the PR head> --new-vs <worktree of a fresh origin/main>\` (paths written out, in the foreground, nothing piped after it, no --fix; a leading \`cd\` is fine) and merge only when it adds no failing finding`;
  const last = skipped.at(-1);
  if (!stamps.length) return `no list-drift-check result in this session${last ? ` (${skipped.length} run${skipped.length > 1 ? "s" : ""} did not count; the last, \`${last.command.slice(0, 160)}\`, because ${last.why})` : ""}: ${how}`;
  const mine = stamps.filter((d) => String(d.head || "").toLowerCase() === head);
  if (!mine.length) return `the list-drift-check results in this session are for another head (${String(stamps.at(-1).head || "?").slice(0, 7)}), not ${head.slice(0, 7)}: ${how}`;
  const based = mine.filter((d) => SHA.test(String(d.base || "")) && String(d.base).toLowerCase() !== head);
  if (!based.length) return `the list-drift-check result names no base different from head ${head.slice(0, 7)}, so it compared the PR with itself: ${how}`;
  if (based.some((d) => d.clean === true && d.added === 0)) return null;
  const d = based.at(-1);
  return d.clean !== true ? `the list-drift-check ran on a tree with uncommitted changes, so it does not describe head ${head.slice(0, 7)}: commit or clean the worktree and re-run` : `list-drift-check adds ${d.added} failing finding(s) over its base: fix them, then re-run`;
}

const RED_CONCLUSIONS = new Set(["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"]);
/* DISC-360 R15: null when no check run on the head is red, unfinished or untied to it, else the reason. */
function checkRunsProblem(runs, head) {
  const bare = runs.filter((r) => !r?.head_sha || !r?.status);
  if (bare.length) return `check run ${bare.map((r) => r?.name || "(unnamed)").join(", ")} carries no head_sha or no status, so it cannot be tied to head ${head.slice(0, 7)} as finished`;
  const other = runs.filter((r) => String(r.head_sha).toLowerCase() !== head);
  if (other.length) return `check run ${other[0].name} is for another head (${String(other[0].head_sha).slice(0, 7)}), not ${head.slice(0, 7)}`;
  const red = runs.filter((r) => RED_CONCLUSIONS.has(String(r?.conclusion || "").toLowerCase()));
  if (red.length) return `check run ${red.map((r) => `${r.name} (${r.conclusion})`).join(", ")} is red: fix it, never merge over it`;
  const open = runs.filter((r) => r.status !== "completed");
  if (open.length) return `check run ${open.map((r) => r.name).join(", ")} has not finished: wait, then merge`;
  return null;
}

/* DISC-502: what a merge would close by a closing keyword in its text. GitHub closes an issue or PR named after close(s|d),
   fix(es|ed) or resolve(s|d) (any case, an optional colon) in a PR's title or body, or in a commit message landing on the
   default branch, as #n, GH-n, owner/repo#n or its github.com URL. 14 Dec 2026: vault #2629's body said "fix
   MrJarrad/discipline#370", and merging that record closed the open, reviewed discipline #370. Returns each reference
   once: { owner, repo, number, phrase }, a bare #n or GH-n in the merging repo. */
const CLOSING = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:([\w.-]+)\/([\w.-]+)#(\d+)|https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/(?:issues|pull)\/(\d+)|(?:#|GH-)(\d+))\b/gi;
export function closingRefs(texts, owner, repo) {
  const refs = new Map();
  for (const text of texts)
    for (const m of String(text || "").matchAll(CLOSING)) {
      const [o, r, n] = m[1] ? [m[1], m[2], m[3]] : m[4] ? [m[4], m[5], m[6]] : [owner, repo, m[7]];
      const key = `${o}/${r}#${n}`.toLowerCase();
      if (!refs.has(key)) refs.set(key, { owner: o, repo: r, number: Number(n), phrase: m[0] });
    }
  return [...refs.values()];
}
/* null, or why the merge would close something that should stay open: an open PR anywhere, or an open issue in another
   repo. An issue in the merging repo is what "Fixes #12" is for, and the PR being merged names itself harmlessly (round 2
   review of #370: its own commit message quotes the incident). A reference the gate cannot read is refused too. */
function closesOpenWork(pr, commits, t) {
  const self = `${t.owner}/${t.repo}`.toLowerCase();
  const sources = [["title", pr?.title], ["body", pr?.body], ...commits.map((c) => [`commit ${String(c?.sha || "").slice(0, 7)} message`.replace("  ", " "), c?.commit?.message])];
  const seen = new Set();
  for (const [where, text] of sources)
    for (const ref of closingRefs([text], t.owner, t.repo)) {
      const key = `${ref.owner}/${ref.repo}#${ref.number}`.toLowerCase();
      const cross = `${ref.owner}/${ref.repo}`.toLowerCase() !== self;
      if (seen.has(key) || (!cross && ref.number === Number(t.pullNumber))) continue;
      seen.add(key);
      const reword = where === "title" || where === "body"
        ? `Reword it in the PR ${where} (for example "built in" or "see"; \`gh api -X PATCH repos/${t.owner}/${t.repo}/pulls/${t.pullNumber} -F ${where}=@<file>\`), then merge`
        : `Reword that commit message (for example "built in" or "see") with a new commit on the branch, then have the new head reviewed and merge`;
      let item;
      try { item = api(`repos/${ref.owner}/${ref.repo}/issues/${ref.number}`); }
      catch (e) { return `its ${where} says "${ref.phrase}", which GitHub reads as a closing keyword, and the gate could not read ${ref.owner}/${ref.repo}#${ref.number} to see whether it is still open (${e.message}). ${reword}`; }
      if (item?.state === "open" && (cross || item?.pull_request))
        return `its ${where} says "${ref.phrase}", which GitHub reads as a closing keyword: merging would close the open ${item.pull_request ? "PR" : "issue"} ${ref.owner}/${ref.repo}#${ref.number}. ${reword}`;
    }
  return null;
}

/* Repos stay clean: null, or what the change would leave in the repo that does not belong there, by the rules a path
   alone answers (`pathFindings` in scripts/repo-clean-check.mjs; the reviewer runs the whole check on a clone). The
   repo's own `.repo-clean.json` at the head is read only when something is found. */
function repoClean(files, base, head, vault, pathFindings) {
  const list = files.map((f) => ({ path: String(f.filename), grew: Number(f.additions) > 0 }));
  if (!pathFindings(list, { vault }).length) return null;
  let allow = {};
  try { allow = JSON.parse(Buffer.from(String(api(`${base}/contents/.repo-clean.json?ref=${head}`).content || ""), "base64").toString("utf8")).allow || {}; }
  catch (e) { if (!/404|Not Found/i.test(e.message)) throw e; }
  const found = pathFindings(list, { vault, allow });
  return found.length ? `this change leaves in the repo what does not belong there: ${found.slice(0, 8).map((f) => `${f.path} (${f.why})`).join("; ")}${found.length > 8 ? `; and ${found.length - 8} more` : ""}. Remove them from the branch, or name a path the repo means to keep in its \`.repo-clean.json\`, then merge.` : null;
}

/* Why one merge may not run, or null when it may. */
function problem(t, input, { notesOnly, reviewVerdict, verdictSays, VERDICT_SHAPE, MERGE_FORM, pathFindings, shellCommands, routes = [], routeForRepo = () => null, prPreview = () => null }) {
  if (t.refuse) return `${t.refuse}.`;
  const pr = `${t.owner}/${t.repo}#${t.pullNumber}`;
  const base = `repos/${t.owner}/${t.repo}`;
  try {
    let head = t.expectedHeadSha;
    if (!head) {
      if (t.via !== "merge-after-review") return `${pr} — this merge does not pin the head it lands. Name the reviewed head, written out in full: ${MERGE_FORM} (\`gh pr merge <number> --match-head-commit <40-hex head>\` on the Mac), so only the commit the reviewer read can merge.`;
      head = String(api(`${base}/pulls/${t.pullNumber}`)?.head?.sha || "");
      if (!SHA.test(head)) throw new Error(`gh api ${base}/pulls/${t.pullNumber}: no head sha in the result`);
    }
    const pull = api(`${base}/pulls/${t.pullNumber}`);
    const closes = closesOpenWork(pull, pages(`${base}/pulls/${t.pullNumber}/commits`), t);
    if (closes) return `${pr} — ${closes}.`;
    const route = routeForRepo(routes, t.owner, t.repo);
    if (route && route.preview !== "none" && !prPreview(pull?.body))
      return `${pr} — its PR body declares no preview, and ${route.project} has something to view (${route.project}'s brief, **Preview.**${route.preview === "missing" ? `: no route yet, ${route.row || "no row"}` : ""}). A change he could see merges only after he has seen it (vault ruling 2026-12-18-asks-carry-their-preview): add \`Preview: <link>\` (a native or Figma build: \`Preview: <the build he ran>\`; nothing anyone sees or does changes: \`Preview: none, <why>\`) with \`gh api -X PATCH ${base}/pulls/${t.pullNumber} -F body=@<file>\`, then merge.`;
    const isVault = /^mrjarrad$/i.test(t.owner) && /^jhd-vault$/i.test(t.repo);
    const files = pages(`${base}/pulls/${t.pullNumber}/files`);
    const unclean = repoClean(files.filter((f) => f.status !== "removed"), base, head, isVault, pathFindings);
    if (unclean) return `${pr} — ${unclean}`;
    const recordsOnly = isVault && notesOnly(files.map((f) => String(f.filename)));
    if (!recordsOnly) {
      let me = [];
      try { const login = api("user").login; if (typeof login === "string" && login) me = [login]; } catch {}
      const post = (k) => (c) => ({ body: c.body, author: { login: c.user?.login }, at: c[k] });
      const items = [...pages(`${base}/issues/${t.pullNumber}/comments`).map(post("created_at")), ...pages(`${base}/pulls/${t.pullNumber}/reviews`).map(post("submitted_at"))];
      const review = reviewVerdict(items, head, [t.owner, ...me]);
      if (review?.verdict !== "yes") {
        const who = me.length ? `Verdicts count from ${[...new Set([t.owner, ...me].map((x) => x.toLowerCase()))].join(" or ")}.` : `\`gh api user\` named no authenticated user, so only a verdict posted by ${t.owner} counts.`;
        return `${pr} — no reviewer verdict with merge: yes on head ${head.slice(0, 7)}${verdictSays(review)}. Every merge needs one first (HARD-RULES 6)${isVault ? "; this vault PR changes text agents follow, so it is not records-only" : ""}. Dispatch the independent review (merge-review), post its verdict on the PR as a comment or review (${VERDICT_SHAPE}), then merge. ${who}`;
      }
    }
    if (isVault) {
      const vault = driftProblem(driftStamps(input.transcript_path, shellCommands), head) || checkRunsProblem(pages(`${base}/commits/${head}/check-runs`, (j) => j?.check_runs), head);
      if (vault) return `${pr} — ${vault}.`;
    }
    return null;
  } catch (e) {
    return `${pr} could not be read from GitHub (${e.message}). The merge is refused until the gate can read its reviews with gh; re-run it, or report the gh error.`;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    const tool = String(input.tool_name || "");
    const walker = await import("../scripts/lib/git-command-target.mjs");
    let targets = [];
    if (tool === "Bash") targets = walker.mergeTargets(String(input.tool_input?.command || ""), input.cwd || process.cwd());
    else if (/merge_pull_request$/.test(tool)) {
      const t = input.tool_input || {};
      const named = NAME.test(String(t.owner || "")) && NAME.test(String(t.repo || "")) && Number.isInteger(Number(t.pullNumber)) && Number(t.pullNumber) > 0;
      const sha = String(t.expectedHeadSha || "");
      targets = [named ? { owner: String(t.owner), repo: String(t.repo), pullNumber: Number(t.pullNumber), ...(SHA.test(sha) ? { expectedHeadSha: sha } : {}), via: tool } : { refuse: `this ${tool} call names no owner, repo or pull number the gate can read, so no reviewed PR can be tied to it` }];
    }
    if (targets.length) {
      const review = await import("../scripts/merge-after-review.mjs");
      const { pathFindings } = await import("../scripts/repo-clean-check.mjs");
      const previews = await import("../scripts/lib/preview-routes.mjs");
      const vaultRoot = previews.routesVault();
      const routes = vaultRoot ? previews.readRoutes(vaultRoot) : [];
      for (const t of targets) {
        const why = problem(t, input, { ...review, MERGE_FORM: walker.MERGE_FORM, shellCommands: walker.shellCommands, pathFindings, routes, routeForRepo: previews.routeForRepo, prPreview: previews.prPreview });
        if (why) deny(why);
      }
    }
  } catch (err) {
    deny(`failed closed — ${err.message}. The call is refused until the gate runs cleanly; re-run it, or report the gate error.`);
  }
}
