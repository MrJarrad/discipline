/* usage-facts — how a thread used Discipline and whether the plugin, its skills and its hooks fired when they should, worked
   out from the thread's own records at resolve time, never from its account of itself (operator 2026-12-07: "does the plugin,
   it's skills and hooks work dependably, just because something's never used doesn't necessarily mean it should be removed, it
   may mean it's not being fired or triggered dependably"; his pick on the plan card: "Yes, full plan").
   Sources:
     transcript  the thread's JSONL and its subagents': the plugin's skill listing and output style (did it load, what it costs),
                 every Skill call, every tool call (what the work was), every hook block Claude Code recorded, the operator's
                 messages, and the first turn's context size.
     hook log    ~/.claude/hook-runs.jsonl, one line per hook run (run-hook.mjs). Set against the tool calls each hook's matcher
                 in hooks.json should have seen: a call with no run line is a miss.
   What this cannot judge (a skill that should have loaded for the work, a correction that a rule should have caught) is
   judged weekly from these rows: skills/agent-ops/references/DEPENDABILITY.md. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const lines = (path) => { try { return readFileSync(path, "utf8").split("\n"); } catch { return []; } };
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
const parts = (e) => (Array.isArray(e?.message?.content) ? e.message.content : []);
const text = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (typeof x === "string" ? x : x?.text || "")).join("\n") : "");
const tokens = (chars) => Math.round(chars / 4);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#34": '"' };
const unescape = (s) => s.replace(/&(amp|lt|gt|quot|#39|#34);/g, (_, k) => ENTITIES[k]);
const top = (m, n) => Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n));
const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);

export const ASK_CHARS = 280, ASKS = 20, FILES = 25;
/* The resolve gates hold the resolve to have the rows written: bookkeeping, not a catch, and counting them would change the
   row between the hold and the write. */
const BOOKKEEPING = ["usage-log-gate", "routing-log-gate"];

/* Skills of other plugins and the harness (design:design-critique, engineering:debug, code-review, simplify) beside the Discipline
   skill that owns the same job (skill-twins.json, DISC-477, from the 11 Dec 2026 skills and hooks audit): a job done by a twin
   is a load the Discipline skill lost, which "never loaded" alone cannot tell from "never needed". A skill with no twin is
   recorded with an empty one. */
const TWINS = (() => { try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "skill-twins.json"), "utf8")); } catch { return {}; } })();
export const twinOf = (skill) => TWINS[skill] || "";
const isOwn = (name) => String(name || "").startsWith("discipline:");

/* What this copy of the plugin offers, carried on every row so the Usage page judges "never needed" and "should have run" against
   the list of the version each thread ran, never against a list someone rewrote once (DISC-478): the skills in skills/ with their categories, the hooks
   in hooks.json. The page reads the newest version's list from the rows themselves. */
export function catalogOf(hooksJson, pluginRoot) {
  let skills = [];
  try { skills = readdirSync(join(pluginRoot, "skills"), { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(pluginRoot, "skills", d.name, "SKILL.md"))).map((d) => d.name).sort(); } catch { /* none */ }
  return { skills, categories: categoriesOf(pluginRoot), hooks: registeredHooks(hooksJson).map((h) => ({ name: h.name, event: h.event })) };
}

/* The type of work each skill serves, from routing's skill-categories.json: [{ name, skills, gaps }] in the file's order, so the
   Usage page groups skills by the version each row ran. */
export function categoriesOf(pluginRoot) {
  try {
    const file = JSON.parse(readFileSync(join(pluginRoot, "skills", "routing", "references", "skill-categories.json"), "utf8"));
    return (file.categories || []).map((c) => ({ name: c.name, skills: c.skills || [], gaps: c.gaps || [] }));
  } catch { return []; }
}

