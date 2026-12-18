---
name: new-product
description: >-
  Use when creating a new GitHub product or JHD remote, "new app in the fleet":
  its vault files, brief and backlog, Status Board and clones. Code in an
  existing product is a build job.
---

# New Product — standup playbook

One coherent slice: vault files, GitHub remote, first PR, Status Board, and the Mac
container. Steps 1 to 5 run in the cloud thread; step 6 is the one Mac step.

Before any **web** product ships UI, load `design-craft` and its JHD web reference (`references/jhd-web/JHD-WEB.md`). Do not invent a second visual
language.

## When to use

- The operator asks for a **new JHD product**, new GitHub remote, or "new app in the fleet."
- A shape is approved and the next step is **repo and vault standup**, not build.

Scope still forming is `shape` first.

## Playbook

```
New product — <name>
- [ ] 1 Vault files (trio, brief, queue, backlog)
- [ ] 2 GitHub remote
- [ ] 3 First PR in the product repo
- [ ] 4 Status Board
- [ ] 5 Web: house package
- [ ] 6 Mac container clone
```

### 1. Vault files (`vault-write`)

One vault PR, before or in parallel with the repo:

- The new-project trio: `vault-write` § New-project trio (folder shape, estate-map row,
  repo-docs mirror).
- The brief `projects/<name>/<name>-brief.md`: what it is, its goals and what they
  measure, where to look, and a "How we work" line that names the Mac route: cloud
  threads build and write to the vault; anything needing his Chrome,
  a real GPU or a local stack starts as a Remote Control session from the thread
  (`routing` `MAC-JOBS.md` § When a job is Mac work), and a **Preview.** line saying how a thread makes a preview he can look at, with `repos:`, `preview:` and `preview-hosts:` (or `preview-row:`) in frontmatter; the vault's `brief-preview-check.mjs` refuses a brief without them. It is every thread's first read.
- `projects/<name>/<name>-queue.md` and `projects/<name>/<name>-backlog.md`, each with
  the project's `prefix:` in frontmatter. A prefix belongs to exactly one project: grep
  the other projects' files for it first.

Notes about *other* products go on those products' hubs.

### 2. GitHub remote

```bash
gh repo create MrJarrad/<name> --private --description "<one line>" --add-readme
```

Check the name against `estate/estate-map.md` first: **Skillz** is `MrJarrad/skillz`, not
the parked `MrJarrad/skills`; never reuse a parked remote's name. If cloud refuses the
create, it joins step 6. Then `add_repo` the new repo so the thread can reach it.

### 3. First PR in the product repo

In a worktree, never the root clone (vault `CLAUDE.md` § Cloud setup), one coherent commit:

- `AGENTS.md` and a README.
- The standing rules: `node <plugin>/hooks/scripts/sync-doer-rules.mjs <worktree>` writes
  `.cursor/rules/doer-rules.mdc`. Re-run it after any `doer-rules.md` edit.
- `docs/features/` from `doc-formats`' `feature-docs` templates (start page, inventory
  with `module_root`/`module_dirs` set, one card per feature); the merge gate holds every
  later behaviour change to its card.

Open the PR. It merges by routing HARD-RULES 6 like any product code.

### 4. Status Board

`status-board` § Create a board, from a thread in the new project.

### 5. Web products — house system

- Consume `@jhd/design-system`; **do not vendor** tokens or Action CSS into the app repo.
- UI briefs name the `design-craft` skill.
- Consumers supply Suisse via `--font-suisse`.

Native products bind the same Figma variables in Swift (the Capture.app pattern).

### 6. Mac container clone (Remote Control session)

`Local because: (c)` this machine's own state. Started from the thread
(`skills/routing/references/MAC-JOBS.md`):

```bash
bash ~/JHD/ai/discipline/main/hooks/scripts/jhd-container-clone.sh \
  MrJarrad/<name> ~/JHD/<name>
```

It creates `~/JHD/<name>/main` and `~/JHD/<name>/worktrees/`. If the clone parks
bare-only, finish `main/` once the README exists on the default branch.

## Verification

- [ ] Vault PR merged: trio, brief, queue and backlog with a unique prefix
- [ ] Product repo's first PR open with `AGENTS.md`, `.cursor/rules/doer-rules.mdc` and `docs/features/`
- [ ] Board URL and task id in the registry and the brief
- [ ] `~/JHD/<name>/main` exists on the Mac
