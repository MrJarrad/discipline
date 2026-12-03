# issue-triage — the ready-for-agent bar, the brief template and the redirect rules in full

## The ready-for-agent bar

A task is ready-for-agent only when all of these are true. If any one is missing, it is **not** ready — say which line failed instead of forcing it through.

- **Clear goal** — one sentence states what to build or fix, in plain language.
- **Acceptance criteria** — testable, checkable statements of done. "Works better" is not an AC; "returns 404 for an unknown id" is.
- **Right job** — the task names its job (build, design, research, review, release or plan) and the skills it loads. A task with no job, or the wrong one, is a triage failure even if everything else is clean.
- **Scoped** — boundaries are explicit: what's in, what's explicitly out, what must not be touched.
- **Dependencies noted** — anything this task is blocked by or blocks is named, so two doers never collide on the same surface.
- **No ambiguity** — a doer subagent should be able to start without interviewing the reporter. If you had to guess at intent to write the brief, it isn't ready.

This bar is the same one `quality`'s Discover→Shape→Build→Review loop assumes has already been cleared before Build starts — triage is what clears it. It also verifies the readiness that dispatch-brief authoring builds toward when turning a plan into dispatches: brief authoring makes a task well-formed at creation time; issue-triage checks inbound, possibly messy, tasks against the same bar before they're allowed through.
## Categorize before you verify

Every task gets exactly one category, because it drives how you verify:

- **bug** — something is broken. Verify by reproducing it.
- **enhancement** — new capability or improvement. Verify by confirming feasibility in the repo.

And exactly one outcome:

| Outcome | What is written |
|---|---|
| Brief ready | The agent brief below; the work goes to a thread or subagent |
| Needs info | One decision card to the operator with the specific missing detail; a code question is never his, it returns `next: parent` |
| Rejected | The backlog row flips to `moot (<reason>)` with `thread-end.mjs --backlog`; a rejected enhancement also gets a decision note (below) |

If a report reads as two categories (a "bug" that is really a feature request), take the one that decides how it is verified.
## Before choosing an outcome

1. **Check for redundancy.** Search the codebase for an existing implementation of the same concept — not just a keyword match on the task title. If it's already built, reject it and point at the existing code.
2. **Check for a prior rejection**: grep the vault's `projects/<name>/decisions/` for the same request. Don't re-litigate a decision that's already been made and recorded.
3. **Verify the claim.** For a bug, reproduce it or say plainly you couldn't. For an enhancement, confirm it's feasible in this codebase. An unverified bug claim needs info; it is never brief-ready — a strong brief needs a confirmed reproduction or feasibility note, not a hopeful restatement of the report. **A symptom named without its trigger** ("snap", "jump") gets one question first: which action produces it — page change, resize or scroll (s66: "snap" read as a page change when he meant resizing; pf #546 was built on the misread and parked).
4. **State the outcome with its reasoning**, including what you found in the codebase, then write the brief.
## Writing the agent brief

Every brief-ready task carries a brief with this shape:

```markdown
## Agent brief

### Summary
One paragraph — what to build or fix.

### Verification
What was confirmed — repro steps, code path, or feasibility note.

### Acceptance criteria
- [ ] AC 1 — testable
- [ ] AC 2

### Constraints
- Scope boundaries — what not to touch
- Any relevant prior decisions

### Codebase pointers
- Relevant modules or patterns (name the concepts, not an exhaustive file list)
- Suggested testing seam

### Open questions
None. If blockers remain, the task is not ready.
```

If you cannot fill in every section honestly, the task needs info. A brief with a blank Verification section, or an Open Questions list that isn't empty, is not a brief; it's a placeholder.
## Recording a rejection

A rejected enhancement is recorded, not silently dropped, so the same idea is not argued again from scratch.

**When:** only for a rejected **enhancement**. Never for bugs, never for already-implemented requests (those point at the existing code), never for a "not now" deferral that is not decided against.

**Where:** a project decision note filed with `vault-write` (`projects/<name>/decisions/`), stating the request, the load-bearing reason and any alternatives considered. The backlog row's `moot (…)` status names the note.
## When to redirect instead of triage

Not every request that lands in your lap is a task to triage:

- **If someone is asking you to actually do the work** ("implement this," "fix the bug now"), that's execution, not triage — stay in your job and hand off to the appropriate doer skill instead of triaging first.
- **If the task is already well-formed** — clear goal, ACs, right job, scoped, dependencies noted — don't manufacture objections or extra process. Confirm it clears the bar and pass it through.
- **If the request needs fleshing out** before it can be verified at all (vague goal, no reproduction steps, unclear scope), that is the needs-info outcome with the specific question, not a guess at what they meant.
## Resuming a triage in progress

If prior triage notes exist on the task, read them first. Don't re-ask questions the reporter already answered. Check for new activity since the last pass and work from the updated picture.
## Intake classification: the five buckets

A raw capture — quick-add, dictated thought, half-formed sentence — gets exactly one primary classification before it becomes work:

- **goal** — a durable outcome to pursue, not a single action.
- **bug** — something is broken now.
- **research** — an open question needing investigation before work can start.
- **task** — a concrete, already-actionable unit of work.
- **question** — genuinely ambiguous; needs one clarifying question back to the capturer first.

If a capture could be two buckets, pick the one that determines how it gets verified (a bug is verified by reproducing it; research by finding an answer) — the same category-first discipline this skill applies to inbound issues, one step earlier. Classify, state a one-line why (the single strongest signal), and route it (`skills/routing/references/OPERATOR-REPLIES.md` § Route by reflex); only a `question` goes back to the capturer, as one question.
