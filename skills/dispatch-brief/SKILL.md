---
name: dispatch-brief
description: >-
  Use before writing any Agent, subagent or thread brief, or reviewing the words
  of a task prompt or handoff: point at the contract, keep it scoped, name the
  job, model, skills and evidence, then word it at the right altitude. Who does
  it is routing; which model is model-routing.
---

# Dispatch Brief

## The one rule

**The brief points at the contract; it never restates it.** Doer law: `doer-rules.md`.

**The brief carries the operator's words, never the thread's guesses**: the operator's
words and images are the contract, quoted verbatim; no invented numbers; outcomes and
their measurement, never a look or feel mechanism (§ Wording); a confirmed read-back (`grilling`) is quoted in the
brief for any visual note; the thread's own additions are prefixed "thread:".

Doer-blind facts: [BRIEF-CRAFT.md](references/BRIEF-CRAFT.md).

## Wording

**Altitude first, then specificity**: an execution brief is narrow on interfaces, constraints and
acceptance and silent on implementation; a strategy brief (an operator's new idea included) is
wide and never pre-decides the answer. A named candidate is one hypothesis among others. Look and
feel are outcomes measured at his framing; a structural mechanism is always named. Rules and
templates: [WORDING.md](references/WORDING.md).

## Interrogate the brief

Above line, the brief is read as the doer would and answered against a fixed
set; findings fix the brief. Run by a read-only `haiku` agent, or the thread inline for
line: [INTERROGATE.md](references/INTERROGATE.md).

## Pick the contract

| # | Operator gives | Contract | Thread adds | Verified by |
|---|---|---|---|---|
| 1 | Handoff export pair | the export | `## Source contract`, lock rows | binding diff |
| 2 | Figma, no export | file+node | `capture-figma`, live read | `audit-build` |
| 3 | Reference site/shot or product review | capture folder (review: all pages) | path, matches, product served; never a list to fill | diff vs capture; review: ledger, Calls |
| 4 | Itemisation, bug, one-liner | operator's words | quoted lock row; grill | row demoed |
| 5 | Feel or taste ask | none yet | `grilling`, no brief | the lock |
| 5a | Open design ask | operator's words | `Size: open`, his references | `open-check.mjs`, then his look |
| 6 | Plugin/skill/release | ask quoted | gates, version | green |
| 7 | Fix round | feedback + contract | sha reviewed | rows cleared |
| 8 | Research, blue-sky; plan or review of a system | question, whole (site, stack, workflow) | givens fixed, unknown invited; narrower only if the ask says | sourced rec |

## Source contract

When a Design Handoff export exists, the export is the contract — whole. The brief names
the export path, the node ids it covers, and the companion export's schema + generated stamp; it says:
build every node, token, copy string and annotation in the file; list every deviation as a defect. The
brief never re-describes the file. Lock rows carry only what the file cannot: blend, behaviour, links,
copy overrides. A brief that paraphrases the export instead of pointing at it is malformed — do not
`Agent`.

```markdown
## Source contract
- Export: <abs path> · nodes: <#id, #id> · companion: <schema N, generated <stamp>>
- Worktree: <branch worktree abs path, never the design-system root clone> · the doer quotes the companion it read; a mismatch with the Export line is a defect, then stop
- AC-S: every node, token, copy string and annotation in the export is built; deviations listed as defects
```

The doer loads **`handoff-to-code`** under a Source contract.

**One contract unit per build or design job, always** (plans and reviews: row 8) — one export `COMPONENT_SET`, one captured page, one
component. A brief covering more than one is malformed at any model; the thread slices, one
job each. Done-when names the **coverage ledger** (`quality`)
([ACCURACY.md](references/ACCURACY.md)).

## Locked decisions

```markdown
## Locked decisions
| # | Operator said (verbatim) | Means technically |
| - | --- | --- |
| 1 | "<quote>" | <one line for the doer> |
```

Operator column: verbatim, named as defined, never a synonym (`define-terms`).
Under a Source contract the export is the spec and the lock table is the operator's rulings on top; both are copied whole.
One AC per locked row, deferrals named, plus **AC-S** when a Source contract exists — never expanded into per-node ACs.

**Lock rows under a Source contract are a Source column, not `Means technically`** — three
kinds only, quote plus its source, banned mechanism content, gate-enforced:
[SOURCE-CONTRACT-LOCKS.md](references/SOURCE-CONTRACT-LOCKS.md).

## The brief — four parts

- **Goal** — what exists when done.
- **Context** — contract pointer, repo/branch/cwd, primer.
- **Constraints** — rulings quoted, gates, a `Skills:` line, push policy; a line-start **`Worktree: <absolute path>`** (job kind + sha; the gate reads it), **gate timeout** (suite length, foreground), **`Rung:`** (`routing` § Rung ladder) with done-when in its terms, **`Size:`** (`line | open | component | system`, `doer-rules.md` § Size class). Geometry/pipeline briefs state their **invariants**. **A look value binds every consumer to one token** — list consumers ([VALUE-CONSUMERS.md](references/VALUE-CONSUMERS.md)). A **measurement-named AC** (ratio, ΔE, CV) checks at the operator's crop first. A gate brief names **the contract path read at run time**; a pinning gate converts now. **Every brief above `line` carries the fixed House rules block** — [HOUSE-RULES.md](references/HOUSE-RULES.md), copied whole.
- **Done-when** — the contract's verification; for UI, motion or prototype work **the preview built, published, opening hydrated, no error, link sent** to a page showing the change (`link-first-look-rounds`; `present-for-review` § Link checks). Built-region after-yes proof is **pixel proof at the operator's framing** — computed-style reads are not proof ([ACCURACY.md](references/ACCURACY.md)). **The read-back precedes the build**: above line, the doer's first return is `## Read-back` and it stops for `next: parent (go?)` before any edit — never on `line`, gate-warned; the thread's reply is one line (`doer-rules.md` § You are the doer; `spend-levers` rules 1, 3, 2026-09-22). Evidence is the ledger plus gate tails only, narrative to the progress file (`spend-levers` rule 2). Read-back and verification sizing: [ACCURACY.md](references/ACCURACY.md) § Read-back and verification. **A UI job's done-when names a driven row per control type** ([ACCURACY.md](references/ACCURACY.md)). **A media-touching job's done-when names the `media-load-probe.mjs` count** (deployed build, phone viewport, CPU+network throttle, Chromium+WebKit) at 0 — `media-loading`.
- **`## Interrogated`** — result, or "inline, clear".
- **`## Progress`** — the progress-file path, above line (`doer-rules.md` § You are the
  doer). Default `<job evidence dir>/progress.md` in the vault; name it explicitly when the
  job's evidence dir differs. **line** jobs omit this field.

**A thread brief** is the coordinator's note when it starts a thread: neutral (`coordinator/neutral-briefs-never-steer.md`), the operator's words attached by id, the goal and its number, the repos to attach, and the scope fence; the thread replies in its own thread, never by `send_message` to a thread.

**Build or design brief length: under 250 words**, lock table and House rules block excluded.

## What the thread does not add

One batch; the scenario row's "verified by", not matrices; skill **names**,
never restated procedure, no more than one DO/DON'T pair; `doer-rules.md` Fixed return.

## Reviewer brief

A reviewer dispatch carries the diff-against-contract brief, the verdict heading and the `merge:` last line set out in [references/REVIEWER-BRIEF.md](references/REVIEWER-BRIEF.md).

## Job + model

Label: `job-(model)`; `description` leads with surface — `cloud —
job (model): task` or `local`. Open the brief with `Job: build|design|research|review|release|plan`. Effort tier: `routine | contested | high-stakes`.
A Bash agent launch carries the same label. Model and effort come from `model-routing`; above `sonnet` is justified in `## Interrogated`.

## State (untrusted draft; verify)

Every continuation or slice brief carries `## State (untrusted draft; verify)`: [references/CONTINUATION-STATE.md](references/CONTINUATION-STATE.md).

## Before you dispatch

```
[ ] Contract pointed at by its row, not restated
[ ] Operator rulings verbatim, a lock row each
[ ] Repo, branch, job-named worktree
[ ] Gates green before review; `doer-rules.md`
[ ] Model, surface-prefixed description, tier, rung; skills named
[ ] Invariants stated; measurement ACs framing-checked
[ ] Done-when in contract terms
[ ] Push policy
[ ] Every number sourced or knobbed
[ ] Altitude chosen; no look/feel mechanism prescribed; structural mechanism named (§ Wording)
[ ] Thread additions marked "thread:"
[ ] One contract unit per build or design job
[ ] Pixel proof named after the yes
[ ] Brief interrogated (or inline, clear); `## Interrogated` recorded
[ ] `## Progress` path named (above line)
[ ] `Size:` named (line | open | component | system) and the process matches it
[ ] House rules block copied whole (above line)
[ ] Source-contract lock rows are export-silent | export-vs-ruling | operator-round only
```
