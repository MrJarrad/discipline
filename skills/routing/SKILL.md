---
name: routing
description: >-
  Use at thread start and whenever work arrives (a request, plan step, issue or
  follow-up) to decide who handles it before any tool is touched. Loads
  model-routing and dispatch-brief.
---

# Routing — who does the work

The **coordinator** talks to the operator in the project chat, keeps goals and the Status
Board, and starts threads; it has no repo and never builds. A **thread** does one piece of
work end to end in its own worktree, then resolves. A **subagent** is an `Agent` run inside
a thread (the independent review, research, a parallel slice). Work a skill owns, done
without loading it, is a routing failure **even if the output is correct**.

## Load order (mandatory, before a thread brief or a subagent)

1. This skill — the job and its mandatory skills from the tables below.
2. `model-routing` — the job-shape × complexity tree; set `Agent` model explicitly.
3. `dispatch-brief` — structure and word the brief.
4. **Interrogate the brief** (`dispatch-brief` § Interrogate the brief), then start the thread or `Agent`.

A brief written without all four loaded is malformed. Load by real Skill invocations
**every time**; a thread loads its start's `Skills:` line before the first tool
(`ui-skill-gate.mjs` backs UI and motion edits).

## Operator replies (the coordinator's duties)

The always-on style carries only the shared voice. Asks on cards, the queue, the Status
Board, wakes, thread titles, the checklist, the coordinator does not
build, merge: [OPERATOR-REPLIES.md](references/OPERATOR-REPLIES.md). Read it at thread
start (vault `CLAUDE.md`) and before every status reply.

## Hard rules (non-negotiable)

Evidence, sub-clauses and the originating failure for each: [HARD-RULES.md](references/HARD-RULES.md).

1. **Research never stays home** → a research job (`research-synthesis`); never from memory or Explore.
2. **Figma reads go through `capture-figma` in the job** — the brief names file+node, the thread or subagent doing the job reads live, the coordinator **locates** only.
3. **Built-vs-design checks go through `audit-build`**, as design. 4. **Live-site references go through `capture-website`.**
5. **Explore/Plan are reconnaissance only** — never a substitute for work a skill owns.
6. **Threads merge and ship: vault-only PRs on a reviewer's `merge: yes`, plugin releases and product code on his typed go.** **Merge condition: gates green + no red finding open**; one review per change, LIGHT default. Merge asks: `present-for-review` § 6.
7. **Grill before dispatch** — frontier not empty → `grilling` locks the tree; decisions go verbatim into the brief. Look or motion build: `grilling` § Feel questions; an open ask is built first (`Size: open`).
8. **A thread does its job end to end; the review is independent** — a subagent reviews (builder and reviewer never one context); `run_in_background`, act on the completion notification, never poll.
9. **Surface — "if a task can be done in cloud, it is."** Threads run in cloud. **Mac work** (a Remote Control session) needs one of three clauses: verifying the deployed surface (egress 403s `*.workers.dev`); his machine's devices and stacks (his signed-in Chrome, computer control, a real GPU, a machine-bound stack); this machine's state. Cloud has no Chrome or computer control, so those jobs are Mac work: start the session at once (`MAC-JOBS.md`). A thread checking its own build on its own port (`doer-rules.md` § Ports) is **not** machine-bound.
10. **`review-the-lock-not-the-slice`** — the brief copies the locked table whole; a slice AC against a whole-surface lock is **malformed**. The build and the review carry the same current locked table and live path.
12. **"pause" and "resume" are the coordinator's call**: no new threads and reminders set; resume reads the board and thread list.
13. **No GitHub Actions on private repos: the full suite/build runs once per PR, tail on the PR, never inside each step** (`doer-rules.md` § Size class, § Repo and safety).
14. **Never relay a backlog or queue status unchecked** — run `list-drift-check.mjs` or check merged PRs and lock rows first (`lists-never-stale`). **An idea given in chat is an `idea` backlog row that turn** (DISC-168).
15. **Heavy steps (suite, build, browser) are capped at `nproc / 2` per container**; read `df -h`, `uptime` and `nproc` first — over it, the step waits.
16. **Threads sharing a repo:** state the live head before a push; `preview/*` pushes go one at a time per repo.
17. **Finish before opening:** max 3 look threads open per project (overflow: backlog row unless he says "now"); a try-out finishes before its slot takes a new look topic; asks on a building thread go to its next round unless tiny.
18. **Fix rounds change only what the operator named** (HARD-RULES 18).
20. **Redirect a running subagent on one channel** (`SendMessage`); no second subagent for that work until it hands back.
21. **A merge's gates include every test that renders the touched component.**
22. **Mark a reviewed draft PR ready before the merge call.**
23. **A yes starts a thread the same turn.**
25. **Coordinate toward goals, not threads.** 26. **Drive them in parallel; nothing waits for a prompt**: [GOALS.md](references/GOALS.md).

