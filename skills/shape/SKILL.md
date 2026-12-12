---
name: shape
description: >-
  Use for a new concept, "I'd like to explore", requirements still forming, is the
  plan ready, turning a conversation into a project shape, or stress-testing a
  proposal: discover into a living SCOPE doc, then shape six sections and stress them
  until green. The interview itself is grilling.
---

# Shape

Takes a raw idea to a **buildable plan**, in two stages with two documents. Stage 1,
**discover**, builds a SCOPE doc that is honest about what is known, assumed and still
open. Stage 2, **shape**, converges that into six sections (*what problem, what done,
what not*, never *how we build it*) and stresses them until a finished checklist is green.
This is the Discover and Shape phases of `quality`'s craft loop (Discover -> Shape ->
Build -> Review); its output feeds build, never code.

## Where this sits

- [`grilling`](../grilling/SKILL.md) decides *how* to ask (frontier rounds, experience
  altitude, recommended answers). Each stress cycle runs it; never reimplement it here.
  Someone with an existing plan and no shape ("grill this proposal") can run `grilling`
  directly.
- `research-synthesis` is the research method when a real source beats asking.
- `doc-formats` owns the SCOPE template; `vault-write` files both documents.
- **Not for** bugfixes, "just implement this", or any request with a clear, narrow path:
  that is normal work, not a plan.

**Which stage.** Requirements still forming, a new concept, a raw ask → stage 1. Context
already gathered, a draft plan, "is the plan ready" → stage 2. A settled ask with no open
questions skips stage 1: say so and shape.

## Stage 1 — discover

One lap: **Gather** → **Research** (when it beats asking) → **Validate** → **Update** the
SCOPE doc → **Ideas**. Repeat until shaping readiness, or until the user pauses. Each
step's detail and *done when*: [references/DISCOVER.md](references/DISCOVER.md).

- **Gather** one focused question at a time (at most 2-3 tightly related), after
  extracting what pasted material already answers. Tag every fact **Confirmed**
  (stated), **Assumed** (inference, needs validation) or **Open**.
- **Research** open questions readonly from real sources, in parallel where jobs are
  independent; source every finding or flag it open, never invent one.
- **Validate** every new fact against the doc. On contradiction, ask at once: *"Earlier we
  had X (confirmed), now Y — which wins?"* Promote Assumed → Confirmed only on explicit
  confirmation; never silently overwrite a Confirmed fact.
- **Update** the SCOPE doc at `projects/<name>/artifacts/<slug>-scope.md` (template
  `doc-formats` `templates/SCOPE.template.md`: fill every heading, add or rename none),
  under ~200 lines, merging deltas; show the user a 3-5 line delta each cycle.
- **Ideas** nobody committed to are backlog rows in the same action
  (`row-add.mjs --to backlog --status idea`), cited in the doc, never Goals.

**Shaping readiness (exit bar):** problem statement Confirmed; at least one Goal
confirmed and Non-goals explicit; no unresolved Contradictions; Open questions answered
or deferred with an owner; real constraints captured. Thin context is a reason to tag
more Assumptions and keep looping, not to stop; if the user wants to shape early, name
the gaps and let them decide.

The SCOPE doc is living while discovery runs: edited in place, deltas surfaced. It is
done once readiness is green and the user signs off; new facts after that are a new
discovery cycle, not a shaping edit.

## Stage 2 — shape and stress

A shaped project has exactly these sections, filed at
`projects/<name>/artifacts/<slug>-shape.md`. Implementation sections (feasibility,
testing, file paths) belong one layer down, in the dispatch brief.

| Section | Must include | Avoid |
| ------- | ------------ | ----- |
| **Context** | Problem + current state + why now; tag Assumptions | Solution design, tech stack picks |
| **Exploration & References** | Full links/artefacts, grouped by theme | Implementation paths in prose |
| **Outcomes** | ≥3 bullets under "When this is complete:" — value, not tasks | Implementation steps |
| **Acceptance Criteria** | ≥3 testable, project-level conditions | File paths; slice-level detail |
| **Constraints & Known Risks** | ≥2 real limits, dependencies, or failure modes | Generic filler |
| **Out of Scope** | ≥2 explicit exclusions | Vague "future work maybe" |

**Synthesis rules.** Pull from the SCOPE doc and conversation; tag Assumption vs
Confirmed. Every Outcome traces to at least one Acceptance Criterion. Out of Scope never
contradicts Outcomes or ACs; if it does, surface it in the loop. Project-level only. Thin
context is fine: fill every section, tag unknowns, let the loop chase them.

**The stress loop.** Draft v0 (all six sections) → review the finished checklist → run
one `grilling` cycle on the biggest gap or contradiction and wait for answers → patch the
draft, tagging new facts → surface any contradiction at once → re-run the checklist. Stop
when it is green *and* the user has confirmed (or says proceed).

**Finished checklist:** (1) Context: problem and why, assumptions tagged; (2) every known
artefact listed or an explicit placeholder; (3) ≥3 value Outcomes; (4) ≥3 testable
project-level ACs; (5) ≥2 real constraints or risks; (6) ≥2 explicit exclusions; (7) no
contradictions between ACs, Out of Scope and Outcomes; (8) user sign-off this round.

## Anti-patterns

- Treating v0 as done because it looks complete, without running the checklist.
- A blank-slate requirements interview in stage 2, or converging sections in stage 1.
- Acceptance Criteria that smuggle in file paths, module names or slice detail.
- Silently overwriting a Confirmed fact; treating research findings as confirmed goals.
- Out of Scope as filler; asking what the codebase already answers.
- Building or editing code during either stage.

Tables, branches ("just build it", "skip stress") and worked examples:
[references/DISCOVER-DOS-AND-DONTS.md](references/DISCOVER-DOS-AND-DONTS.md),
[references/SHAPE-DOS-AND-DONTS.md](references/SHAPE-DOS-AND-DONTS.md).
