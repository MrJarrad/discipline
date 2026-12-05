# Outcome log and the weekly routing review

Operator, 1 Dec 2026: the view should be "a way for me to understanding if model routing is working and if we're actually using the right models for the right work"; "it would even more helpful if the project coordinator had a view of it and we could use that data to improve model routing"; on cadence, "i'd maybe make this a weekly update, we'd likely have 100s of threads over a week or close to". The native usage screens count tokens only, so the data comes from the threads themselves (backlog DISC-439).

## The page

**Model Routing**: https://claude.ai/artifact/CHZxPikx482p3JehJTR2uC (one page for every project). It shows the model mix per week and per project, a job-against-model table with first-time rates, the threads that ran off the routing table, and each weekly review. Coordinators read it at the start of a thread and before choosing a thread's model.

## Pick the thread's model when the thread starts

Portfolio, 1 Dec 2026: every thread ran on the project default (Sonnet), so the hard work never ran on a bigger model. Routing had only picked models for subagents. Now the coordinator picks the thread's own model from the job table below when it starts the thread, and names it in the thread's first message. A coordinator sets a thread's model only on Jarrad's word, so the standing instruction is this line in every project's instructions (added by Jarrad in each project's settings):

> Coordinators start each thread on the model Discipline's routing table gives its job (skills/model-routing, Thread models): Haiku for mechanical work (vault mirror refreshes, routine checks); Sonnet by default; the table's hard-work tier (Fable while Jarrad's Fable resets last, then Opus) for hard debugging and perf, independent merge reviews and design calls judged by eye; Fable on a step Opus got stuck on, and for published copy.

## Log a row when the thread resolves

Before `set_thread_resolved` (resolved true), every thread in every project writes one row. `hooks/bin/routing-log-gate.mjs` holds the first resolve that has no row in the thread; a second resolve goes through, so a thread that cannot reach the page is never stuck.

```
ArtifactData set
  url:        https://claude.ai/artifact/CHZxPikx482p3JehJTR2uC
  collection: data/routing/runs
  doc_id:     <YYYY-MM-DD>-<thread id>          e.g. 2026-12-01-cmsg_01HP2N1M...
  data: { date, project, thread, job, model, outcome, movedTo, note }
```

| Field | Value |
|---|---|
| `date` | the day it resolves, `YYYY-MM-DD` (`date -u +%F`) |
| `project` | the project's name as the thread sees it (Discipline, Portfolio, Capture, Canvas, Squish, Ideas) |
| `thread` | the thread's title |
| `job` | the main job, one of the words below |
| `model` | the thread's own model (the one it ran on at the end, never a subagent's): `haiku`, `sonnet`, `opus` or `fable` |
| `outcome` | `first-time`, `redo` or `escalated` |
| `movedTo` | when `escalated`, the model the work moved to; else `""` |
| `note` | one plain sentence: what made it a redo or a move up, else `""` |

**Job words** and the model the routing table gives each (the page flags any other). A thread picks the word for what it did: a `routing` build job is `build`, `fix` or `debug`; design is `design-call` or `build`; release and plan are `ops`. The ladder (operator 1 Dec: the cheapest model that is truly enough): `haiku`, `sonnet` default, the hard-work tier for hard work, `fable` only when `opus` got stuck (an `escalated` row on the `opus` thread and a new row on the `fable` one). The **hard-work tier** is the switch in SKILL.md § Thread models: `fable` while Jarrad's Fable resets last (operator 1 Dec: "I guess i will just let you know when i've used the fable resets"), then `opus`. Flipping it changes the `HARD` constant in the page's `files/index.html` in the same change:

| Job | Table says |
|---|---|
| `build` (implement against a contract) | `sonnet` |
| `fix` (a bug with a named cause) | `sonnet` |
| `debug` (hard debugging or perf, cause unknown) | hard-work tier |
| `review` (independent merge review) | hard-work tier |
| `design-call` (judged by eye: Figma match, motion feel) | hard-work tier |
| `copy` (published words a user reads) | `opus` or `fable` (the DISC-235 copy cell) |
| `research` | `sonnet` |
| `docs` (vault and doc updates) | `sonnet` |
| `architecture` (plan, review or step-back of a whole system; a module split against a held contract is `fix`) | hard-work tier |
| `ops` (sweeps, mirror refreshes, card checks, board updates) | `haiku` |
| `coordination` (a project's coordinator, logged per day; counts in the mix, never in checks) | not in the table |

**Outcome.** `first-time`: it landed with no second round. `redo`: the same model needed another round (a reviewer's `merge: no`, or Jarrad asking again for the same thing). `escalated`: the work moved to a bigger model, in this thread or a new one. A subagent's own model is not a row; the thread's job and its end state are.

When the page's table changes, change the `TABLE` constant in the page's `index.html` (the page's own store, `files/index.html`) in the same change, so the flags match.

## Coordinators log a daily row

Jarrad, 1 Dec: "I guess the point is to also just understand model usage generally, so i feel like it should be included in model mix by and by project". A coordinator never resolves and is recycled, so the resolve-time row cannot catch it. Instead:

1. On the first turn of each UTC day, and again before it hands over or is recycled, the coordinator calls `get_session` with no id (claude-code-remote) and writes one row with `ArtifactData set` (on a later write, `update` with `if_version`):

```
doc_id: <YYYY-MM-DD>-coordinator-<its session id>
data: { date, project, thread: "Project coordinator", job: "coordination", model, outcome: "n/a", movedTo: "", note: "", costUsd, session }
```

2. `model` is the family word of `external_metadata.last_served_model` (`claude-sonnet-5-5` becomes `sonnet`; only `haiku`, `sonnet`, `opus` and `fable` reach the mix). `costUsd` is `usage.cost_usd` to two decimals: the session's running total at that moment, not the day's, so never add one session's rows together; read the latest. For the later write, take `if_version` from the first `set` result (or a `get` of the row).
3. A new coordinator session after a recycle is a new row. The page counts `coordination` rows in the model mix by week and by project, and leaves them out of the first-time, redo and off-table checks. The weekly review skips them too.
4. Backfilled 1 Dec from the session records: Discipline's two coordinators on 1 Dec (the ones before 1 Dec have no recorded session id).

## The weekly review (Mondays)

A scheduled task, "Weekly model routing review" (`trig_012PGqa8aUHvFD63miR4dMT9`, Mondays 7:43 London), starts a fresh Discipline thread. It:

1. Reads `data/routing/runs` for the last seven days (ArtifactData `query`, `date >=` that Monday minus seven days).
2. Per job and model (never `coordination`): threads, first-time share, redos, moves up. A cell is a candidate when it has at least 5 threads and either lands first time under 70% on a cheaper model (route it up) or lands first time at 95% or more on a model above the table's (route it down).
3. Writes one row to `data/routing/reviews` (doc id the Monday's date): `{week, threads, proposal, status, pr}`. No candidate: proposal "No change", status "no change".
4. For each candidate: a pull request on `MrJarrad/discipline` that edits the cell in `skills/model-routing/SKILL.md` and this table, with the numbers in its body, reviewed by an independent reviewer. It stops at the reviewed PR: a plugin release needs Jarrad's typed go. The review asks him once, on a card, through the coordinator.
5. Files a snapshot to the vault: `projects/jhd-discipline/routing-reviews/<YYYY-MM-DD>.md` with the week's table, through `vault-write`.
6. Rows older than eight weeks: copies them into that week's snapshot as a table, then deletes them from the page, so the page stays under its 1,000-row read.
7. Logs its own row with job `research` (reading the week is analysis, not mechanical work), then resolves its thread.
