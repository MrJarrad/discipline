/* routing-facts — what a thread's Model Routing row says, worked out from facts, never from the thread's own account
   (operator 2026-12-06, on the routing data: 390 of 398 rows said first-time, a reviewer's merge: no never counted, and no
   row since 1 Dec carried a cost; his "yes" to recording cost automatically and deriving each outcome from facts).
   Sources, all read at resolve time:
     transcript   the thread's own JSONL (and its subagents' under <session>/subagents/): every assistant message's model
                  and token usage, the project and thread from the session context, the thread's latest rename, the
                  operator's messages, and the pull requests the thread opened.
     GitHub       the review posts on those pull requests, read by merge-after-review's readVerdict, so a merge: no is
                  counted exactly as the merge gate reads it.
   Cost is the API list price of the tokens (PRICES below): a like-for-like figure across models, not the bill. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { readVerdict } from "../merge-after-review.mjs";

/* $ per million tokens: input, output, 5-minute cache write, 1-hour cache write, cache read (claude-api skill, cached
   2026-11-03; cache writes 1.25x and 2x input). Matched on the family word in the model id. */
export const PRICES = {
  haiku: { in: 0.1, out: 0.5, w5: 0.125, w1: 0.2, read: 0.01 },
  sonnet: { in: 2, out: 10, w5: 2.5, w1: 4, read: 0.1 },
  opus: { in: 4, out: 20, w5: 5, w1: 8, read: 0.2 },
  fable: { in: 8, out: 40, w5: 10, w1: 16, read: 0.2 },
};
export const LADDER = ["haiku", "sonnet", "opus", "fable"];
export const PROJECTS = ["Discipline", "Portfolio", "Capture", "Canvas", "Squish", "Ideas"];
export const family = (id) => { const s = String(id || "").toLowerCase(); return LADDER.find((f) => s.includes(f)) || (s.includes("mythos") ? "fable" : ""); };
export const projectName = (p) => PROJECTS.find((n) => n.toLowerCase() === String(p || "").trim().toLowerCase()) || String(p || "").trim();

const lines = (path) => { try { return readFileSync(path, "utf8").split("\n"); } catch { return []; } };
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
const texts = (c) => (typeof c === "string" ? [c] : Array.isArray(c) ? c.flatMap((x) => (typeof x === "string" ? [x] : x?.text ? [x.text] : x?.content ? texts(x.content) : [])) : []);

/* Cost of one usage record at its model's prices. */
export function costOf(model, u = {}) {
  const p = PRICES[family(model)];
  if (!p) return 0;
  const w1 = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const w5 = u.cache_creation?.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens || 0) - w1);
  return ((u.input_tokens || 0) * p.in + (u.output_tokens || 0) * p.out + w5 * p.w5 + w1 * p.w1 + (u.cache_read_input_tokens || 0) * p.read) / 1e6;
}

/* Every assistant message once (a message is written once per content block, with the same id and usage). */
function usage(paths) {
  const seen = new Map();
  for (const path of paths)
    for (const l of lines(path)) {
      const e = parse(l);
      const m = e?.type === "assistant" ? e.message : null;
      if (!m?.usage || !family(m.model)) continue;
      seen.set(m.id || `${path}:${seen.size}`, { model: m.model, usage: m.usage, sidechain: path !== paths[0] || e.isSidechain });
    }
  return [...seen.values()];
}

const READS = /^(Read|Grep|Glob|WebFetch|WebSearch)$/;

/* The facts in one transcript. `prLinks` are { repo, number } for every pull request a tool result named; reviewNos keeps
   the ones this thread opened. */
