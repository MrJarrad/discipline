# Outcome log and the weekly routing review

Operator, 1 Dec 2026: the view should be "a way for me to understanding if model routing is working and if we're actually using the right models for the right work"; "it would even more helpful if the project coordinator had a view of it and we could use that data to improve model routing"; on cadence, "i'd maybe make this a weekly update, we'd likely have 100s of threads over a week or close to". The native usage screens count tokens only, so the data comes from the threads themselves (backlog DISC-439).

## The page

**Model Routing**: https://claude.ai/artifact/CHZxPikx482p3JehJTR2uC (one page for every project). It shows the model mix per week and per project, a job-against-model table with first-time rates, the threads that ran off the routing table, and each weekly review. Coordinators read it at the start of a thread and before choosing a thread's model.

## Pick the thread's model when the thread starts

Portfolio, 1 Dec 2026: every thread ran on the project default, so the hard work never ran on a bigger model. The coordinator picks the thread's own model from the job table below when it starts the thread (`start_thread` `model`: `haiku`, `sonnet`, `opus` or `fable`). A coordinator sets a thread's model only on Jarrad's word, so the standing instruction is this line in every project's instructions (added by Jarrad in each project's settings):

> Coordinators start each thread on the model Discipline's routing table gives its job (skills/model-routing, Thread models): Haiku for mechanical work (vault mirror refreshes, routine checks); Sonnet by default; Opus for motion and design builds; the table's hard-work tier (Fable while Jarrad's Fable resets last, then Opus) for hard debugging and perf, independent merge reviews and design calls judged by eye; Fable on a step Opus got stuck on, and for published copy.

`hooks/bin/thread-model-gate.mjs` holds a `start_thread` that names no model (or a word that is not one) with the table, or whose instructions have no `Skills:` line (routing § Load order); the same start again within the hour goes through, so a refused model never strands the work. When `start_thread` refuses `fable`, the thread starts on `opus`.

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
| `projectId` | the project's id, which stays when the project is renamed; the page shows each id under its newest current name | the session context |
| `thread` | the thread's title, after any rename | the transcript |
| `job` | the main job, one of the words below | the thread |
| `model` | the model the thread's own last turn ran on, never a subagent's | the transcript |
| `models` | the thread's own models in order, e.g. `["sonnet","opus"]` | the transcript |
| `costUsd` | the thread's tokens, its subagents' included, at API list prices (`PRICES` in routing-facts.mjs): comparable across models, not the bill | the transcript |
| `outcome` | `escalated` if it ended on a bigger model than it started on; else `redo` if one PR it opened (a PR named in its or its subagents' tool results, not file or web reads, whose body carries this thread's link) got `merge: no` on two different heads (DISC-498, DISC-500: the same verdict posted as a comment and as a review is one no; one round-1 no that round 2 fixed is the two-round review working, counted in `caught`, and stays `first-time`); else `unknown` if one of its PRs could not be read; else `first-time`. A review row turns `escaped` later, set by the weekly review, when a PR it cleared needed a follow-up fix | transcript and GitHub |
| `movedTo` | the bigger model when `escalated`, else `""` | the transcript |
| `reviewNos` | how many `merge: no` reviews its PRs got (read by merge-after-review's `readVerdict`) | GitHub |
| `caught` | how many of its PRs got `merge: no` on exactly one head (the review did its job; not a redo). Rows before 14 Dec lack it | GitHub |
| `reviewsUnread` | how many PR links its tool results named that could not be checked (gh missing or timed out, past the latest 30, or past 60 seconds); a PR GitHub calls missing or out of reach is not its own | GitHub |
| `prs` | the PRs it opened, `owner/repo#n` | GitHub |
| `follows` | the PRs that wrote the lines its PRs remove or rewrite (each changed file's last commits before the PR's base, matched line by line, then the commit's merged PR) | GitHub |
| `refs` | the PRs its PRs' bodies name (links, `owner/repo#n`, a bare `#n` in the same repo), its own left out | GitHub |
| `cleared` | the PRs, not its own, whose last verdict from this thread says `merge: yes`: a comment or review its tool results link to that GitHub dates after the thread started | transcript and GitHub |
| `escapedBy` | set only by the weekly review, beside `outcome: escaped`: the PR that fixed what this review cleared | the weekly review |
| `asks` | how many messages Jarrad wrote in the thread | the transcript |
| `gates` | how many times he was the gate here, a look aside: a decision card he answered, his first message after a question the thread posted (not a preview-ready look), and each platform approval prompt that went through (environment, device, connector, a Remote Control session that asked) (DISC-528). Not counted: a go in the project chat, an edit he makes by hand. Rows before 15 Dec lack it | the transcript |
| `session` | the cloud session id | the environment |
| `source` | `facts` (rows before 6 Dec have none: self-reported or backfilled) | the hook |
| `note` | one plain sentence on anything the facts do not show, else `""` | the thread |

**Job words** and the model the routing table gives each (the page flags any other). A thread picks the word for what it did: a `routing` build job is `build`, `fix` or `debug`; a look, UI or motion build is `design-build`; a call judged by eye is `design-call`; release, merge and plan are `ops`. The work decides `design-build`, not the thread: a `build` or `fix` whose PRs change a UI file (`isUiFile` in routing-facts.mjs: styles, components, pages, motion; a file whose diff only adds or removes blank lines and whole-line comments does not count, `changesLook`, DISC-499: a comment sweep builds no look; a multi-line comment block reads as code, so that sweep stays a design-build) is held until it says `design-build` (DISC-474: no thread ever logged it, though Portfolio's design and motion builds ran as `build` or `fix`). The ladder (operator 1 Dec: the cheapest model that is truly enough): `haiku`, `sonnet` default, the hard-work tier for hard work, `fable` only when `opus` got stuck. The **hard-work tier** is the switch in SKILL.md § Thread models: `fable` while Jarrad's Fable resets last (operator 1 Dec: "I guess i will just let you know when i've used the fable resets"), then `opus`. Flipping it changes the `HARD` constant in the page's `index.json` in the same change:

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
| `coordination` (a coordinator's session, only when a row is written by hand; counts in the mix and cost, never in checks) | not in the table |

`JOBS` in routing-log-gate.mjs and `TABLE` in the page's `index.json` change in the same change as this table. The page keeps `ops` and `coordination` out of the quality view (first time, redo, moved up) and shows them as chores with their cost.

## Coordinators are not logged

A coordinator never resolves and keeps no transcript in its container, so it writes no row, and the weekly review does not write one for it either (11 Dec 2026, DISC-476). The review could only find a coordinator through `list_sessions`, and that call cannot be bounded to a week: it takes no date filter, its pages do not run newest first (the first page of a check on 11 Dec started at 25 Nov), its `tags` filter refuses a caller inside a session, and each page is about 100 sessions of other projects' threads and helpers. A sweep for a handful of coordinators cost more than the cost figure was worth, and it left the review stuck every Monday. The page's `coordination` job stays in its table for rows written by hand; nothing depends on one. A coordinator's own cost is one `get_session` call on it, from the coordinator, when Jarrad asks.

## The weekly review (Mondays)

Operator, 11 Dec 2026, on a review that ended in a snapshot: "that seems pointless, it's just monitoring with no actions". A review exists to change something, so **every finding ends in an action with a place to find it, and next week's review checks that the action worked.** A week that finds nothing says what it checked.

A scheduled task, "Weekly model routing review" (Mondays 7:43 London), starts a fresh Discipline thread whose prompt only points here; this section is the whole procedure. The thread:

1. **Closes last week's loop.** Reads the Findings table in the latest snapshot (`projects/jhd-discipline/routing-reviews/`). For each finding whose action has landed (fix merged and released), measures its `check` on rows dated after the release: moved means closed; not moved means the finding reopens on the same backlog row, and its fix is replaced at the source (a new mechanism, not another wording); no rows since the release yet means carried forward. A card finding closes when he answers; a no-action finding closes when filed. A latest snapshot with no Findings table is itself a finding (its week's actions were never written down: rebuild the table from that week's backlog rows and file it with this snapshot), not an empty loop; only no earlier snapshot at all means nothing to close. A finding open through three reviews goes to Jarrad as one `For Jarrad:` line.
2. Reads `data/routing/runs` for the last seven days (ArtifactData `query`, `date >=` that Monday minus seven days).
3. **Finds.** First, **escapes**: for every row of the last seven days other than `review`, `ops` and `coordination`, each PR in its `follows` or `refs` that a `review` row of the last eight weeks has in `cleared` is a candidate. Read the later PR: when it fixes a defect the cleared PR brought in (header-vanish after #789 is one), update that review row's `outcome` to `escaped` and set `escapedBy` to the later PR; a PR that only builds on it or mentions it is not one. Each escape is a finding whose cause is what the review missed. A review's quality is whether what it cleared held, never whether it opened a PR (it opens none, so before DISC-474 every review row read first-time). Then per job and model (never `ops` or `coordination`, and only rows with `source: "facts"`; a `review` row counts only when its `cleared` is not empty: rows before DISC-474 have none, and a review that cleared nothing has nothing to hold): threads, first-time share, redos, escapes, moves up. A cell is a candidate when it has at least 3 threads and lands first time under 70% on a cheaper model (route it up), or at least 5 and 95% or more on a model above the table's (route it down). Every `redo`, `escalated` and `escaped` thread also gets its cause read (the brief, a skill that did not load, the wrong job word) and is a finding when the cause lives in the plugin or vault. Then the dependability judgement: `skills/agent-ops/references/DEPENDABILITY.md` § The weekly judgement. A gap in the review's own data (a page that would not read, a snapshot with no Findings table) is a finding too.
4. **Acts on every finding, at the source** (`best-from-the-outset`). A finding gets exactly one of:
   - a **fix**: a pull request on `MrJarrad/discipline` that edits the source (a routing cell and this table; a skill's description through `skill-authoring`, proved by the `agent-ops` eval gate; a hook; the rule that corrections point to), numbers in its body, independently reviewed, opened by this thread when it is one small edit, otherwise handed on by step 5;
   - a **card** in this thread when the choice is his (a look, scope, or how something behaves), with one `For Jarrad:` line to the coordinator (the card stays beside its thread);
   - **no action, with its evidence**: only when the evidence shows the finding is not a defect (the work was not what the skill covers). "Too few threads" is not evidence: one miss still gets a fix or the reason it is not one.
5. **Writes it down where it will be found.** One backlog row per finding in `projects/jhd-discipline/jhd-discipline-backlog.md` (a row already open for the same skill, hook, rule or cell gets the new evidence instead), through `vault-write`. A fix too large for this thread: the row, then one message to the coordinator naming it and asking for a fix thread. The week's fixes are released together: one go asked once, through the coordinator, naming every PR (a plugin release needs Jarrad's typed go).
6. Writes one row to `data/routing/reviews` (doc id the Monday's date): `{week, threads, proposal, status, pr, gatesPerDay}`, where `gatesPerDay` is the week's `gates` summed over its rows and divided by seven, one decimal; the same number goes on the Discipline board as Goal 1's "non-look touches a day" now value (target 2 or fewer; DISC-528), and a week above target is a finding (step 4) that names the threads with the most. `proposal` is one plain sentence naming the actions ("2 fixes open: skill X description, hook Y"), `status` is `fixes open`, `all closed` or `no change`, `pr` the first link.
7. Files the snapshot, `projects/jhd-discipline/routing-reviews/<YYYY-MM-DD>.md`, through `vault-write`: the week's table, what was checked when nothing was found, and the **Findings table**: finding, evidence, action, where (backlog row, PR, thread), check (the number that should move and from which release), status. Step 1 of the next review reads it.
8. Rows older than eight weeks, in `data/routing/runs` on the Model Routing page and `data/usage/threads` on the Discipline Usage page: copies them into that snapshot as tables, then deletes them, so each page stays under its 1,000-row read.
9. Logs its own row with job `research` (reading the week is analysis, not mechanical work), then resolves its thread once every action above is written down and handed on. Its fix PRs wait on the release go with the coordinator, who starts the release thread.