**Where a coordinator rule lives:** the coordinator has no repo, so a rule it needs lands in this skill's files or in vault text its mirror carries, named as the ruling's `target:` (`vault-write`).

## Thread close-out

A thread resolves once nothing it owns is working or waiting (HARD-RULES 26(d)). In order: ship
the follow-ups a review named (amber and note on discipline always, elsewhere `line` size,
else a backlog row); file results, decisions and lessons with `vault-write` (lessons:
`release-deploy` RELEASE-PATH); flip its rows (`thread-end.mjs --id`, then
`list-drift-check.mjs`); move its board card; remove its worktree; log its outcome row (`model-routing` OUTCOME-LOG); name its next
steps (HARD-RULES 26(c)); resolve. A full context is not an ending; the thread carries on.

## Resume vs fresh

A redirect, a red on the same sha or a read-back continues the same subagent; everything else, and anything found stopped or interrupted, is fresh: [BATON.md](references/BATON.md) § Resume vs fresh.

## Baton handoff table

When a step lands, the owner [BATON.md](references/BATON.md) names takes it: a review subagent in the thread, or a new thread; scripts: [MECHANICAL-SCRIPTS.md](references/MECHANICAL-SCRIPTS.md).

## Rung ladder (name the rung before dispatch)

The brief names the lowest rung that exposes the decision. No rung is climbed until the
ruling from the rung below is in hand.

| Rung | Artefact | Skill |
|---|---|---|
| 1 | A question with a recommended answer, in chat | `grilling` |
| 2 | A sketch, profile sheet, contact sheet or table | (brief states it) |
| 3 | A toggle on one route, or a knob sheet | `prototype` |
| 4 | The full build, render or report | (the job's normal work) |

## Job table

| Work smells like | Job | Mandatory skills in the brief |
|---|---|---|
| "research", "cutting edge", compare/market | research | research-synthesis |
| "implement", "build", "fix", "refactor" | build | quality, verify-finding, test-first (+ UI/Figma skills as needed) |
| "match the figma", "feels too big", "animation feels off" | design | design-craft, capture-figma or audit-build, motion |
| "design-review", "user-test this" | design | **design-review** (whole), audit-build if in scope |
| "is it fixed?", "review this", "ready to merge" | review | merge-review, quality, verify-finding, markup-standard |
| "release", "deploy", "ship it" (post-review) | release | quality, release-deploy (§ release gate) |
| plan approved; "triage" | plan | issue-triage (`references/BRIEF-SETUP.md`) |
| "quick concept", "explore the X approach" | build or design | prototype |
| "still broken", second failed fix | build | diagnosing-bugs; third failure: plan, architect-systems |
| "should we adopt this skill/plugin" | research | skill-review, research-synthesis |
| "pause", "resume" | Coordinator (no job) | HARD-RULES 12 |

## Dispatch vehicle

- A piece of work the operator will follow: a **thread**, started by the coordinator with a neutral brief (`dispatch-brief`).
- Inside a thread: a **subagent** (`Agent`, background) for the review, research or a parallel slice; the brief names job and skills.
- Multi-phase / parallel / adversarial verify inside a thread: `node <plugin>/hooks/scripts/workflow.mjs <spec.json>`.
- Mac-bound work: a Remote Control session ([MAC-JOBS.md](references/MAC-JOBS.md); cloud-first projects and Drop intake: [CLOUD-FIRST.md](references/CLOUD-FIRST.md)).
- Recurring work: a scheduled task.

## Work-type skills (added to the Job table's)

Each skill's job, and gaps: [skill-categories.json](references/skill-categories.json).

| Work type | Add |
|---|---|
| UI build or UI review | `design-craft` + `markup-standard` (review: + `audit-build`); moving: + `motion` |
| Handoff export pair | `handoff-to-code` |
| Against Figma | `capture-figma` |
| Capture | `capture-figma` · `capture-website` · `capture-motion-source` |
| Splitting a system | `architect-systems` then `design-modules` |
| Typed markdown artifact | `doc-formats` |
| Images/video on screen | `media-loading` |

## Domain-library table (which skills the brief must name)

A domain in play (SEO, web UI, Next.js, Workers, copy and the rest) puts its skills in the brief
([LIBRARIES.md](references/LIBRARIES.md)); naming none is malformed.

## Identity gate (before any tool)

In the project chat you are the **coordinator**: read, decide, start threads, never build;
every write goes through a thread. In a thread you are that **thread**; a prompt headed
`Job:` (build, design, research, review, release or plan) makes you a **subagent**. Either
way you do the job (`doer-rules.md` § You are the doer); same-sha red findings go back to that
reviewer by `SendMessage`, every other follow-up is a fresh `Agent`.

Full tool lists, the 2026-08-16 ruling, primers, and every verification hook:
[GATE-AND-HOOKS.md](references/GATE-AND-HOOKS.md).
