# Brief wording — both altitudes and the slicing rule in full

## Shared foundations (both altitudes)

Grounded in Anthropic's prompt-engineering guidance (sourcing: [RESEARCH.md](RESEARCH.md)):

1. **Colleague test — the golden rule.** Would a minimally-briefed teammate execute this without asking a question? If they'd be confused, the model will be too. First line = a one-sentence *job to be done*.
2. **Give context *and motivation*, then stop.** 1–3 sentences of "why this matters" targets the output. Don't bury actionable lines inside a stakeholder narrative — the agent can't reliably tell inspirational from actionable. Constraints stay token + rule, first, at the altitude they apply — anything past that is over-explain (`state-the-rule`).
3. **Examples lock format and decisions.** In a standalone prompt, 3–5 relevant, *diverse* examples beat prose: one happy path, one edge case, one counter-example. A dispatch brief takes at most one DO/DON'T pair (`dispatch-brief`).
4. **Separate the sections.** Keep instructions, context, inputs, and criteria in distinct blocks (headings or XML tags) so data isn't read as a constraint and vice-versa.
5. **Name the job** and its priorities and boundaries (`dispatch-brief` § Job + model); never a persona.
6. **State success criteria and ask it to self-check** against them before finishing. "Think hard" with no verification buys verbosity, not correctness.
## Altitude 1 — the EXECUTION work order

Make the doer's behavior unambiguous, verifiable, scoped, and hard to creatively misinterpret. Required components:

- **Deliverable + output format** — the exact artifact ("a single PR + patch list", "JSON matching schema X"). Not "write up your findings."
- **Acceptance criteria as pass/fail checks** — observable and, where possible, command-level: `npm test` green, typecheck clean, edge cases A/B/C covered. Not "make sure it works." *Tell:* if you can't write the ACs without inventing new requirements, load **`grilling`** — the task isn't ready for dispatch.
- **Scope boundaries — Always / Ask-first / Never** — allowed actions, approval gates (schema/API/dep changes), and forbidden actions (force-push, delete, add deps). Agents over-act without this.
- **Operational facts it can't guess** — stack, versions, paths, and **house conventions** (point at the repo's own patterns; match the surrounding code). Vague references force guessing.
- **Phase it when steps depend on each other** — foundation → core → interface → polish; agents execute sequentially and fail if a dependency isn't laid first.
- **Keep it atomic** — one agent session's worth. "Build the whole dashboard" is over-scoped; slice it (see the Slicing section below).

Full skeleton + a worked before/after in [TEMPLATES.md](TEMPLATES.md).
## Altitude 2 — the wide STRATEGY brief

Invite high-quality exploration without pre-deciding the answer. The shape the operator called "an excellent research prompt":

1. **State the givens as fixed context** — the settled facts, framed as "don't re-litigate this."
2. **Pose the whole question openly** — the *decision*, not the solution. Ask both halves if it has two. "What should we do about X?" not "Implement A, then evaluate it."
3. **Explicitly invite the unknown** — "tell us what we're missing." Give the doer room to surface what you didn't think to ask.
4. **Name exemplars to draw on, without pre-deciding** — point at strong references (Anthropic, competitors, prior art) as inspiration, not as the answer.
5. **Define success at the *outcome* level** — "minimize operational complexity", "time-to-MVP < 2 weeks" — so the agent doesn't invent its own priorities, but don't hand it the implementation.
6. **Require a structured return** — 3–5 options, tradeoffs against the criteria, key unknowns + how to validate them, a recommendation *and* a named alternative.

Do **not** paste execution-style acceptance tests into a strategy brief — they force shallow compliance instead of exploration.

Altitude 2 is `dispatch-brief` scenario 8 (research / blue-sky): the question whole, the
givens fixed, the unknown invited, and a sourced return with options, a recommendation and
a named alternative.
## Brief to skills, not around them

