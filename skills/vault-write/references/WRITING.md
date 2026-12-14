# vault-write — how to write, and the typed kinds in full

SKILL.md keeps the placement decision, the frontmatter law and the gate; this file is the full writing guidance, every typed kind within a thing, graph wiring, naming, the canonical schema and typed references.

## Step 2 — what kind, within that thing

Once you know which project (or fleet), pick the aspect subfolder. Each answers a
different question about the note's origin — the same decision test as before, now
routing to a subfolder instead of a type-named top-level folder:

| Aspect | Crisp definition | Project folder | Fleet folder |
|---|---|---|---|
| Hub | The project's standing index — one per project | `<name>.md` (file, not folder) | — |
| Primer | Architecture map / file inventory / invariants for a repeated workstream, written as a dispatch **first read** | `primers/` | — |
| Decision | A call that was made — what we chose, by whom, its lineage | `decisions/` | `fleet/rulings/` if the call binds every project, not just this one |
| Audit | A build verified against a source of truth — findings, defect lists, measured evidence | `audits/` | — |
| Artifact | A thing we made with versions/supersession — maps, specs, design systems, reports, plans | `artifacts/` | — |
| Lesson | Distilled operational knowledge learned once, reusable anywhere | (rare inside a project; prefer fleet) | `fleet/lessons/` |
| Reference | Points outward at material we did not author | `~/JHD/vault/references/` (never project-scoped) | `~/JHD/vault/references/` |

**Decision test — run top-down, take the first that fits, THEN place by the table above:**

> - **Did we make it?** → `artifact` (or `audit` if it's specifically a build-vs-source
>   verification)
> - **Did we decide it?** → `decision` (project-scoped) or `fleet/rulings/`
>   (cross-project)
> - **Did we learn it?** → `fleet/lessons/` (a project-specific "decision" that's really
>   a lesson still routes here — lessons are fleet-wide by nature)
> - **Is it a standing repeated-workstream knowledge base for a dispatch to read
>   first?** → `primers/`
> - **Are we pointing at someone else's thing?** → `~/JHD/vault/references/`

**A ruling vs a project decision:** the operator approving *this specific button's
color* is a `projects/<name>/decisions/` record. The operator approving *a rule every
future project follows* (like this doctrine itself) is a `fleet/rulings/` record —
worked example: `fleet/rulings/token-rulings.md`.

**The trap:** a map/spec/report **we produced** *describes* something, so it reads like
documentation and is easy to mis-file as a `reference`. It is not — we made it, so it's
an `artifact`. `reference` is only for material whose author is *not us* (and it must
carry a `sources:` list — required, not optional).

**Second trap — authored collection masquerading as prose:** a hand-authored list of
references/sources that should instead be individual typed reference records + a
derived view. Rule: *references are records, collections are derived, curation is
metadata.* Curation intent (`pinned`/`weight`/tags) belongs on each individual reference
record, filed in `references/` — never as authored body prose inside a project artifact.

---
## How to write

### A reference keeps its link — `refs:`

A reference the operator gives (a URL, a Figma link, a file) is stored **verbatim with the decision it informs**: the full URL with its query and `node-id`, a file as its vault path once intake has filed it. It goes in that decision's or ruling's `refs:` frontmatter, one entry each, link first, then what it informs:

```yaml
refs:
  - "https://www.reactbits.dev/text-animations/count-up — the 88 count (lock row 3)"
```

**Every record that restates the decision carries the same link**: a rulings summary of lock rows, a ruling, a brief, a handover. A name alone ("the Counter effect") is not a reference; a later thread has to guess the page, which is how Portfolio guessed the Time Circuits count (ruling `2026-12-14-references-keep-their-link`). A note no operator reference informs, but that uses the word, says `refs: none`.

The vault's pre-commit runs `scripts/vault-refs-lint.mjs`: it refuses a decision or ruling that drops a reference link held by evidence it cites, a `refs:` entry that is a name, and a new decision or ruling that names a reference with no link beside it.

### Frontmatter — placement is the aspect folder, not a `type:` field

Under thing-then-aspect, the folder position (`projects/<name>/decisions/`,
`fleet/lessons/`, `references/`, …) already carries the classification that a flat
`type:` field used to encode — don't re-derive it in frontmatter. Where frontmatter is
used (references always carry it; fleet/lessons and project artifacts often do; project
decisions and hub prose are frequently plain markdown with no frontmatter block — both
are observed in the live vault), keep it minimal and match the nearest sibling file in
the same aspect folder rather than inventing a schema:

```yaml
---
name: <slug>
description: "<one line — what this record is and when to reach for it>"
created: YYYY-MM-DD
status: current       # draft | current | superseded
tags: []
---
```

