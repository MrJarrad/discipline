# Outcome log and the weekly routing review

Operator, 1 Dec 2026: the view should be "a way for me to understanding if model routing is working and if we're actually using the right models for the right work"; "it would even more helpful if the project coordinator had a view of it and we could use that data to improve model routing"; on cadence, "i'd maybe make this a weekly update, we'd likely have 100s of threads over a week or close to". The native usage screens count tokens only, so the data comes from the threads themselves (backlog DISC-439).

## The page

**Model Routing**: https://claude.ai/artifact/CHZxPikx482p3JehJTR2uC (one page for every project). It shows the model mix per week and per project, a job-against-model table with first-time rates, the threads that ran off the routing table, and each weekly review. Coordinators read it at the start of a thread and before choosing a thread's model.

## Pick the thread's model when the thread starts

Portfolio, 1 Dec 2026: every thread ran on the project default, so the hard work never ran on a bigger model. The coordinator picks the thread's own model from the job table below when it starts the thread (`start_thread` `model`: `haiku`, `sonnet`, `opus` or `fable`). A coordinator sets a thread's model only on Jarrad's word, so the standing instruction is this line in every project's instructions (added by Jarrad in each project's settings):

> Coordinators start each thread on the model Discipline's routing table gives its job (skills/model-routing, Thread models): Haiku for mechanical work (vault mirror refreshes, routine checks); Sonnet by default; Opus for motion and design builds; the table's hard-work tier (Fable while Jarrad's Fable resets last, then Opus) for hard debugging and perf, independent merge reviews and design calls judged by eye; Fable on a step Opus got stuck on, and for published copy.

`hooks/bin/thread-model-gate.mjs` holds a `start_thread` that names no model (or a word that is not one) with the table; the same start again within the hour goes through, so a refused model never strands the work. When `start_thread` refuses `fable`, the thread starts on `opus`.

**Scheduled tasks.** A task that starts a fresh thread on each run cannot carry a model: `create_trigger` has no model field and `update_trigger` refuses such tasks (checked 6 Dec). Its runs take the project's default model, which is why mirror refreshes ran on Sonnet, and on Opus in Discipline. They log `ops` rows and show as off the table; only Jarrad can change a project's default.

## Log a row when the thread resolves

Before `set_thread_resolved` (resolved true), every thread in every project writes one row, and **the thread reports nothing it can get wrong**. `hooks/bin/routing-log-gate.mjs` works out the facts itself (`hooks/scripts/lib/routing-facts.mjs`) and holds the resolve with the exact row to write; the thread changes only `job` and `note`, writes it, and resolves again. A row whose facts differ from the hook's is held with what differs. After two holds the resolve goes through, so a thread that cannot reach the page is never stuck.

```
mcp__claude-artifacts__db_write  slug CHZxPikx482p3JehJTR2uC
  ops: [{ op: "set", path: "data/routing/runs/<YYYY-MM-DD>-<thread id>", data: <the row the hold gives> }]
(or ArtifactData set, url https://claude.ai/artifact/CHZxPikx482p3JehJTR2uC, collection data/routing/runs, the same doc id and data)
```

| Field | Value | From |
|---|---|---|
| `date` | the day it resolves, `YYYY-MM-DD` | the clock |
| `project` | Discipline, Portfolio, Capture, Canvas, Squish or Ideas, in that case | the session context |
| `thread` | the thread's title, after any rename | the transcript |
| `job` | the main job, one of the words below | the thread |
| `model` | the model the thread's own last turn ran on, never a subagent's | the transcript |
| `models` | the thread's own models in order, e.g. `["sonnet","opus"]` | the transcript |
| `costUsd` | the thread's tokens, its subagents' included, at API list prices (`PRICES` in routing-facts.mjs): comparable across models, not the bill | the transcript |
| `outcome` | `escalated` if it ended on a bigger model than it started on; else `redo` if any review on a PR it opened (a PR named in its or its subagents' tool results, not file or web reads, whose body carries this thread's link) ends `merge: no`; else `unknown` if one of its PRs could not be read; else `first-time` | transcript and GitHub |
| `movedTo` | the bigger model when `escalated`, else `""` | the transcript |
| `reviewNos` | how many `merge: no` reviews its PRs got (read by merge-after-review's `readVerdict`) | GitHub |
| `reviewsUnread` | how many PR links its tool results named that could not be checked (gh missing or timed out, past the latest 30, or past 60 seconds); a PR GitHub calls missing or out of reach is not its own | GitHub |
| `asks` | how many messages Jarrad wrote in the thread | the transcript |
| `session` | the cloud session id | the environment |
| `source` | `facts` (rows before 6 Dec have none: self-reported or backfilled) | the hook |
| `note` | one plain sentence on anything the facts do not show, else `""` | the thread |

**Job words** and the model the routing table gives each (the page flags any other). A thread picks the word for what it did: a `routing` build job is `build`, `fix` or `debug`; a look, UI or motion build is `design-build`; a call judged by eye is `design-call`; release, merge and plan are `ops`. The ladder (operator 1 Dec: the cheapest model that is truly enough): `haiku`, `sonnet` default, the hard-work tier for hard work, `fable` only when `opus` got stuck. The **hard-work tier** is the switch in SKILL.md § Thread models: `fable` while Jarrad's Fable resets last (operator 1 Dec: "I guess i will just let you know when i've used the fable resets"), then `opus`. Flipping it changes the `HARD` constant in the page's `index.json` in the same change:

| Job | Table says |
|---|---|
| `build` (implement against a contract) | `sonnet` |
| `design-build` (a look, UI or motion build; Jarrad 6 Dec: "generally with motion and more design oriented stuff i feel much more comfortable with opus vs sonnet") | `opus` |
| `fix` (a bug with a named cause) | `sonnet` |
| `debug` (hard debugging or perf, cause unknown) | hard-work tier |
| `review` (independent merge review) | hard-work tier |
| `design-call` (judged by eye: Figma match, motion feel) | hard-work tier |
| `copy` (published words a user reads) | `opus` or `fable` (the DISC-235 copy cell) |
| `research` | `sonnet` |
| `docs` (vault and doc updates) | `sonnet` |
| `architecture` (plan, review or step-back of a whole system; a module split against a held contract is `fix`) | hard-work tier |
| `ops` (chores: mirror refreshes, sweeps, card checks, board updates, merges, releases) | `haiku` |
| `coordination` (a project's coordinator, one row per session; counts in the mix and cost, never in checks) | not in the table |

`JOBS` in routing-log-gate.mjs and `TABLE` in the page's `index.json` change in the same change as this table. The page keeps `ops` and `coordination` out of the quality view (first time, redo, moved up) and shows them as chores with their cost.

## Coordinators

A coordinator never resolves and keeps no transcript in its container, so it logs nothing itself. The weekly review logs each one from its session record: `list_sessions`, every session titled `Project coordinator (...)` updated in the last seven days, then `get_session` on it. One row per session, upserted (doc id `coordinator-<session id>`):

```
data: { date: <its updated_at day>, project, thread: "Project coordinator", job: "coordination", model: <family of external_metadata.last_served_model>, outcome: "n/a", movedTo: "", costUsd: <usage.cost_usd, two decimals>, session, source: "session" }
```

`usage.cost_usd` is the session's running total at its real price, so the latest write wins; never add one session's rows.

## The weekly review (Mondays)

A scheduled task, "Weekly model routing review" (`trig_012PGqa8aUHvFD63miR4dMT9`, Mondays 7:43 London), starts a fresh Discipline thread. It:

1. Reads `data/routing/runs` for the last seven days (ArtifactData `query`, `date >=` that Monday minus seven days).
2. Log the coordinators (§ Coordinators). Then per job and model (never `ops` or `coordination`, and only rows with `source: "facts"`): threads, first-time share, redos, moves up. A cell is a candidate when it has at least 5 threads and either lands first time under 70% on a cheaper model (route it up) or lands first time at 95% or more on a model above the table's (route it down).
3. Writes one row to `data/routing/reviews` (doc id the Monday's date): `{week, threads, proposal, status, pr}`. No candidate: proposal "No change", status "no change".
4. For each candidate: a pull request on `MrJarrad/discipline` that edits the cell in `skills/model-routing/SKILL.md` and this table, with the numbers in its body, reviewed by an independent reviewer. It stops at the reviewed PR: a plugin release needs Jarrad's typed go. The review asks him once, on a card, through the coordinator.
5. Files a snapshot to the vault: `projects/jhd-discipline/routing-reviews/<YYYY-MM-DD>.md` with the week's table, through `vault-write`.
6. Rows older than eight weeks: copies them into that week's snapshot as a table, then deletes them from the page, so the page stays under its 1,000-row read.
7. Runs the week's dependability judgement: `skills/agent-ops/references/DEPENDABILITY.md` § The weekly judgement.
8. Logs its own row with job `research` (reading the week is analysis, not mechanical work), then resolves its thread.
