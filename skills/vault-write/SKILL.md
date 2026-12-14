---
name: vault-write
description: >-
  Use when starting a task or mid-work to check the vault for earlier decisions,
  lessons or references before deriving an answer again, or writing a note, decision,
  ruling, lesson, reference, process log or project hub to it, or filing what the
  operator uploaded or pasted.
---

# Vault Write

**Trigger:** Use when reading the vault before deriving an answer, or writing any note, process log, or reference to `~/JHD/vault`.

**Anti-trigger:** any read or write outside the vault working tree.

## Working tree

The vault working tree is the vault worktree the thread was given (cloud clone `/home/user/jhd-vault`, Mac `~/JHD/vault/main`), never the root clone. All `~/JHD/vault/...` paths below mean **inside that worktree**.

## Banked means on vault main

**A vault write is banked only when `origin/main` contains it** — `git merge-base --is-ancestor <sha> origin/main` exits 0; until then it is local, whatever the push printed.

- **Push the thread's branch, then merge it to main by PR** before anything else reads it (a Mac job, another thread, a handover). Pure records merge themselves; text agents follow needs an independent reviewer's `merge: yes` (routing HARD-RULES 6).
- **Last step, once it is on vault main: run `scripts/vault-mirror-targets.sh <merge-sha>~1 <merge-sha> <your project>` and do only what it prints** (the vault's `coordinator/vault-mirror-refresh.md`): refresh your own project's mirror yourself, and start only the tasks it lists.
- **GitHub 500 on push is transient:** back off 2/4/8/16 s, retry later, keep the commits local and never call them banked meanwhile.
- **A lease-guarded history rewrite needs a total push freeze** — thread saves and the Mac runner's own claim/done commits included — from preflight to DONE; run it outside the queue (operator Terminal or a `JOB=`-aware detached launch).

## Reading — check before you derive

Before a project decision, check `projects/<name>/decisions/`; before a call binding every project, `fleet/rulings/`; before re-learning a technique, `fleet/lessons/`; before re-capturing a source, `references/`; before telling the operator something was not done or not kept (a link, a file), grep the whole vault, `evidence/` included. A hit replaces re-deriving; a miss means write the record after. Recalled notes are point-in-time: verify paths, flags and status against reality. Entry points and detail: [RECALL.md](references/RECALL.md).

---

## Thing-then-aspect — the organizing principle (ruling 2026-08-02)

Every placement decision answers two questions, in this order: **WHICH THING** (which
project, or the fleet/estate if cross-project), **then WHAT KIND** of knowledge about it
(hub, primer, decision, audit, artifact, reference, ruling, lesson). See `~/JHD/vault/coordinator/thing-then-aspect-organization-2026-08-02.md`
for the ruling. Never type-first folders (a flat `memories/` or `decisions/` split).

## Step 1 — which thing

- **Scoped to one project** (portfolio, discipline, capture-app, capture-figma, flux-legacy, …) →
  `~/JHD/vault/projects/<name>/`.
- **True cross-project doctrine or a reusable lesson** (a ruling that binds every
  project, a technical lesson learned once and reusable everywhere) →
  `~/JHD/vault/fleet/`.
- **The coordinator's own operating state** (cockpit `coordinator/cockpit.md`,
  CONTRACT, standing process notes) → `~/JHD/vault/coordinator/`. Surgical-patch the
  cockpit; do not dump a project diary there. Project last-left lives at
  `projects/<name>/<name>-handover.md` (replaced). Rulings: handover-trays,
  unique-note-names.
- **Material we did not author** (a captured site, a screenshot, external code to
  imitate) → `~/JHD/vault/references/` — this one folder stays type-first because a
  reference is never "about" one project; it's a durable cross-project database (see
  `fleet/rulings/reference-database-schema.md`).
- **Machine setup, repo-docs mirrors, the estate map** → `~/JHD/vault/estate/`.

A project with no folder yet gets one in this write (**New-project trio** below).

## New-project trio — created together, same action

A project doesn't exist in the vault until all three of these land in the same write:

1. **`projects/<name>/` folder shape** — hub `projects/<name>/<name>.md` +
   `<name>-handover.md` (last-left, replaced) + empty-until-needed `primers/`,
   `decisions/`, `audits/`, `artifacts/` subfolders.
2. **An `[[estate-map]]` row** — `~/JHD/vault/estate/estate-map.md`, the project's
   repo, git remote, and where its knowledge lives.