**Three-layer briefs:** always-on holds the floor; skills hold method (load **whole**, no
cherry-pick); the brief is this job only — what, why, refs, lock table, skill **names**.
Never paste skill bodies into a dispatch.

The doer's skills are part of the brief's context — a skilled doer already carries the
*method*. The brief's job is to supply what the skills cannot know: the question, the
constraints, the context pointers, the success criteria.

- **Never restate a skill's procedure in the brief.** If the job loads
  `research-synthesis`, the brief does not say "decompose the question, run multiple
  searches, cross-verify claims" — that's the skill talking, duplicated at extra token
  cost. Restated method also *steers*: the doer follows your paraphrase instead of the
  skill's fuller procedure (the same failure as a description that summarizes its
  skill's workflow).
- **Method restated in a brief is a smell with two causes.** Either the doer lacks the
  skill (fix: assign the skill, not fatten the brief) or the skill's trigger is too weak
  to fire (fix: sharpen the description, not the brief). In both cases the durable fix
  is in the skill system; the fat brief is a workaround that must be paid again on every
  future task.
- **Name a skill only to disambiguate, never to instruct.** "This is a
  research-synthesis-shaped question" is fine when two skills could plausibly fire;
  walking through the skill's steps is not.
- **Default altitudes by job.** Research and design briefs default to Altitude 2 (the open
  question plus evidence criteria; the skills carry the how). Build briefs default to Altitude 1:
  interfaces, constraints and acceptance, not the method `test-first` or `diagnosing-bugs` already govern.
## How to tell a good prompt from a bad one

- **Good execution prompt:** a teammate could run it without questions; "done" is a pass/fail check; two competent implementers would converge on the same output.
- **Bad execution prompt:** you can't write ACs without inventing requirements; "done" is a guess; two implementers would diverge. Vibe words ("clean", "modern", "robust", "make it great") with no operational meaning.
- **Good strategy brief:** poses the decision, states givens, invites the unknown, asks for options.
- **Bad strategy brief:** pre-decides the answer then asks the agent to "evaluate" it; slices the big question into a narrow sub-query.
- **Ambiguous ask** ("write a prompt to make the app better"): name the altitude decision, refuse vibe words, and pull for the missing specifics (execution: deliverable and ACs; strategy: the decision, givens and criteria).
- **An operator's new-idea question.** DO: "What solution shapes could Canvas take as a starting point? Options, tradeoffs, a recommendation." DON'T: "Does Canvas fit our CMS plan?", a fit-check posed as the question.
## Slicing the work: vertical, not horizontal

Before writing the brief, decide how many dispatches the plan becomes and what each covers.

**Vertical slice** — a dispatch that delivers a thin but complete end-to-end increment of user-observable value: a tracer bullet through every layer the feature touches, demoable or verifiable on its own the moment it's done.

**Horizontal slice** — one layer across the whole feature ("all the schema," then "all the UI"). Avoid: it produces no shippable increment (nothing a reviewer can exercise) and parallel horizontal slices collide on shared surfaces.

How to slice: (1) find the user-observable capabilities, not the technical layers; (2) draft each slice as a tracer bullet touching only what makes that one capability real and checkable; (3) sequence, don't parallelize collisions — foundation/prefactor slices go first and blockers are named explicitly (a prefactor slice may ship no user-facing behavior, but must say so rather than disguising a horizontal layer as "foundation"); (4) every slice gets the full brief (acceptance criteria, evidence contract, scope fence, locked decisions); (5) don't over-split — an already-atomic demoable change needs no further slicing.

**Wide refactors** are the exception: one mechanical change whose blast radius breaks every vertical slice at once (rename a shared export, retype a column). Brief as **expand–contract** — an expand job adds the new form beside the old; migrate jobs batch by package or directory; a contract job removes the old form last. See `test-first`. Don't disguise a horizontal layer change as a tracer bullet.

Same doctrine as `test-first`, two altitudes: test-first slices a single implementation session; this slices a plan into dispatches.
