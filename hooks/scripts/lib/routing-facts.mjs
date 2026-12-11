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
  for (const l of lines(path)) {
    const e = parse(l);
    if (!e) continue;
    const content = Array.isArray(e.message?.content) ? e.message.content : [];
    const strings = [...(typeof e.message?.content === "string" ? [e.message.content] : []), ...(typeof e.content === "string" ? [e.content] : []),
      ...content.filter((p) => p?.type === "text").map((p) => p.text)];
    for (const s of e.type === "user" || e.type === "queue-operation" ? strings : []) {
      project ||= s.match(/^Project: "([^"]+)" \(id:/m)?.[1] || "";
      projectId ||= s.match(/^Project: "[^"]+" \(id: `?(chan_[A-Za-z0-9]+)/m)?.[1] || "";
      thread ||= s.match(/^Thread title: "([^"]+)"/m)?.[1] || "";
      threadId ||= s.match(/<thread ts="(cmsg_[A-Za-z0-9]+)"/)?.[1] || "";
      for (const m of s.matchAll(/<message\b([^>]*)>/g))
        if (/\bfrom="human"/.test(m[1]) && /\btrust="principal"/.test(m[1])) { const id = m[1].match(/\bid="([^"]+)"/)?.[1]; if (id) asks.add(id); }
    }
    for (const p of content) {
      if (p?.type === "tool_use" && /rename_thread$/.test(p.name || "") && p.input?.title) thread = p.input.title;
    }
  }
  /* PR links in tool results, the thread's and its subagents', ordered by when each was last seen. File and web reads only
     name other work. */
  const seen = new Map(), verdicts = [];
  for (const f of [path, ...subs]) {
    const reads = new Set();
    for (const l of lines(f)) {
      const e = parse(l);
      for (const p of Array.isArray(e?.message?.content) ? e.message.content : []) {
        if (p?.type === "tool_use" && READS.test(p.name || "")) reads.add(p.id);
        if (p?.type === "tool_result" && !p.is_error && !reads.has(p.tool_use_id))
          for (const t of texts(p.content)) {
            const v = postedVerdict(t);
            if (v) verdicts.push({ ...v, at: String(e.timestamp || "") });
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
  return { project: projectName(project), projectId, thread, threadId, model: main.at(-1) || "", models, costUsd, asks: asks.size,
    prLinks: [...prs.values()], cleared: clearedBy(verdicts) };
}

/* A review verdict this thread posted: a tool result that is exactly GitHub's answer to creating one comment or review (a single
   object, not a list someone else's comments could be in) on a pull request, whose body the merge gate reads as a verdict. */
export function postedVerdict(text) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  const m = !Array.isArray(o) && String(o?.html_url || "").match(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)#(?:issuecomment|pullrequestreview)-\d+$/);
  const v = m && readVerdict(o.body);
  return v && v.verdict !== "unreadable" ? { pr: `${m[1]}#${m[2]}`, verdict: v.verdict } : null;
}

/* The pull requests this thread cleared: its own last verdict on each says merge: yes. A review's quality is whether a PR it
   cleared later needed a follow-up fix (OUTCOME-LOG § The weekly review marks that row escaped), never whether it opened a PR. */
export function clearedBy(verdicts) {
  const last = new Map();
  for (const v of [...verdicts].sort((a, b) => a.at.localeCompare(b.at))) last.set(v.pr, v.verdict);
  return [...last].filter(([, v]) => v === "yes").map(([pr]) => pr).sort();
}

/* A UI file: a look, layout or motion change (operator 6 Dec: motion and design work runs on Opus). A build or fix whose pull
   requests change one is a design-build, whatever word the thread picked. */
export const UI_FILE = /\.(css|scss|sass|less|tsx|jsx|vue|svelte|astro|html)$|(^|\/)(motion|animations?)\//i;

/* The pull requests a body names, as owner/repo#n: full links, owner/repo#n, and a bare #n in the PR's own repo. */
export function prRefs(body, repo) {
  const out = new Set();
  for (const m of String(body || "").matchAll(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)|\b([\w.-]+\/[\w.-]+)#(\d+)\b|(?<![\w/#.-])#(\d+)\b/g))
    out.add(m[1] ? `${m[1]}#${m[2]}` : m[3] ? `${m[3]}#${m[4]}` : `${repo}#${m[5]}`);
  return [...out];
}

/* What GitHub says about the pull requests this thread opened. A PR is the thread's when its body carries the thread's own
   link (every PR a project thread opens starts with it), read from GitHub rather than guessed from the command that made
   it. For each: its merge: no rounds (read by merge-after-review's readVerdict, as the merge gate reads them), the pull
   requests its body names (`refs`, so a later fix that names a PR a reviewer cleared marks that review escaped), and whether
   it changes a UI file (`ui`). The latest LIMIT links are read, within DEADLINE ms. `gh(args)` returns stdout. GitHub's answer
   that a PR is missing or out of this session's reach (403, 404, 410, not a rate limit) means it is not the thread's; any
   other failure (no gh, a timeout, a rate limit, or any failure once the PR is known to be the thread's), a link past the
   limit or the deadline, or any link when the thread's id is unknown counts in `unread`, so the outcome is not stated as a
   fact it could not check. */
export const LIMIT = 30, DEADLINE = 60e3;
export function prFacts(prLinks, gh, threadId, now = Date.now) {
  const recent = prLinks.slice(-LIMIT), end = now() + DEADLINE;
  let nos = 0, unread = prLinks.length - recent.length, ui = false;
  const own = [], refs = new Set();
  for (const { repo, number } of recent) {
    if (!threadId || now() > end) { unread += 1; continue; }
    let claimed = false;
    try {
      const body = JSON.parse(gh(["api", `repos/${repo}/pulls/${number}`]))?.body || "";
      if (!new RegExp(`[?&]thread=${threadId}\\b`).test(body)) continue;
      claimed = true;
      own.push(`${repo}#${number}`);
      for (const r of prRefs(body, repo)) refs.add(r);
      const posts = [`repos/${repo}/issues/${number}/comments?per_page=100`, `repos/${repo}/pulls/${number}/reviews?per_page=100`]
        .flatMap((p) => JSON.parse(gh(["api", p])) || []);
      nos += posts.filter((c) => readVerdict(c.body)?.verdict === "no").length;
      ui ||= (JSON.parse(gh(["api", `repos/${repo}/pulls/${number}/files?per_page=100`])) || []).some((f) => UI_FILE.test(f?.filename || ""));
    } catch (e) {
      const answer = (() => { try { return JSON.parse(String(e?.stdout || "")); } catch { return null; } })();
      const message = String(answer?.message || "");
      const notOurs = !claimed && !/rate limit/i.test(message) &&
        (["403", "404", "410"].includes(String(answer?.status)) || /not enabled for this session/.test(message));
      if (!notOurs) unread += 1;
    }
  }
  for (const pr of own) refs.delete(pr);
  return { nos, unread, prs: own.length, own, refs: [...refs].sort(), ui };
}

/* The job word from the work: a build or fix whose pull requests change a UI file is a design-build. Every other word is the
   thread's. */
export const jobOf = (job, { ui = false } = {}) => (ui && ["build", "fix"].includes(job) ? "design-build" : job);

/* Outcome from the facts: escalated when the thread ended on a bigger model than it started on, redo when a reviewer said
   merge: no on any of its pull requests, unknown when no merge: no was found but a pull request could not be read, else
   first-time. */
export function outcomeOf({ models = [] }, { nos = 0, unread = 0 } = {}) {
  const r = (f) => LADDER.indexOf(f);
  const up = models.length > 1 && r(models.at(-1)) > r(models[0]);
  return { outcome: up ? "escalated" : nos > 0 ? "redo" : unread > 0 ? "unknown" : "first-time", movedTo: up ? models.at(-1) : "" };
}