export function transcriptFacts(path) {
  const sub = join(dirname(path), basename(path, ".jsonl"), "subagents");
  const subs = existsSync(sub) ? readdirSync(sub).filter((f) => f.endsWith(".jsonl")).map((f) => join(sub, f)) : [];
  const msgs = usage([path, ...subs]);
  const main = msgs.filter((m) => !m.sidechain).map((m) => family(m.model));
  const models = main.filter((f, i) => f !== main[i - 1]);
  let project = "", projectId = "", thread = "", threadId = "";
  const asks = new Set(), prs = new Map();
  /* DISC-528 (operator 14 Dec 2026, "it's chaos at the moment"): the times Jarrad was the gate here, other than a look. A decision
     card he answered; his first message after a question this thread posted (a go, or an answer it waited on), unless that post
     was a preview-ready look; and each platform approval prompt it raised and that went through: an environment change, a device
     connection, a connector offer, a Remote Control session that answered "asked". Not counted, because no transcript holds
     them: a go he gives in the project chat, and an instructions or settings edit he makes by hand. */
  const gated = new Set(), prompting = new Map();
  let waiting = null, prompts = 0, n = 0;
  for (const l of lines(path)) {
    n++;
    const e = parse(l);
    if (!e) continue;
    const content = Array.isArray(e.message?.content) ? e.message.content : [];
    if (e.type === "assistant")
      for (const p of content) {
        if (p?.type !== "tool_use") continue;
        const prompt = p.name?.match(/(?:update|create)_environment$|connect_device$|suggest_connectors$|(start_remote_control)$/);
        if (prompt) prompting.set(p.id, prompt[1] ? /\basked\b/ : null);
        const t = String(p.input?.text || "");
        if (/post_message$/.test(p.name || "") && /\?/.test(t.replace(/`[^`]*`|\]\([^)]*\)|\S+:\/\/\S+/g, ""))) waiting = /Preview ready/i.test(t) ? "look" : "ask";
      }
    for (const p of e.type === "user" ? content : []) {
      if (p?.type !== "tool_result" || !prompting.has(p.tool_use_id) || p.is_error) continue;
      const need = prompting.get(p.tool_use_id);
      prompting.delete(p.tool_use_id); // a retried call is a new id; this one counts once
      if (!need || texts(p.content).some((t) => need.test(t))) prompts++;
    }
    const strings = [...(typeof e.message?.content === "string" ? [e.message.content] : []), ...(typeof e.content === "string" ? [e.content] : []),
      ...content.filter((p) => p?.type === "text").map((p) => p.text)];
    for (const s of e.type === "user" || e.type === "queue-operation" ? strings : []) {
      project ||= s.match(/^Project: "([^"]+)" \(id:/m)?.[1] || "";
      projectId ||= s.match(/^Project: "[^"]+" \(id: `?(chan_[A-Za-z0-9]+)/m)?.[1] || "";
      thread ||= s.match(/^Thread title: "([^"]+)"/m)?.[1] || "";
      threadId ||= s.match(/<thread ts="(cmsg_[A-Za-z0-9]+)"/)?.[1] || "";
      const card = /<wake\b[^>]*\breason="decision-chosen"/.test(s);
      for (const m of s.matchAll(/<message\b([^>]*)>/g))
        if (/\bfrom="human"/.test(m[1]) && /\btrust="principal"/.test(m[1])) {
          const id = m[1].match(/(?<![\w-])id="([^"]+)"/)?.[1]; // never author-id, which comes first in a real wake
          const key = id || `at:${m[1].match(/\bsent-at="([^"]+)"/)?.[1] || `line ${n}`}`; // a card answer carries no id, only its time
          if (!asks.has(key) && !gated.has(key)) {
            if (card || waiting === "ask") gated.add(key);
            waiting = null;
          }
          if (id) asks.add(id);
        }
    }
    for (const p of content) {
      if (p?.type === "tool_use" && /rename_thread$/.test(p.name || "") && p.input?.title) thread = p.input.title;
    }
  }
  /* PR links in tool results, the thread's and its subagents', ordered by when each was last seen. File and web reads only
     name other work. */
  const seen = new Map(), posts = new Map();
  let startedAt = "";
  for (const f of [path, ...subs]) {
    const reads = new Set();
    for (const l of lines(f)) {
      const e = parse(l);
      if (f === path && e?.timestamp && (!startedAt || e.timestamp < startedAt)) startedAt = String(e.timestamp);
      for (const p of Array.isArray(e?.message?.content) ? e.message.content : []) {
        if (p?.type === "tool_use" && READS.test(p.name || "")) reads.add(p.id);
        if (p?.type === "tool_result" && !p.is_error && !reads.has(p.tool_use_id))
          for (const t of texts(p.content)) {
            for (const c of postLinks(t)) posts.set(`${c.repo}#${c.number}:${c.id}`, c);
            for (const m of t.matchAll(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g)) {
              const k = `${m[1]}#${m[2]}`, at = String(e.timestamp || "");
              if (!seen.has(k) || seen.get(k).at <= at) seen.set(k, { at, repo: m[1], number: Number(m[2]) });
            }
          }
      }
    }
  }
  for (const { repo, number } of [...seen.values()].sort((a, b) => a.at.localeCompare(b.at))) prs.set(`${repo}#${number}`, { repo, number });
  const costUsd = Math.round(msgs.reduce((s, m) => s + costOf(m.model, m.usage), 0) * 100) / 100;
  return { project: projectName(project), projectId, thread, threadId, model: main.at(-1) || "", models, costUsd, asks: asks.size, gates: gated.size + prompts,
    prLinks: [...prs.values()], posts: [...posts.values()], startedAt };
}