**`fleet/lessons/` and `fleet/rulings/` carry one more mandatory key: `encoded:`** — the
plugin version that shipped the rule, or `pre-1.73.0` \| `queued` \| `skipped(<reason>)` \| `merged(<file>)` (file must exist; optional `retires: <lesson>, <ruling>`, each must exist).
A lesson nobody encoded is a lesson nobody follows; `hooks/scripts/lesson-ledger.mjs` lints
the field and the commit gate — on by default, `DISCIPLINE_LEDGER_GATE=0` to opt out —
refuses a release bump while any `queued` remains. Index files
are exempt: a file whose stem equals its folder (`fleet/lessons/lessons.md`) or its `fleet-`
form (`fleet/lessons/fleet-lessons.md`), plus any file whose frontmatter carries `kind: index`.

```yaml
encoded: 1.73.0       # | pre-1.73.0 | queued | skipped(hoverboard-rig-specific)
```

**Rulings dated 2026-11-28 or later also carry `scope:`** (`behaviour-all-projects` | `behaviour-one-project` | `state`).
`behaviour-all-projects` means the rule changes how agents act in every project: `lesson-ledger.mjs` fails it while
`encoded:` is `queued` or `skipped(...)`, and without `target: <plugin file>[:<line>]` (`;` for several; each must exist
in the plugin tree; `project-instructions` is also accepted for a rule the repo-less project-chat coordinator needs). Discipline loads in every thread; the vault does not. A rule the project-chat coordinator needs
lands in the `routing` skill (`routing`, "Where a coordinator rule lives"). Such a ruling is not held for the batch of five.

```yaml
scope: behaviour-all-projects
target: skills/routing/references/HARD-RULES.md:101
```

`reference` records are the one place frontmatter stays mandatory and richer — see
**References are a typed write too**, below.

### Write model

**Author with the Write tool** (thing-then-aspect, graph wired in the same action). Do not hand-edit via `git apply` or dump a note at the vault root.

**Land it.** A durable vault write is one coherent git slice: commit, open the PR, and merge it by SKILL.md § Banked means on vault main. Notes are never left uncommitted.

Do not mix vault files and product-repo files in the same commit.

### Shared files and parallel agents — re-read live, edit narrow (2026-08-05)

Most vault writes are a new file with no contention. A handful of files are
shared indexes that more than one parallel agent may touch in the same
window — a project hub, `references/reference-database.md`, or any file two
dispatches from the same thread might both append to. Per
`concurrent-agents-worktree-isolation`, parallel agents already work in
separate worktrees for exactly this class of race; a shared vault file is the
same race one level up; the fix is the same shape, applied at the file level:

1. **Re-read the file immediately before writing, not earlier in the turn.**
   A read taken at the start of a long tool sequence is stale by the time you
   write — another agent may have appended in between.
2. **Prefer the narrowest edit that adds your entry** (`Edit`, anchored to a
   specific line or section) over a full-file `Write` rewrite built from a
   remembered snapshot — a whole-file rewrite from a stale snapshot silently
   discards whatever a concurrent write added in between, with no error on
   either side.
3. **If a full rewrite is unavoidable** (e.g. resequencing), diff the fresh
   read against your snapshot first and carry forward any entries that
   appeared since — never write back a version older than what's on disk.

**Backlog and queue rows are edited through thread-end/row tooling or by column index, never by `rstrip(' |')` plus append** — that writes the note into the Status column and fails `list-drift-check` (s73: two rows).

### Supersede sequence

Recall defaults to `status: current` — only non-superseded records surface unless history is explicitly requested.

When replacing an older note, follow this exact sequence:

1. Mark the **old note** frontmatter only: `status: superseded` + `superseded_by: "[[new-slug]]"`
2. Create the **new note** with `status: current` + `supersedes: "[[old-slug]]"` in its frontmatter
3. **Never edit the old note body** — only frontmatter status + link are permitted to change

**History files keep what was true then** (s66: a helper was told to "correct" node 834:4378 in history files; it was real at the time, and was reverted). A new id or link goes only into current-pointer files (`references/`, `projects/<p>/site/`). DO: update the site file. DON'T: rewrite a dated evidence note.

### Vault PR order

