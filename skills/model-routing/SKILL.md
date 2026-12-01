---
name: model-routing
description: >-
  Use before any Agent call, helper session or workflow spec to pick the model and
  effort for the job by shape, complexity and token cost. Loaded by routing; brief
  structure is dispatch-brief.
---

# Model Routing

**Goal:** best model for the job — quality ceiling first, then efficiency/token cost.
Not "always sonnet," not "always the parent chat," not habit.

An unset `model` on an Agent dispatch silently inherits the parent session's own
(top-tier) model — a burn vector. **Always set `model` explicitly** from this tree.

## Decision tree (three axes, in order)

```mermaid
flowchart TD
  start[Work arrives] --> shape[1 Job shape]
  shape --> complexity[2 Complexity]
  complexity --> efficiency[3 Efficiency pick]
  efficiency --> setModel[Set model on the dispatch explicitly]
  setModel --> failCheck{Cheaper model failed on this task?}
  failCheck -->|yes justify| escalate[Escalate one step]
  failCheck -->|no| dispatch[Dispatch]
  escalate --> dispatch
```

1. **Job shape** — mechanical · implement/fix · review/judge · research · design/UX judgment · architecture/coordination
2. **Complexity** — trivial · standard · hard · adversarial
3. **Efficiency** — cheapest model that still clears the quality bar; **raise effort on the current model before jumping models**; decompose so bulk is cheap and verify/judge is expensive

## Claude model map (defaults by cell)

**`sonnet` is the default for every dispatched doer, of every job shape — a default, not a
ceiling.** `haiku` covers mechanical work. Any tier, including the top tier (fable/mythos),
may be dispatched as a child when the job shape calls for it — always justified in the
brief's `## Interrogated` block naming why this shape needs it. Operator ruling 2026-09-21
(`sonnet-default-ceiling`): *"should sonnet be the
highest default?"* → *"Yes."* Operator ruling 2026-09-24 (row 130 item 9): *"there shouldn't
be a ceiling as such, it's more about having a default and using the right model for the
job"* — sonnet stays the starting point every cell reaches for first; picking above it is a
job-shape call, not a two-case allowlist.

| Cell | Default pick |
|---|---|
| Trivial / mechanical (vault mirror refreshes, routine checks, sweeps) | `haiku` |
| Standard implement / fix / tests / most PR work | `sonnet` — **one contract unit per lane, always** (one export `COMPONENT_SET`, one captured page, one component): a brief covering more than one is **malformed at any model**, never a reason to pick a bigger one (`dispatch-brief`) |
| Design/UX **implementation** against a locked Figma/spec | `sonnet` |
| Design call **judged by eye** (Figma match, motion feel; no locked answer) | hard-work tier, after grilling for the lock; `## Interrogated`: "design call" |
| **Hard debugging or perf** (cause unknown, reasoning over profiles or traces) | hard-work tier; `## Interrogated`: "hard debug". A fix with a named cause stays `sonnet` |
| Research / competitive / cited facts | `sonnet` with tool access and a cited-retrieval evidence contract — never a "cheaper because cheaper" downgrade to haiku |
| Surface (before the model) | cloud; local only with a `Local because: (a\|b\|c)` line (`routing` HARD-RULES 9, gate-enforced) |
| Published copy (drafting or fact-checking words a user reads) | the strongest tier (`fable`, else `opus`); `## Interrogated`: "copy lane" (DISC-235) |
| First slice of a new product or tool | `opus`, `## Interrogated`: "novel architecture, no contract to point at"; later slices return to `sonnet` (`2026-10-09-first-slice-of-a-new-product-is-opus`) |
| Architecture / coordination | `sonnet` by default; a higher tier for **novel architecture with no contract to point at**, justified in `## Interrogated` naming this case |
| Independent merge review / refute | hard-work tier; `## Interrogated`: "merge review"; never below the builder's tier |
| `fable` | outside published copy, only when the hard-work tier is `opus` and it got stuck |
| Coordination / parent synthesis | stays on the operator-chosen parent session |

There are no per-role defaults: this tree picks the model for every dispatch (`sonnet` unless the job shape says otherwise). Announce `"job (model): …"`
with the **actual** chosen model.

## Thread models and the outcome log

Routing binds threads, not only subagents. A coordinator starts each thread on the model this
table gives its job (Jarrad's standing instruction in every project's instructions).
**Hard-work tier: `fable`** while his Fable resets last, `opus` once he says they are used
(the switch). Every thread logs its own model, job and outcome to the Model Routing
page when it resolves; a Monday review turns that log into table changes:
[references/OUTCOME-LOG.md](references/OUTCOME-LOG.md).

