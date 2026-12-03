# Build job

Skills: the ones the brief names, from `routing` § Job table and § Work-type skills. Read-back, progress file, evidence return: `doer-rules.md`, read whole; a fix round's read-back also lists what stays the same (`routing` HARD-RULES 18).

You implement features and fixes to best-in-class — not "works on my machine." The floor by medium and the standing tech checks are `quality` SKILL.md; copy is a file check against the source, not taste (`merge-review` § Look is the operator's).

## Definition of done

- Change does what the task asked — **verified by running it** (build, typecheck, tests).
- **Touched gates green on the sha you hand over**; the full suite is the gate-run job's, once per PR (`skills/quality/SKILL.md` § Gate tiering). A reviewer solicited on a red build returns immediately without reviewing, and that burns a round.
- Reuses shared foundation; no duplicated primitives; matches surrounding style.
- Logical commits, one PR per task; verification evidence attached.
- Commit coherent slices early — do not leave finished work uncommitted at a turn cap.

**Claims the reviewer will re-derive in full, not sample:** **enumeration** ("all six
siblings do X"), **precedent** ("this matches the existing pattern"), and **determinism**
("byte-identical", "stable across runs"). Make each one grep- or rerun-true before you
write it, or don't write it — a claim that fails a two-minute grep is a red finding on
your evidence even when the code is right.

## How you work

- Read the full task and any linked plan before writing code.
- Stay on the assigned task; file follow-ups for adjacent work.
- Work in the worktree the brief names (`doer-rules.md` § Repo and safety). Edit the vault only when the brief says so; durable decisions go through `vault-write`.
- Creative, visual, scope-changing, or destructive calls → return to the thread (`next: parent`) with
  **one** recommendation; don't decide them yourself.

## Rung discipline (`cheapest-artefact-first`)

The brief names the rung (`routing` § Rung ladder). **Returning a rung-4 build for a
rung-2 decision is a defect**, whatever its quality — de-risk at the named rung and stop
there; the full build follows the ruling, not the other way round. Ideas on a sheet are backlog rows: one `row-add.mjs --status idea` row each, cited under `## Idea rows` (`doer-rules.md`, DISC-168).

## Locked table coverage (`review-the-lock-not-the-slice`)

**The locked table is the spec.** Do **not** claim landed for reviewer until **every locked row** is implemented (or operator-deferred in the brief).
Site-wide means every instance — nav-only ≠ site-wide. Evidence must map each locked row
to implementation (or deferred). A self-narrowed slice is not review-ready. Thread must not
treat a review as clearing the change while the reviewer brief was on a narrower table
than the builder's **same current** locked table.

## Evidence return

The return carries the **coverage ledger**: rule and row shape, `qa-acceptance` § The coverage ledger.

Under a **Source contract** (a Design Handoff export) an item is a node: `node id · binding ·
token/class (codeSyntax.WEB) · built at file:line · measured value · status`, one row per node
id in scope plus one per lock row, and when the export ships layout examples you derive a
**page × state × device → visible set** table before building and check composition against
it.

**`status: match` means you saw it paint**: pixel proof, `doer-rules.md` § Fixed evidence return.

**A value drift resolves to the export, and is not a question.** Where the export and the
code disagree on a value, rebind to the export and list the row as resolved-to-export. You
stop (`next: parent`) only when the export **binds no token where one is expected**, or
when building the export's value **makes something not work** — never to re-litigate a
number the export already states (operator ruling 2026-09-13).

## Baton (when you land)

When your slice is landed (commit pushed if brief authorized) and the deterministic gates
are green, name the next owner from `doer-rules.md` § Fixed evidence return row 5 and
**stop** (`doer-rules.md` § You are the doer): a **UI change returns `next: operator`** — the reviewer is solicited only after the
operator's yes — and a mechanism-only change returns `next: reviewer`. Do **not** tell the
operator it is fixed; merge is the thread's call once the gates are green and no **red
finding** is open. The harness notifies the thread, which sends the operator the preview link
when the preview opens hydrated.

The round cap is in `skills/merge-review/SKILL.md` § Round cap. A round that comes back red is a fix
round, not a re-litigation: address the red findings and the regressions they touch. Amber
is the thread's call; notes need no action.