- **Never reset a branch while one of its PRs is open**: merge the PR first (s63: a shallow clone hit "unrelated histories", and a reset to origin/main left the branch diverged from its PR).
- **While a reviewed vault PR is open, new notes go on a branch that touches none of its files, or wait for its merge** (s68: #918 and #919 merged under #917, costing two conflict rounds and a third review). DO: a fresh branch from main for unrelated notes. DON'T: merge a second PR into files a reviewed PR changes.
- **Flip a list row with `thread-end.mjs --backlog`, and run `list-drift-check.mjs` locally before pushing** (s70: three failures from hand edits). The grammar is `STATUS` in that script: `done` carries a `(repo #N sha)` pair; a row that needed no change is `moot (…)`, never `done (no change needed)`; done rows move to `## Done archive`. DO: `thread-end.mjs --backlog`. DON'T: type a status by hand and push. A hand flip moves the row to `## Done archive` in the same edit, then `list-drift-check.mjs --new-vs` before the push (s75: a row flipped to done and left under `## Open` failed `list-drift-check`). After any hand edit to a list, grep the new text back with `queue-write-check.mjs` before committing, and describe only what the check shows (s75: a `sed` anchored `^…$` matched nothing inside a table cell and the commit message said the row was flipped).

### Hub files — link into them in the same write

Project hubs are `projects/<name>/<name>.md` (e.g. `projects/portfolio/portfolio.md`).
Fleet rulings use `fleet/rulings/fleet-rulings.md` (and the token essay [[token-rulings]]).
References use `references/reference-database.md`.

When you add a decision / audit / artifact / primer / ruling worth finding later, **add its
`[[link]]` under the relevant hub section in the same action**. Never delete or reorder
existing hub entries while adding yours. An unlinked note is not a finished write.

**A new note and its hub backlink are one atomic action** (operator ruling, straggler
notes found in the live graph 2026-08-25). The same turn that `Write`s a note MUST also
`Edit` the owning hub (or tray/index) to link it in. A `Hubs:` frontmatter/lead line
**inside the note, pointing at the hub, does not satisfy this** — that link points the
wrong direction; only an inbound link **from** the hub kills a straggler.

**The filename is the link key** (live-failure correction, 2026-08-25: hub backlinks
written as `[[frontmatter-name]]` against date-prefixed filenames stayed broken —
Obsidian resolves `[[wikilinks]]` by **filename**, or a declared `aliases:` entry, never
by frontmatter `name:`). The hub backlink MUST use the target's actual filename stem —
`[[2026-08-25-foo]]`, or `[[2026-08-25-foo|foo]]` for a readable display text — never the
frontmatter `name:`. The writer verifies resolution in the same action: the `[[stem]]`
written into the hub must exactly match an existing file's basename (or a declared alias).
Evidence of a vault write names **both** files touched — the note and the hub it was wired
into.

**Imported archival bundles are payload, not notes:** a salvaged historical doc tree gets a
`.vault-bundle` marker file in its own folder in the same action it's imported — the
bundle's parent note/README carries the hub link, not each individual file inside it.

**Banking payload files is wired, not just placed** (vault ruling 2026-08-25, wired-for-real
law): banking a folder of payload — captures, reference assets, spec artifacts — includes
generating or updating that folder's `<folder>-manifest.md` with path-qualified links to
every file in the same action; an attachment nothing points at is a straggler same as an
unlinked note.

**A new evidence-folder README is born with `kind: evidence` and `up: "[[<owner>]]"`** (the
note that lists the folder, e.g. its manifest or job note) in the same action; the vault's
`coordinator/intake-discipline.md` rule 1 carries the full text.

---
## Create properly — graph wiring is the write (ruling 2026-08-03)

Nothing may land as an orphan, WEAK note, or hub-gap straggler. **Close-out is a check, not a
cleanup pass** — if a note needs hub-linking at close-out, the write already failed.

A pre-commit hook (`vault/scripts/githooks/pre-commit`) blocks bad graphs. That is a
backstop. Your job is to wire the note in the same action that creates it:

1. **Inbound link in the same write** — from the owning project hub, `fleet/rulings/fleet-rulings.md`,
   or `references/reference-database.md` as appropriate. Not a follow-up todo.
2. **Outbound `[[links]]` to lineage** — what this note builds on, supersedes, or was prompted by.
3. **Family hub coverage** — project decisions must appear on the project hub; fleet rulings
   on `fleet/rulings/fleet-rulings.md`; references as a row on `references/reference-database.md`.
4. **Verify before declaring done** from vault root:
   - `node scripts/vault-lint.mjs` — DANGLING / ORPHANS / HUB GAPS all 0
   - `python3 scripts/vault-lint.py` — BROKEN / AMBIGUOUS / ORPHANS / **WEAK** / **GENERIC** all 0

If either command is non-zero, fix the graph and re-run. Do not bank the note as done.

**Reference entries:** add the row to `references/reference-database.md` in the same write (see
`fleet/rulings/reference-database-schema.md`) — an unindexed reference is unfindable even
if it isn't a graph orphan.
## Naming convention

Ruling: `fleet/rulings/unique-note-names.md`. The filename stem **is** the search and
graph label.

```
<topic-slug>.md                 # general notes
<task-slug>-<topic-slug>.md     # task-scoped notes
<name>-handover.md              # project last-left
<what>-report.md                # artifact reports
<site>-analysis.md              # reference site analysis
<capture-slug>-read.md          # Figma capture reads
```

Use lowercase kebab-case. **Forbidden stems** (lint fails): `_index`, `index`,
`HANDOVER`, `REPORT`, `analysis`, `README`, `READ`, `hub`, `MEMORY`, `notes`,
`untitled`. Never create a second file that shares a stem with an existing note.

---
## Canonical schema reference

`~/JHD/vault/AGENTS.md` (schema rev-6, thing-then-aspect) is the current canonical
statement of this shape — point there first. The ruling that established it:
`~/JHD/vault/coordinator/thing-then-aspect-organization-2026-08-02.md`.

The sharp do/don't edges of this procedure live in [DOS-AND-DONTS.md](DOS-AND-DONTS.md).
## References are a typed write too

References (`~/JHD/vault/references/`) are a durable cross-project database, not project notes — never archive a capture when a project retires. Every reference written gets the database frontmatter (see `fleet/rulings/reference-database-schema.md`):

- `projects: [portfolio, ...]` — every project it informs; append projects as they adopt it, never overwrite.
- `good_for: [layout, motion, markup, visual, typography, components, transitions, style-board, code]` — what you'd consult it for.
- `type: website | style-board | screenshot | code`

Three capture sources, one schema:
- **Site captures** — produced by capture-website into `references/<name>/` + a `<name>.md` entry.
- **Operator screenshots** — when the operator provides a screenshot as a reference, file the image under `references/assets/<name>/` and write a `<name>.md` entry (`type: screenshot`, `source: operator`) describing what it shows and why it was kept; a screenshot with no entry is unfindable.
- **Code** — when actual code is the reference (a snippet, a component, a technique from another repo), save the code file(s) under `references/assets/<name>/` and write a `<name>.md` entry (`type: code`, `good_for: [code, ...]`) noting origin, license if external, and what to imitate — the entry explains, the file is the ground truth.

Regenerate `references/reference-database.md` after any reference write.

## Row numbers

**A new queue or backlog row gets its number from the tool, never from your head** (backlog DISC-167): `node <plugin>/hooks/scripts/row-add.mjs --vault <vault> --prefix <PFX> --to backlog|queue --text "…" [--kind look|decision|go|info and --searched "…" on a queue row]` prints the new ID (`PF-682`). It numbers above every ID in that project's queue and backlog, local and origin/main, under a lock, and refuses a duplicate. Do not type a new `<PREFIX>-<n>`, and do not edit a `Next free number` line by hand; `thread-end.mjs --backlog-add` allocates the same way. `list-drift-check` fails any ID found twice across the two files. It also refuses a row that resembles an open one (shared content words) and names the rows: fold it in with `--merge-into <ID>` (dated, into that row's last cell, no new number) or add it with `--distinct` (DISC-189).