/* Hooks as hooks.json registers them: { name, event, matcher }. */
export function registeredHooks(hooksJson) {
  const out = [];
  for (const [event, groups] of Object.entries(hooksJson?.hooks || {}))
    for (const g of groups)
      for (const h of g.hooks || []) {
        const name = String(h.command || "").match(/([a-z-]+)\.mjs"? ?([a-z]*)$/);
        if (name) out.push({ name: name[1] + (name[2] ? ` ${name[2]}` : ""), event, matcher: g.matcher || "" });
      }
  return out;
}
const fires = (matcher, tool) => !matcher || new RegExp(`^(?:${matcher})$`).test(tool);

/* The work, in a form the weekly judge can read against each skill's description: tool counts, the files written, and the
   commands run (first two words). */
const SUBCOMMANDS = /^(git|gh|npm|npx|pnpm|yarn|bun|docker|claude|cargo|go|wrangler)$/;
function workOf(uses) {
  const tools = new Map(), cmds = new Map(), files = new Set();
  for (const u of uses) {
    bump(tools, u.name.replace(/^mcp__([^_]+(?:_[^_]+)*)__/, "$1:"));
    const p = u.input?.file_path || u.input?.notebook_path;
    if (p && /^(Write|Edit|NotebookEdit)$/.test(u.name) && files.size < FILES) files.add(String(p).replace(/^\/home\/user\/(wt\/[^/]+\/)?/, ""));
    if (u.name === "Bash") {
      /* The program, and its subcommand for tools that have them: never a value, since one set or echoed on the command
         line can be a secret. Assignments (quoted or not, after export or env) go first. */
      const w = String(u.input?.command || "").replace(/^(cd \S+ *(&&|;) *)+/, "")
        .replace(/(^|\s)(?:export\s+|env\s+)?[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\\.|[^\s"'\\])*/g, " ").trim().split(/\s+/)
        .filter((x) => !/^(env|export)$/.test(x));
      while (/^(&&|\|\||;)$/.test(w[0] || "")) w.shift();
      const prog = (w[0] || "").replace(/^.*\//, ""), sub = w[1] || "";
      const c = /^[\w.+-]+$/.test(prog) ? prog + (SUBCOMMANDS.test(prog) && /^[a-z][a-z-]{0,19}$/.test(sub) ? ` ${sub}` : "") : "";
      if (c) bump(cmds, c);
    }
  }
  return { tools: top(tools, 20), commands: top(cmds, 15), files: [...files] };
}

/* How a skill came to load (operator 8 Dec: "if a skill/rule or whatever required direct prompting from myself to run vs executed
   naturally/automatically from the organic ask/task"; "Yes, build it"). Read from what came before the Skill call in the same turn:
     asked  his own words name it, from his last message on (a wake, a hand-back or a relay that cites nothing keeps them):
            his message, his words a coordinator relays, or a slash command he typed;
     rule   in that turn, a hook's output, another skill's text, or the brief that started the thread or the helper names it;
     own    nothing named it: the thread chose it from the task.
   "Review this" that leads to merge-review is own: only naming the skill counts as asking. A one-word name ("quality") counts
   only as /name, discipline:name, `name`, or on a line that says "skill", so ordinary words are not read as asks. A name inside
   a path, URL or package ("docs/prototype", "@jhd/design-system") is not a name. */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function names(text, skill) {
  const t = unescape(String(text || "")), n = esc(skill);
  const word = `(?<![\\w./@:-])${n}(?![\\w/-])`;
  if (new RegExp(`(?<![\\w.@-])discipline:${n}(?![\\w/-])|(?<![\\w./@:-])/${n}(?![\\w/-])|\`${n}\``, "i").test(t)) return true;
  if (skill.includes("-")) return new RegExp(word, "i").test(t);
  return t.split("\n").some((l) => /skill/i.test(l) && new RegExp(word, "i").test(l));
}
/* His words in one prompt entry, and the rest of it (a relay note, a brief, the session context). */
export function splitPrompt(text) {
  const his = [];
  const rest = String(text || "")
    .replace(/<message\b([^>]*)>([\s\S]*?)<\/message>/g, (m, a, body) => (/\bfrom="human"/.test(a) && /\btrust="principal"/.test(a) ? (his.push(body), " ") : m))
    .replace(/<cited\b([^>]*)>([\s\S]*?)<\/cited>/g, (m, a, body) => (/\bauthor="user"/.test(a) ? (his.push(body), " ") : m))
    .replace(/<command-name>([\s\S]*?)<\/command-name>/g, (m, body) => (his.push(body), " "));
  return { his: his.join("\n"), rest };
}
const howOf = (skill, { his = "", rule = "" }) => (names(his, skill) ? "asked" : names(rule, skill) ? "rule" : "own");

export function usageFacts(path, { hooksJson = {}, hookLog = [], pluginRoot = "", now = Date.now() } = {}) {
  const sub = join(dirname(path), basename(path, ".jsonl"), "subagents");
  const subs = existsSync(sub) ? readdirSync(sub).filter((f) => f.endsWith(".jsonl")).map((f) => join(sub, f)) : [];
  const session = basename(path, ".jsonl");
  const uses = [], results = new Map(), asks = [], seenAsk = new Set();
  let listing = null, style = "", startContext = 0;
  const prompts = [];
  const transcriptBlocks = [];
  /* The turn so far, per file: his words, and what a rule or brief said (hook output, the brief). A helper's brief is its
     first prompt; his words reach it through the thread turn that dispatched it. */
  const turns = new Map(), how = new Map(), dispatched = new Map();
  for (const f of [path, ...subs])
    for (const l of lines(f)) {
      const e = parse(l);
      if (!e) continue;
      const a = e.type === "attachment" ? e.attachment || {} : null;
      if (a?.type === "skill_listing" && f === path && !listing) listing = a;
      if (a?.type === "output_style_instructions" && f === path) style = String(a.style?.name || "").startsWith("discipline:") ? String(a.style?.prompt || "") : style;
      if (a?.type === "hook_blocking_error" && f === path) transcriptBlocks.push({ hook: a.hookName || a.hookEvent || "", at: e.timestamp || "" });
      if (e.type === "assistant" && f === path && !startContext) {
        const u = e.message?.usage || {};
        startContext = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      }
      /* A turn starts on his message or a wake (a plain user entry), or on a meta entry that is a subagent's hand-back or a
         coordinator relay (which carries his relayed words); a compaction summary, a skill body or a reminder starts none. */
      const isPrompt = e.type === "user" && !e.isCompactSummary && !parts(e).some((p) => p?.type === "tool_result")
        && (!e.isMeta || /^(Another Claude session sent a message|<relay\b)/.test(text(e.message?.content).trimStart()));
      if (isPrompt && f === path) prompts.push(e.timestamp || "");
      if (isPrompt && (f === path || !turns.has(f))) {
        const body = text(e.message?.content), { his, rest } = splitPrompt(body);
        turns.set(f, f === path ? { his: his || turns.get(f)?.his || "", rule: rest } : { his: dispatched.get(body.trim()) || "", rule: body });
      }
      const turn = turns.get(f) || { his: "", rule: "" };
      if (a && /^hook/.test(String(a.type || ""))) turn.rule += "\n" + JSON.stringify(a);
      if (e.isMeta && e.sourceToolUseID && /^Base directory for this skill/.test(text(e.message?.content).trimStart())) turn.rule += "\n" + text(e.message?.content);
      for (const p of parts(e)) {
        if (p?.type === "tool_use") {
          uses.push({ id: p.id, name: p.name || "", input: p.input || {}, at: e.timestamp || "", main: f === path });
          if (p.name === "Skill") how.set(p.id, howOf(String(p.input?.skill || "").replace(/^discipline:/, ""), turn));
          if (/^(Agent|Task)$/.test(p.name || "") && p.input?.prompt) dispatched.set(String(p.input.prompt).trim(), turn.his);
        }
        if (p?.type === "tool_result") {
          results.set(p.tool_use_id, { error: Boolean(p.is_error), text: text(p.content).slice(0, 400) });
          if (p.is_error && /hook/i.test(text(p.content))) turn.rule += "\n" + text(p.content);
        }
      }
      turns.set(f, turn);
      const strings = e.type === "user" && f === path ? [text(e.message?.content)] : [];
      for (const s of strings)
        for (const [, tag, attrs, body] of s.matchAll(/<(message|cited)\b([^>]*)>([\s\S]*?)<\/\1>/g))
          if (tag === "message" ? /\bfrom="human"/.test(attrs) && /\btrust="principal"/.test(attrs) : /\bauthor="user"/.test(attrs)) {
            const id = attrs.match(/(?:^|\s)id="([^"]+)"/)?.[1] || `n${asks.length}`;
            if (seenAsk.has(id) || asks.length >= ASKS) continue;
            seenAsk.add(id);
            asks.push({ id, at: attrs.match(/\b(?:sent-)?at="([^"]+)"/)?.[1] || e.timestamp || "", text: unescape(body).replace(/\s+/g, " ").trim().slice(0, ASK_CHARS) });
          }
    }

  /* Plugin: loaded when its skills were offered; its version from the copy resolving the thread. */
  const listed = (listing?.names || []).filter((n) => String(n).startsWith("discipline:"));
  const listingChars = String(listing?.content || "").split("\n").filter((l) => l.startsWith("- discipline:")).join("\n").length;
  let version = "";
  if (pluginRoot) try { version = JSON.parse(readFileSync(join(pluginRoot, ".claude-plugin", "plugin.json"), "utf8")).version || ""; } catch { /* unknown */ }

  /* Skills: every Skill call, with whether it loaded. */
  const skills = uses.filter((u) => u.name === "Skill" && String(u.input?.skill || "").startsWith("discipline:"))
    .map((u) => ({ skill: String(u.input.skill).slice("discipline:".length), loaded: !(results.get(u.id)?.error), by: u.main ? "thread" : "subagent", how: how.get(u.id) || "own" }));
  const others = uses.filter((u) => u.name === "Skill" && u.input?.skill && !isOwn(u.input.skill))
    .map((u) => ({ skill: String(u.input.skill), loaded: !(results.get(u.id)?.error), by: u.main ? "thread" : "subagent", how: how.get(u.id) || "own", twin: twinOf(String(u.input.skill)) }));
  const skillChars = uses.filter((u) => u.name === "Skill" && String(u.input?.skill || "").startsWith("discipline:"))
    .reduce((s, u) => s + (results.get(u.id)?.text.length || 0), 0);

  /* Hooks: runs logged for this session, set against the calls each hook could have seen. A call counts only once the
     wrapper was live in this thread (its first line here), and only when it reached the hooks: a call refused at input
     validation runs none, the call still in flight (the resolve being judged) has no result yet, and a PostToolUse hook runs
     only after a call that succeeded. A prompt hook is due on each prompt from then; a Stop hook on each of those turns but
     the one still going (the resolve ends it); SessionStart when the wrapper was live by the thread's first call, since
     hooks load together at session start. A run is its start line (lines from before start lines existed count as runs); a start
     with no end is a killed run, unless its call has no result yet (the call in flight: the gate working out this row). */
  const runs = hookLog.filter((r) => r.session === session);
  const logged = runs.length > 0;
  const first = logged ? runs.reduce((m, r) => (r.t < m.t ? r : m), runs[0]) : null;
  const liveFrom = !first ? "" : uses.find((u) => u.id === first.toolUseId)?.at || first.t;
  /* A call Claude Code itself refuses (input validation, a blocked sleep or poll, an unknown tool) ends in a <tool_use_error>
     result before any PreToolUse hook runs: no hook could have seen it (DISC-472: all five Bash hooks "missed" the same refused
     call). Only the known pre-hook refusals count: a tool's own failure ("Error calling tool", a cancelled call) comes after the
     hooks, so a missing run line there is still a miss. A refusal that did reach hooks has run lines, so only one with no run
     line is set aside. */
  const ranIds = new Set(runs.map((r) => r.toolUseId).filter(Boolean));
  const refused = (u) => /^\s*<tool_use_error>(InputValidationError|Blocked:|No such tool available)/.test(results.get(u.id)?.text || "") && !ranIds.has(u.id);
  const reached = (u) => results.has(u.id) && !refused(u) && (!u.at || u.at >= liveFrom);
  /* The hooks each copy of the plugin loaded in this thread: Claude Code reads hooks.json at every start (a wake or resume
     restarts it, and then loads whatever copy is current), so a hook a later release or update added is not due before the
     start that loaded it, and one an update removed is not due after. A call belongs to the span of the latest SessionStart
     line before it, and is judged against the hooks that span's copy loaded (DISC-473):
       the list the wrapper logged on that start line;
       for the last span with no list, this copy's hooks.json, since the copy resolving the thread is the one its last start loaded;
       for an earlier span with no list (a copy older than 1.249.0, or calls before the first start line the log still holds),
       the list is unknown, so a hook is due there only if it ran in that span: hooks load for a whole span.
     Judging an unknown span by a later start's list counted every call before an update as a miss of the hooks the update
     added (DISC-497: vault-push-gate and ui-skill-gate "missed" thousands of calls on four threads that began on 1.248.0). */
  const startLines = runs.filter((r) => r.event === "SessionStart" && r.phase !== "end").sort((a, b) => (a.t < b.t ? -1 : 1));
  const last = startLines.length - 1;
  const spanOf = (at) => (at ? startLines.filter((r) => r.t <= at).length - 1 : last);
  const current = registeredHooks(hooksJson);
  const listOf = (i) => (Array.isArray(startLines[i]?.registered) && startLines[i].registered.length ? startLines[i].registered : i === last ? current : null);
  const key = (name, event) => `${name.split(" ")[0]}|${event}`;
  const ranInSpan = new Set(runs.filter((r) => r.phase !== "end" && /ToolUse$/.test(r.event)).map((r) => `${spanOf(r.t)}|${key(r.hook, r.event)}`));
  const dueIn = (i, h) => { const list = listOf(i); return list ? list.some((x) => x.name === h.name && x.event === h.event) : ranInSpan.has(`${i}|${key(h.name, h.event)}`); };
  const spans = [-1, ...startLines.keys()];
  const universe = [...new Map([
    ...spans.flatMap((i) => listOf(i) || []),
    ...current.filter((h) => spans.some((i) => !listOf(i) && ranInSpan.has(`${i}|${key(h.name, h.event)}`))),
  ].map((h) => [`${h.name}|${h.event}`, h])).values()];
  const hooks = {};
  for (const h of universe) {
    const base = h.name.split(" ")[0];
    const mine = runs.filter((r) => r.hook === base && r.event === h.event);
    const starts = mine.filter((r) => r.phase !== "end"), ends = mine.filter((r) => r.phase !== "start");
    const ended = new Set(ends.map((r) => r.toolUseId));
    const inFlight = starts.filter((r) => r.toolUseId && !ended.has(r.toolUseId) && !results.has(r.toolUseId)).length;
    const killed = mine.some((r) => r.phase) ? Math.max(0, starts.length - ends.length - inFlight) : 0;
    const row = { event: h.event, ran: starts.length, blocked: ends.filter((r) => r.outcome === "block").length,
      spoke: ends.filter((r) => r.outcome === "spoke").length, errored: ends.filter((r) => ["error", "timeout"].includes(r.outcome)).length + killed,
      expected: 0, missed: 0 };
    if (/ToolUse$/.test(h.event)) {
      const due = uses.filter((u) => fires(h.matcher, u.name) && reached(u) && dueIn(spanOf(u.at), h) && (h.event !== "PostToolUse" || !results.get(u.id).error));
      const ranFor = new Set(starts.map((r) => r.toolUseId));
      row.expected = due.length;
      row.missed = logged ? due.filter((u) => !ranFor.has(u.id)).length : 0;
    } else {
      const after = prompts.filter((t) => !t || !liveFrom || t >= liveFrom).length;
      const firstCall = uses.find((u) => u.main && u.at)?.at || "";
      row.expected = h.event === "UserPromptSubmit" ? after : h.event === "Stop" ? Math.max(0, after - 1)
        : h.event === "SessionStart" ? (liveFrom && firstCall && liveFrom <= firstCall ? 1 : 0) : 0;
      row.missed = logged && row.expected > 0 && row.ran === 0 ? 1 : 0;
    }
    hooks[h.name] = row;
  }

  /* Blocks, each marked by what the thread did next: the same call again at once, with nothing done in between (a false alarm,
     or a hold it pushed through), or something else first (it acted on the block: a real catch, even when the same call
     then went through). A block on a turn (Stop, a prompt) has no call to compare: "turn". */
  const blocks = runs.filter((r) => r.outcome === "block" && !BOOKKEEPING.includes(r.hook)).map((r) => {
    const i = uses.findIndex((u) => u.id === r.toolUseId);
    const u = uses[i];
    const next = u ? uses.slice(i + 1).find((x) => x.main === u.main) : null;
    const same = Boolean(next && next.name === u.name && JSON.stringify(next.input) === JSON.stringify(u.input));
    return { hook: r.hook, tool: r.tool || r.event, at: r.t, next: !u ? "turn" : same ? "retried-at-once" : next ? "changed" : "stopped" };
  });

  return {
    session, plugin: { loaded: listed.length > 0, version, skillsOffered: listed.length },
    skills, otherSkills: others, catalog: catalogOf(hooksJson, pluginRoot), hooksLogged: logged, hooks, blocks, blocksSeen: transcriptBlocks.length,
    asks, work: workOf(uses),
    interrupts: runs.filter((r) => r.hook === "interrupt-note" && r.phase === "start").map((r) => ({ at: r.t, source: r.source || "", reason: r.reason || "" })),
    context: { startTokens: startContext, pluginTokens: tokens(listingChars + style.length), listing: tokens(listingChars), style: tokens(style.length),
      skillsLoaded: tokens(skillChars) },
    at: new Date(now).toISOString(),
  };
}