/* Comments and reviews a tool result names on a pull request (a post answers with its link; `gh pr comment` prints only the
   link). A list (a JSON array) is never counted: it holds other people's comments. Whether the thread wrote one is checked on
   GitHub by its time (clearedOf). */
export function postLinks(text) {
  if (/^\s*\[/.test(text)) return [];
  return [...String(text).matchAll(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)#(issuecomment|pullrequestreview)-(\d+)/g)]
    .map((m) => ({ repo: m[1], number: Number(m[2]), kind: m[3], id: m[4] }));
}

/* A UI file: a look, layout or motion change (operator 6 Dec: "generally with motion and more design oriented stuff i feel
   much more comfortable with opus vs sonnet"). Three kinds: a component, style or page file (by extension) or a SwiftUI view;
   a file named for motion, animation, easing, theme, design tokens or the Tailwind config; and tokens, transitions or themes inside
   a design place (a styles, design, ui, motion, theme or tokens folder, a top-level transitions folder of the app, a tokens
   style sheet or JSON, page transitions). "Tokens" and "transitions" alone also name auth, parser and state code, so
   they count only there; a name or place match in database, migration, API or server code never counts. Tests, fixtures, API routes and docs never count. */
const UI_EXT = /\.(css|scss|sass|less|tsx|jsx|vue|svelte|astro|html)$/i;
const SWIFT_VIEW = /(View\.swift|\/Views?\/[^/]+\.swift)$/;
const UI_NAME = /(^|[/._-])(motion|animations?|easings?|tailwind\.config|design-tokens?|themes?)([/._-]|$)/i;
/* Database, migration, API and server code that a name or folder match would otherwise catch (a user's theme setting). It vetoes
   only name and place matches, never a component, style or page file. */
const DATA_PATH = /(^|\/)(db|database|migrations?|api|server|supabase|prisma)\//i;
const UI_PLACE = /(^|\/)(styles?|design(-system)?|ui|motion|themes?|tokens)\/(.*\/)?[^/]*(tokens?|transitions?|themes?)([/._-]|$)|(^|\/)(tokens|themes?)\/|(^|\/)(src|app|lib)\/transitions\/|(^|\/)[^/]*tokens?\.(json|css|scss)$|(^|[/._-])page-transitions?[/._-]/i;
const NOT_UI = /(^|\/)(__tests__|__mocks__|tests?|spec|e2e|fixtures?)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(app|pages)\/api\/|\.(md|mdx|txt)$/i;
export const isUiFile = (f) => !NOT_UI.test(f) && (UI_EXT.test(f) || SWIFT_VIEW.test(f) || (!DATA_PATH.test(f) && (UI_NAME.test(f) || UI_PLACE.test(f))));

/* Whether a changed line is only a comment (DISC-499): blank, or one whole-line comment, `//`, `/* *\/`, `{/* *\/}` or `<!-- -->`,
   with nothing after its closer. Each line is judged on its own. Nothing is tracked across lines and nothing is guessed: a line
   inside a multi-line block comment, a bare `*` line, or code on the same line as a comment is code, so a JSDoc-block sweep stays
   a design-build (the safe side; three reviews found a new way for every scan that followed a comment across lines). `//` is not
   a comment in plain CSS, HTML, Vue, Svelte or Astro files, where it is text or a broken rule. */
const LINE_COMMENT = /^(\/\*(?:(?!\*\/).)*\*\/|\{\s*\/\*(?:(?!\*\/).)*\*\/\s*\}|<!--(?:(?!-->).)*-->)$/;
const NO_SLASHES = /\.(css|html?|vue|svelte|astro)$/i;
export const commentLine = (text, filename = "") => {
  const t = text.trim();
  return t === "" || LINE_COMMENT.test(t) || (t.startsWith("//") && !NO_SLASHES.test(filename));
};
/* Whether a changed file changes what is built (DISC-499): a UI file counts unless its diff adds and removes only comment or blank
   lines. A comment sweep builds no look, so it is `build`, not `design-build`. A file with no patch (too large, binary,
   renamed with no edit) cannot be read, so it still counts. */
export const changesLook = (f) => {
  if (!isUiFile(f?.filename || "")) return false;
  if (typeof f?.patch !== "string" || !f.patch) return true;
  return f.patch.split("\n").some((l) => (l[0] === "+" || l[0] === "-") && !commentLine(l.slice(1), f.filename));
};

/* The pull requests a body names, as owner/repo#n: full links, owner/repo#n, and a bare #n in the PR's own repo. */
export function prRefs(body, repo) {
  const out = new Set();
  for (const m of String(body || "").matchAll(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)|\b([\w.-]+\/[\w.-]+)#(\d+)\b|(?<![\w/#.-])#(\d+)\b/g))
    out.add(m[1] ? `${m[1]}#${m[2]}` : m[3] ? `${m[3]}#${m[4]}` : `${repo}#${m[5]}`);
  return [...out];
}

/* What GitHub says about the pull requests this thread opened. A PR is the thread's when its body carries the thread's own
   link (every PR a project thread opens starts with it), read from GitHub rather than guessed from the command that made
   it. For each: its merge: no rounds (read by merge-after-review's readVerdict, as the merge gate reads them), the PRs that
   wrote the lines it changes (`follows`) and the PRs its body names (`refs`), so a later fix of a PR a reviewer cleared marks
   that review escaped, and whether it changes a UI file (`ui`). Then the PRs this thread cleared as a reviewer (`cleared`).
   The latest LIMIT links are read, and no read starts after DEADLINE ms. `gh(args)` returns stdout. GitHub's answer
   that a PR is missing or out of this session's reach (403, 404, 410, not a rate limit) means it is not the thread's; any
   other failure (no gh, a timeout, a rate limit, or any failure once the PR is known to be the thread's), a link past the
   limit or the deadline, or any link when the thread's id is unknown counts in `unread`, so the outcome is not stated as a
   fact it could not check. */
export const LIMIT = 30, DEADLINE = 60e3, FILES = 8, COMMITS = 4;
export function prFacts(prLinks, gh, threadId, now = Date.now, { posts = [], startedAt = "" } = {}) {
  const recent = prLinks.slice(-LIMIT), end = now() + DEADLINE;
  /* Every GitHub read checks the deadline first, so one slow PR cannot run the hook past its own timeout. */
  const api = (path) => { if (now() > end) throw Object.assign(new Error("deadline"), { deadline: true }); return JSON.parse(gh(["api", path])); };
  let nos = 0, redo = 0, caught = 0, unread = prLinks.length - recent.length, ui = false;
  const own = [], refs = new Set(), follows = new Set(), toTrace = [];
  for (const { repo, number } of recent) {
    if (!threadId || now() > end) { unread += 1; continue; }
    let claimed = false;
    try {
      const pr = api(`repos/${repo}/pulls/${number}`) || {};
      const body = pr.body || "";
      if (!new RegExp(`[?&]thread=${threadId}\\b`).test(body)) continue;
      claimed = true;
      own.push(`${repo}#${number}`);
      for (const r of prRefs(body, repo)) refs.add(r);
      const verdicts = [`repos/${repo}/issues/${number}/comments?per_page=100`, `repos/${repo}/pulls/${number}/reviews?per_page=100`].flatMap((p) => api(p) || []);
      const noVerdicts = verdicts.map((c) => readVerdict(c.body)).filter((v) => v?.verdict === "no");
      nos += noVerdicts.length;
      /* A verdict posted as both a comment and a review on one head is one no (DISC-500): redo and caught count heads. */
      const n = new Set(noVerdicts.map((v) => v.sha)).size;
      if (n >= 2) redo += 1; else if (n === 1) caught += 1;
      const files = api(`repos/${repo}/pulls/${number}/files?per_page=100`) || [];
      ui ||= files.some(changesLook);
      toTrace.push({ repo, base: pr.base?.sha, files });
    } catch (e) {
      const answer = (() => { try { return JSON.parse(String(e?.stdout || "")); } catch { return null; } })();
      const message = String(answer?.message || "");
      const notOurs = !e?.deadline && !claimed && !/rate limit/i.test(message) &&
        (["403", "404", "410"].includes(String(answer?.status)) || /not enabled for this session/.test(message));
      if (!notOurs) unread += 1;
    }
  }
  const { cleared, unread: missed } = clearedOf(posts, api, startedAt, own);
  unread += missed;
  /* Tracing goes last, on the time left, so it can never crowd out a verdict read. */
  for (const t of toTrace) for (const r of tracedTo(t.repo, t.base, t.files, api)) follows.add(r);
  for (const pr of own) { refs.delete(pr); follows.delete(pr); }
  return { nos, redo, caught, unread, prs: own.length, own: own.sort(), refs: [...refs].sort(), follows: [...follows].sort(), cleared, ui };
}

/* The pull requests that wrote the lines a PR changes, found from GitHub without GraphQL blame: for each changed file (first
   FILES), the lines it removes or rewrites are looked for among the lines added by that file's last COMMITS commits before the
   PR's base; each commit that wrote one gives its merged PR. Version, lock and changelog files are skipped: every release
   rewrites them, so they would name the last release on every PR. A fix that only adds lines traces to nothing; its body's
   `refs` are the second signal. A deadline stops the trace where it is, so the gate does not compare `follows`. */
const BOOKKEEPING = /(^|\/)(package(-lock)?\.json|plugin\.json|marketplace\.json|CHANGED\.txt|CHANGELOG\.md|[^/]*\.lock|pnpm-lock\.yaml)$/i;
export function tracedTo(repo, base, files, api) {
  const out = new Set();
  if (!base) return [];
  const changed = (patch, sign) => new Set(String(patch || "").split("\n").filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3)))
    .map((l) => l.slice(1).trim()).filter((l) => l.length >= 4));
  try {
    for (const f of files.filter((x) => !BOOKKEEPING.test(x?.filename || "")).slice(0, FILES)) {
      const left = changed(f?.patch, "-");
      const name = f?.previous_filename || f?.filename;
      if (!left.size || !name) continue;
      for (const c of api(`repos/${repo}/commits?path=${encodeURIComponent(name)}&sha=${base}&per_page=${COMMITS}`) || []) {
        if (!left.size) break;
        const touched = (api(`repos/${repo}/commits/${c.sha}`)?.files || []).find((x) => x.filename === name);
        const added = changed(touched?.patch, "+");
        const hit = [...left].filter((l) => added.has(l));
        if (!hit.length) continue;
        hit.forEach((l) => left.delete(l));
        const by = (api(`repos/${repo}/commits/${c.sha}/pulls`) || []).find((p) => p.merged_at);
        if (by) out.add(`${repo}#${by.number}`);
      }
    }
  } catch { /* a deadline or a failed read stops the trace; what was found stands */ }
  return [...out];
}