**An idea is a backlog row in the same action** (DISC-168): the operator's idea (his words verbatim) or one on an evidence idea sheet gets its own row, `row-add.mjs --to backlog --status idea --text "…"`; it stays an idea until his go (`status-board` § Ideas and promotion). The sheet cites each ID under `## Idea rows`; `list-drift-check.mjs` fails `idea-unrowed` otherwise.

**On a row-number collision, the branch that merges second renumbers**, after pulling the other branch's merge from main; the thread never renumbers to dodge one (s67: thread and helper renumbered the same rows at once, vault #888 and #890).

**A numbered ruling in a decisions log (`G18`) is grepped for its number in that file before banking; a used number takes the next free one** (`2026-10-17-cloud-subagents-figma-and-link-first` item 5: G18 was reused once in one session).

**`hooks/bin/vault-push-gate.mjs` runs that check for you at `git push`** (DISC-475): from a vault clone, on any branch but main, it fetches origin/main and denies the push when the branch adds a failing finding over it (a stale `Next free number`, a duplicate ID, a done row left under Open), naming each finding, so the merge gate is never the first place one shows. Fix on the branch (merge origin/main first when another PR moved the lists), commit, push again, then ask for the review.

**Run `list-drift-check.mjs` locally before every vault push that touches a list** (s77): status cells come from the fixed set, and a done row leaves `## Open` in the same edit. DO: run it, fix, then push. DON'T: push a hand-written status or a done row left under Open (three failures in s77). **Before a vault merge** (no Actions run it, `2026-11-26-no-pr-triggered-actions`), run `node <plugin>/hooks/scripts/list-drift-check.mjs --vault <worktree at the PR head> --new-vs <worktree of a fresh origin/main>` with every path written out (no shell variable), in the foreground, with nothing piped or run after it and no `--fix` (a leading `cd` is fine), on a clean tree at the pinned head: `merge-review-gate.mjs` reads its stamp line, refuses the merge without a clean one, and names any run that did not count and why.