## Escalation rule

When a dispatch at one tier fails or stalls, escalate by the rule in [references/ESCALATION.md](references/ESCALATION.md), never by retrying the same tier blind.

## Checklist (extends dispatch-brief's eight-item list)

```
[ ] model set explicitly on the dispatch (never inherited)
[ ] job shape + complexity classified; pick from the Claude map above
[ ] sonnet is the default; if above sonnet: written justification in `## Interrogated` naming the job-shape reason
[ ] effort tier from the brief (routine | contested | high-stakes) mapped to model + `effort` level
```

## Effort tier — the brief's field, mapped here

Every dispatch brief names an **effort tier** (`dispatch-brief`). This table is where the
tier becomes a model and an `effort` level, so deliberation follows the work rather than
the parent's habit. Set it as `effort` on the dispatch; the real levels are `low`, `medium`,
`high`, `xhigh`, `max`, by model (code.claude.com/docs/en/sub-agents § effort).

| Effort tier | The work | Model | `effort` |
|---|---|---|---|
| **routine** | Known shape, clear answer — mechanical edits, conform passes, a fix with a named cause | cheapest cell that clears the bar (`haiku`/`sonnet`) | `low` |
| **contested** | Reasonable approaches disagree, or the claim will be argued — design-backed builds, diagnosis, adversarial review | `sonnet`, or `opus` when the cell above already requires it | `medium` — the default |
| **high-stakes** | Irreversible, cross-repo, or fleet-wide blast radius — releases, architecture, destructive migrations | `opus` — justify | `high` — justify like a model escalation |

`xhigh`/`max` only when the operator or brief names one.

The tier is chosen from the work, not from importance-feeling: "this matters" is an
evidence contract, not a budget.

## Effort & scope

Model choice is one lever; effort, turn caps, and brief scope are the others.

- **`effort`** — per the tier table above: `low` mechanical, `medium` default, `high` adversarial verify/judge only.
- **Every workflow spec sets `maxTurns`.** `workflow.mjs` defaults an unset agent to 60 turns (and an unset haiku agent to effort `low`) — a backstop, not a substitute for choosing a real number. `"maxTurns": null` must be explicit and is logged as a burn warning.
- **Scope the brief** so the child finishes in one coherent pass — prefer parallel Agent dispatches over one unbounded mega-agent. Single reviewer/verify pass is the default; multi-judge panels only when the task says thorough/audit.
- **Commit incrementally** in every implement brief so a long run never strands finished work.

## Soft token budgets (absorbed from model-efficiency)

A budget is a **soft ceiling → checkpoint**, not a hard kill. When crossed: stop and
reassess — right model? right approach? bigger task than its class?

| Task class | Checkpoint | If exceeded |
|---|---|---|
| Bulk / mechanical | Short pass; reclassify if still growing | Not mechanical — don’t just spend |
| Standard coding | One coherent PR-sized slice | Split or escalate model after a failed cheaper pass |
| Complex / craft / architecture | One full attempt at the justified model | Check the loop is productive before a 2nd expensive pass |
| UI / design **judgment** | Taste iteration burns fast | Get operator sign-off; don’t burn tokens guessing |
| Research | Open every cited URL | Conflict / SERP-only → fetch more primaries; never invent |
| Coordination / brain | Name the run shape up front | Decompose into child Agent dispatches |

## Effort before model jump

Prefer *raising effort on the current model* before *jumping models* when the gap is
reasoning depth, not raw capability.

**Decomposition:** bulk edit on `haiku`/`sonnet` + final review on a stronger model beats
one expensive model over the whole run.

## Anti-triggers

- Trivial one-liner — no routing ceremony; do it on whatever is already loaded.
- Research never goes to a coding-cheap model “because it’s cheaper” — cited retrieval is the bar.
- Latency can justify a costlier/faster model — cost is not the only axis.
- Never leave model choice implicit for auditable fleet/ship dispatches.

## Resumed context is a hidden token multiplier

Before resuming a long-running agent rather than starting a fresh one, read [references/RESUMED-CONTEXT.md](references/RESUMED-CONTEXT.md).

## Historical burn lesson (2026-07-26)

One day burned heavily with **no turn/scope caps**, serial near-duplicate lanes, and
session collisions — not because the “wrong tier name” was chosen. Lesson: explicit
model + scoped briefs + parallel independent dispatches + turn caps + incremental
commits.