3. **A repo-docs mirror** — `~/JHD/vault/estate/repo-docs/{plugins|repos}/<name>/`,
   mirroring the repo's own README/HANDOVER surface.

A folder without the estate-map row and repo-docs mirror is unanchored (the
`UNANCHORED` markers in `estate/estate-map.md`).

---

## Step 2 — what kind, within that thing

Inside the thing, the write is one of the typed kinds — **hub, primer, decision, audit,
artifact, lesson, reference** (a decision that binds every project is a ruling). Pick the kind before writing a line; the kind
fixes the folder, the filename shape and the frontmatter. Every kind, with its folder,
schema and worked example: [WRITING.md](references/WRITING.md).

## How to write

Frontmatter is minimal by default — the record's own keys, nothing decorative.

**`fleet/lessons/` and `fleet/rulings/` carry one more mandatory key: `encoded:`** — the
plugin version that shipped the rule, or `pre-1.73.0` \| `queued` \| `skipped(<reason>)`.
`hooks/scripts/lesson-ledger.mjs` lints the field and the commit gate refuses a release bump while any `queued` remains
(index exemption: [WRITING.md](references/WRITING.md)).

**A ruling also carries `scope:`** — ask which: `behaviour-all-projects` (changes how agents act
in every project), `behaviour-one-project` or `state`. The first is never `queued` or `skipped`
and names its plugin file as `target:` (the ledger fails it; [WRITING.md](references/WRITING.md)).

```yaml
encoded: 1.73.0       # | pre-1.73.0 | queued | skipped(hoverboard-rig-specific)
```

`reference` records are the one place frontmatter stays mandatory and richer.

The write model, the per-kind templates, prose guidance and worked examples:
[WRITING.md](references/WRITING.md).

## Operator words and pasted images

Records of operator words are verbatim and complete (a reviewer once flagged a truncated quote's
complete original as fabricated). So are his references: every record of a decision carries
the URL, Figma link or file behind it whole, never a name (`refs:`, [WRITING.md](references/WRITING.md)). A pasted image may not reach the thread's disk:
match it to its file (view it, or compare timestamps against the message) before banking; if no
file exists, file a description and say so — never the newest file in `images/`. **An operator image goes to its own reviewed PR, or to R2 vault-media, the same turn** (s69: refused from a records PR, left unbanked).

## Create properly — graph wiring is the write

A note nobody can reach is not written. The write includes its graph wiring: the hub link
in, the links out, and the index entry — done in the **same action** as the file, never as
a follow-up (ruling 2026-08-03). Naming convention, the canonical schema, and the rules for
typed `reference` records: [WRITING.md](references/WRITING.md).

Read [DOS-AND-DONTS.md](references/DOS-AND-DONTS.md) when applying this skill.

## Queue writes verify the row landed

**A new queue or backlog row gets its number from `row-add.mjs`, never typed** (DISC-167; detail, and ideas as rows, in `references/WRITING.md` § Row numbers).

**A queue row named in chat is written to the file in the same tool call as the message that
names it** — never spoken now, filed later. **After any queue-row
edit, re-read the file and grep the written row back** before reporting it banked — `node
<plugin>/hooks/scripts/queue-write-check.mjs <file> "<row text>"` fails loud (non-zero exit,
the row it could not find) rather than a silent pass. **An already-struck row is refused** — `thread-end`'s `replaceRowById` will not overwrite a row whose first cell starts `~~` (matching by number once struck row 545). **Row numbers are unique per table** — `node <plugin>/hooks/scripts/queue-write-check.mjs --lint <file>` names any repeat (only the listed historic struck rows are grandfathered); `thread-end` runs it. **Row IDs are project-prefixed** (`PF-279`; backlog 166): `thread-end.mjs --id PF-279` finds the file from the prefix, so one project's write cannot reach another's; a bare number, another project's ID or backlog is refused. A hand edit uses the full ID too, never `| N |` alone (`queue-row-numbers-collide-across-sections-2026-10-12`). At close-out, diff the queue against the thread's first commit and confirm only the intended rows changed. **Before editing a shared queue file,
re-read it first** if another thread may have committed to it since your last read — a stale
in-memory copy overwrites a concurrent write, and "banked" is never asserted from memory. **A row is only written once it is actually
ready** — link up and final, decision ready to make; a step still in flight is a status
line, not a row (`skills/routing/references/OPERATOR-REPLIES.md` § Asks, the queue and the Status Board, 2026-09-25).

