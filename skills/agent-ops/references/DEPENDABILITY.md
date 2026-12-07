# Dependability: does the plugin fire when it should

Operator, 7 Dec 2026: "i'm also thinking it would be good to understand what is being used, does the plugin, it's skills and hooks work dependably, just because something's never used doesn't necessarily mean it should be removed, it may mean it's not being fired or triggered dependably." He picked "Yes, full plan" on the plan card: hooks log every run, and the page tells a skill that was never needed apart from one that should have loaded and did not.

## The page

**Discipline Dependability**: https://claude.ai/artifact/M8JsYagtUrnFr2x15fKLes (one page for every project; a Data-type dashboard like Model Routing, its page is the store document `files/index.html`, kept in step with `meta/dependability-page.html`). It shows, over the last 30 days: whether the plugin loaded and which version; each skill as fires when needed, missed, never needed or not judged yet; each hook's runs against the calls it should have seen, its blocks split into acted on and retried at once, and its errors; the corrections Jarrad made, by the rule that should have caught them; and the plugin's share of each thread's starting context.

## Where the numbers come from (no self-reports)

- **Hook runs.** Every command in `hooks/hooks.json` runs through `hooks/bin/run-hook.mjs`, which runs the hook unchanged and appends one line to `~/.claude/hook-runs.jsonl` (hook, event, tool call id, session, outcome: pass, block, spoke or error). A hook that passed silently used to leave no trace, so "ran and passed" could not be told from "never ran".
- **The thread row.** `hooks/bin/usage-log-gate.mjs` holds `set_thread_resolved` (beside `routing-log-gate`, so one held resolve carries both rows) with the exact row to write to `data/usage/threads/<date>-<thread id>`, worked out by `hooks/scripts/lib/usage-facts.mjs` from the transcript and the run log: the skill listing (plugin loaded), every `Skill` call, every tool call set against each hook's matcher (a call with no run line is a miss), each block and what the thread did next, Jarrad's messages (first 280 characters, at most 20), the work (tools, files written, commands), and the context cost. The thread copies the row and resolves again. After two holds the resolve goes through.
- **Not covered.** Coordinators keep no transcript on disk and never resolve, so they have no row. A thread that never resolves has no row. Threads before the release show no hook figures rather than false misses (`hooksLogged: false`).

## The weekly judgement (Mondays, in the routing review's thread)

Whether a skill was needed, and which rule a correction points to, is a judgement, made once a week by the "Weekly model routing review" thread after its routing steps (`skills/model-routing/references/OUTCOME-LOG.md`):

1. Read `data/usage/threads` for the last seven days, and every skill's `description` from `skills/*/SKILL.md` at the plugin version the rows name.
2. For each row with no `judged`, read its `asks` and `work` against each description. A skill whose description plainly covers the work and is not in `skills` is a miss; a loaded skill whose description does not cover the work is an extra. Each of Jarrad's messages that corrects the thread or repeats an earlier ask is a correction, matched to the HARD-RULES line or skill that should have caught it, or `No rule covers it`. Write `judged: {missed: [{skill, why}], extra: [{skill, why}], corrections: [{ask, rule, words}], at}` with an `update` on the row. `why` names the evidence (his words, a file or a command).
3. If the plugin's skills or hooks changed since `data/usage/catalog/current`, rewrite it: `{at, version, skills: [{name}], hooks: [{name, event, matcher}]}` (hooks as `registeredHooks` reads `hooks.json`).
4. Write one row to `data/usage/reviews` (doc id the Monday's date): `{week, threads, finding, status, pr}`.
5. Act on what it found, at the source (best-from-the-outset): a skill missed in 3 or more threads gets a pull request that rewrites its description (`skill-authoring`, proved by the `agent-ops` eval gate); a hook with a missed run or an error gets a fix; a rule matched by corrections in 2 or more threads gets its source rule rewritten. Each PR is independently reviewed and stops there: a plugin release needs Jarrad's typed go, asked once through the coordinator.
6. Rows older than eight weeks: summarised in the routing snapshot, then deleted, so the page stays under its read limit.
