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

/* The facts in one transcript. `prs` are { repo, number } for pull requests this thread created. */
export function transcriptFacts(path) {
  const sub = join(dirname(path), basename(path, ".jsonl"), "subagents");
  const subs = existsSync(sub) ? readdirSync(sub).filter((f) => f.endsWith(".jsonl")).map((f) => join(sub, f)) : [];
  const msgs = usage([path, ...subs]);
  const main = msgs.filter((m) => !m.sidechain).map((m) => family(m.model));
  const models = main.filter((f, i) => f !== main[i - 1]);
  let project = "", thread = "", threadId = "";
  const asks = new Set(), prs = new Map(), creates = new Map();
  for (const l of lines(path)) {
    const e = parse(l);
    if (!e) continue;
    const content = Array.isArray(e.message?.content) ? e.message.content : [];
    const strings = [...(typeof e.message?.content === "string" ? [e.message.content] : []), ...(typeof e.content === "string" ? [e.content] : []),
      ...content.filter((p) => p?.type === "text").map((p) => p.text)];
    for (const s of e.type === "user" || e.type === "queue-operation" ? strings : []) {
      project ||= s.match(/^Project: "([^"]+)" \(id:/m)?.[1] || "";
      thread ||= s.match(/^Thread title: "([^"]+)"/m)?.[1] || "";
      threadId ||= s.match(/<thread ts="(cmsg_[A-Za-z0-9]+)"/)?.[1] || "";
      for (const m of s.matchAll(/<message\b([^>]*)>/g))
        if (/\bfrom="human"/.test(m[1]) && /\btrust="principal"/.test(m[1])) { const id = m[1].match(/\bid="([^"]+)"/)?.[1]; if (id) asks.add(id); }
    }
    for (const p of content) {
      if (p?.type === "tool_use" && /rename_thread$/.test(p.name || "") && p.input?.title) thread = p.input.title;
      if (p?.type === "tool_use" && p.name === "Bash" && opensPr(p.input?.command || "")) creates.set(p.id, true);
      if (p?.type === "tool_result" && creates.has(p.tool_use_id) && !p.is_error)
        for (const t of texts(p.content)) {
          const m = t.match(/"html_url"\s*:\s*"https:\/\/github\.com\/([^/"]+\/[^/"]+)\/pull\/(\d+)"/) || t.match(/https:\/\/github\.com\/([^/\s"]+\/[^/\s"]+)\/pull\/(\d+)/);
          if (m) prs.set(`${m[1]}#${m[2]}`, { repo: m[1], number: Number(m[2]) });
        }
    }
  }
  const costUsd = Math.round(msgs.reduce((s, m) => s + costOf(m.model, m.usage), 0) * 100) / 100;
  return { project: projectName(project), thread, threadId, model: main.at(-1) || "", models, costUsd, asks: asks.size, prs: [...prs.values()] };
}

/* A Bash command that opens a pull request: `gh pr create`, or a `gh api …/pulls` POST (an explicit POST, or a head field,
   which gh sends as POST unless the method is set to GET). A GET listing filtered by head opens nothing. Quoted values are
   blanked and line continuations joined first, so a multi-line or quoted body neither hides nor fakes a flag. */
export function opensPr(cmd) {
  const bare = cmd.replace(/\\\r?\n/g, " ").replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');
  return bare.split(/&&|\|\||;|\n/).some((c) =>
    /\bgh\s+pr\s+create\b/.test(c) ||
    (/\bgh api\b[^\n]*\brepos\/[^/\s]+\/[^/\s]+\/pulls(?![/\w])/.test(c) &&
      /(-X\s*POST|--method[\s=]+POST|-[fF]\s+head=)/.test(c) && !/(-X\s*GET|--method[\s=]+GET)\b/.test(c)));
}

/* merge: no rounds on the thread's pull requests. `gh(args)` returns stdout. A PR whose posts cannot be read is counted in
   `unread`, so the outcome is not stated as a fact it could not check. */
export function reviewNos(prs, gh) {
  let nos = 0, unread = 0;
  for (const { repo, number } of prs) {
    try {
      const posts = [`repos/${repo}/issues/${number}/comments?per_page=100`, `repos/${repo}/pulls/${number}/reviews?per_page=100`]
        .flatMap((p) => JSON.parse(gh(["api", p])) || []);
      nos += posts.filter((c) => readVerdict(c.body)?.verdict === "no").length;
    } catch { unread += 1; }
  }
  return { nos, unread };
}

/* Outcome from the facts: escalated when the thread ended on a bigger model than it started on, redo when a reviewer said
   merge: no on any of its pull requests, unknown when no merge: no was found but a pull request could not be read, else
   first-time. */
export function outcomeOf({ models = [] }, { nos = 0, unread = 0 } = {}) {
  const r = (f) => LADDER.indexOf(f);
  const up = models.length > 1 && r(models.at(-1)) > r(models[0]);
  return { outcome: up ? "escalated" : nos > 0 ? "redo" : unread > 0 ? "unknown" : "first-time", movedTo: up ? models.at(-1) : "" };
}
