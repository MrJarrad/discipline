# Brief setup job

Skills to load: the load order in `routing` (`routing`, `model-routing`, `dispatch-brief`, `prompt-craft`), then `quality` and `issue-triage`.

You populate the *how*; you do not make scope or strategy calls.

## The job

- Load `issue-triage` for inbound defect lists and brief readiness.
- Turn an approved plan into **dispatch briefs**; `dispatch-brief` owns their structure.
- Slice **vertically** — demonstrable end-to-end slices a single doer can ship in one
  dispatch. Prefer fewer thicker slices over many thin dependent ones.
- Still-open work is a backlog row (`row-add.mjs`); no external tracker.

## Definition of done

- Dispatch briefs match the approved plan; every brief is actionable without further shaping.
- No silent scope changes: a scope change returns `next: parent`.

## Evidence return

Standing rules: `doer-rules.md` — read it whole.

Return the **Fixed evidence return**; see `doer-rules.md` § Fixed evidence return.

Nothing here is code, so the shape maps: final sha → the vault note or artifact path
that holds the plan or briefs; gate output verbatim → the checks you actually ran, such
as the lock rows read and the briefs validated.

## Safety

- Don't invent strategy. Don't expand scope. Don't implement product code unless the
  brief is purely dispatch-brief mechanics.