/* The pull requests this thread cleared: its own last verdict on each says merge: yes. A comment or review is the thread's when
   a tool result named it and GitHub dates it after the thread started (a round-2 reviewer re-reading round 1 does not count),
   and it is never on a PR the thread opened (its own reviewer helper is not an independent review). A review's quality is whether
   a PR it cleared later needed a follow-up fix (OUTCOME-LOG § The weekly review marks that row escaped). */
export function clearedOf(posts, api, startedAt, own = []) {
  const last = new Map();
  let unread = 0;
  for (const { repo, number, kind, id } of posts) {
    if (own.includes(`${repo}#${number}`)) continue;
    try {
      const c = api(kind === "issuecomment" ? `repos/${repo}/issues/comments/${id}` : `repos/${repo}/pulls/${number}/reviews/${id}`) || {};
      const at = String(c.created_at || c.submitted_at || "");
      const v = readVerdict(c.body)?.verdict;
      if (!at || (startedAt && at < startedAt.slice(0, 19)) || !["yes", "no"].includes(v)) continue;
      const k = `${repo}#${number}`;
      if (!last.has(k) || last.get(k).at <= at) last.set(k, { at, v });
    } catch { unread += 1; /* a deadline or a failed read: the review's outcome is not stated as checked */ }
  }
  return { cleared: [...last].filter(([, x]) => x.v === "yes").map(([k]) => k).sort(), unread };
}

/* The job word from the work: a build or fix whose pull requests change a UI file is a design-build. Every other word is the
   thread's. */
export const jobOf = (job, { ui = false } = {}) => (ui && ["build", "fix"].includes(job) ? "design-build" : job);

/* Outcome from the facts: escalated when the thread ended on a bigger model than it started on, redo when a reviewer said
   merge: no twice on one of its pull requests (`redo`, DISC-498: one round-1 no that round 2 fixed is the two-round review
   working, counted as `caught`, not a redo), unknown when no redo was found but a pull request could not be read, else
   first-time. A merged PR that later needed a follow-up fix is marked by the weekly review, not here. */
export function outcomeOf({ models = [] }, { redo = 0, unread = 0 } = {}) {
  const r = (f) => LADDER.indexOf(f);
  const up = models.length > 1 && r(models.at(-1)) > r(models[0]);
  return { outcome: up ? "escalated" : redo > 0 ? "redo" : unread > 0 ? "unknown" : "first-time", movedTo: up ? models.at(-1) : "" };
}
