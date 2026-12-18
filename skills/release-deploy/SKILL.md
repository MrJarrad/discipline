---
name: release-deploy
description: >-
  Use when releasing or deploying a product (web app, npm package, Figma plugin),
  flipping a production flag, or planning a rollback: build, deploy, rollback,
  observability. Merging a reviewed PR is not a release.
---

# Release / Deploy

A merged, green PR is not a release. **Shipping is its own procedure**, and its whole point is
that a bad change is *cheap to undo*.

**Use this when:** releasing/deploying any product, flipping a production feature flag,
ramping a rollout, or executing a rollback.
**Not for:** merging a PR (that's the review gate) or local/dev runs. Deploy is downstream of a
green, reviewed merge — never a substitute for one.

## Which path

| Releasing | Path | Read |
|---|---|---|
| A product with `pnpm release:promote` (jhd-portfolio today) | from `main` only: release PR, gate run, LIGHT review, then promote (settle, Chromium repetitions, auto-rollback) | [RELEASE-PATH.md](references/RELEASE-PATH.md) |
| The discipline plugin | lesson triage, version bump, then the setup-script refresh line | [RELEASE-PATH.md](references/RELEASE-PATH.md) § Plugin releases and § After a discipline release |
| Any other target (a Workers app with no promote command, an npm package, a Figma plugin) | the four phases below, mapped to the target | [WHERE-THIS-SITS.md](references/WHERE-THIS-SITS.md) |

Every path first meets the preconditions in [RELEASE-GATE.md](references/RELEASE-GATE.md) and returns its evidence. **When a product has flags**, the flag procedure below and [DEPLOY-CHECKLIST.md](references/DEPLOY-CHECKLIST.md) apply on top of its path.

## When a product has flags: progressive, not big-bang

Every risky change ships **dark first**. The deploy that puts new code on the servers and the
release that turns it on for users are **two separate acts**. Decoupling them is what makes a
release reversible: the flag is the kill switch, and flipping it costs seconds, not a redeploy.

- **Deploy** = new code is live but the flag gating it is **off** → user-invisible, safe to sit.
- **Release** = ramp the flag on (canary → % → 100) while a smoke/observability check watches.
- **Rollback** = flip the flag **off** (instant), and only if the flag can't isolate it, revert
  the deploy.

If a change genuinely can't be flag-gated (a schema migration, a dependency bump), say so
explicitly and treat the whole deploy as the risk surface — expand-migrate-contract the schema so
each step is independently reversible, and rehearse the rollback *before* you ship.

## The four phases

### 1. Build — a release artifact, not a working tree
- Build from a **clean, tagged commit** on the release ref, not from uncommitted local state.
- Run the full gate on that artifact: **typecheck + build + tests** green, on the artifact you
  will actually ship. No "should work" — see `quality` (verify before claiming).
- The artifact is **immutable and identifiable** (version/tag/hash). You must be able to say
  exactly what is in production and diff it against the last-good release.
- A `file:` sibling consumer runs `pnpm install --force` and asserts the installed copy before
  any gate or deploy — pnpm copies `file:` deps into its store, so a plain install is a no-op.
- **Build scripts never assume a writable grandparent.** Workers Builds checks out under an
  unwritable `/opt` and builds every branch: fall back to `$TMPDIR` for a sibling clone, rewrite
  `file:` specs in `package.json` and the lockfile together, land the scripts on main before
  connecting (older branches go red), and read build duration from the version `created_on` —
  the check's start and end are posted at one instant.
- Record the **last-known-good** version *before* you ship — that's your rollback target.
- **Cloudflare Workers static-assets edge-caches `index.html` across a deploy.** A stale
  `index.html` served from that edge cache can point at hashed chunks the new deploy already
  deleted, and the page never loads. Carry the previous deploy's chunks forward at deploy time
  rather than assuming the entry HTML and the chunk set always land in lockstep (hoverboard,
  2026-09-27 — `hoverboard-viewer-loader-lessons-2026-09-27` item 4).

### 2. Deploy — dark, behind an off flag
- Deploy the artifact with the new behaviour **gated by a flag defaulting to off**. Nothing
  user-visible changes yet.
- Confirm the deploy is healthy *at flag-off*: process up, health check green, no error-rate
  change. A deploy that breaks with the flag off is a build/deploy bug — stop and fix, don't ramp.
- **Never flip a user-visible flag as your first production act.** Prove the deploy first.

### 3. Release — ramp the flag, watch the smoke
- Turn the flag on for the **smallest blast radius first**: internal/operator, then a small %,
  then wider, then 100.
- At **each step**, run the smoke check and watch observability for a hold-window before widening.
  Ramp only when the step is clean.
- A **user-visible** flag flip changes what a visitor sees, so it needs the operator's go, not
  just a green smoke (`routing` OPERATOR-REPLIES § What needs Jarrad; the form of the ask: `skills/routing/references/OPERATOR-REPLIES.md` § Communication forms).

### 4. Observability — you can't ship what you can't watch
- Before ramping, know your **signals and thresholds**: error rate, latency, and one or two
  product-level success metrics for the feature. Write the abort threshold down *before* you flip.
- **Smoke test** the golden path in production after each ramp step — the one user-observable thing
  that proves the feature works end-to-end (see `quality` § The acceptance gate for what "golden path" means).
- If a signal crosses its threshold, **roll back first, diagnose second** (see `diagnosing-bugs`).
  The flag-off is free; a lingering regression is not.

## Rollback — the move you rehearse, not improvise

- **First lever: flip the flag off.** Instant, no redeploy, no build. This is why you gated it.
- **Second lever: redeploy last-known-good** (the version you recorded in phase 1) — for changes a
  flag can't isolate.
- **Third lever: forward-fix** only when neither is safe (e.g. a migration already ran) — and only
  with the same build gate as any deploy.
- A rollback path you haven't confirmed *works* is not a rollback path. For anything irreversible,
  rehearse it before the deploy; data loss or an irreversible migration is a **destructive** call
  and the operator's: surface it, don't decide it (same two owners).

## Pre-promote: look at what visitors will see

Before the operator is asked for a go-live yes, look at the page visitors will actually see at go-live (a parked version's holding page included), against live, at a Mac and a phone framing: chosen image widths vs rendered size, plus a screenshot. Tests, CI and "108/108 files present" are not "looks right" (release 8aeb23e, 2026-10-05: staged and declared go; the operator found every holding-page image pixelated).

## The checklist

Every flag-gated deploy runs the checklist in
[references/DEPLOY-CHECKLIST.md](references/DEPLOY-CHECKLIST.md). Copy it into the release job's evidence,
tick each line with its evidence (command output, dashboard link, flag state), and attach it as the
release's work product. An unticked checklist is not a release — it's a plan.

**Gate shape, every private repo** (ruling `no-paid-github`, `doer-rules.md` § CI): no
GitHub Actions run — workflows are manual-only. The release gate is the full suite passing
in a cloud gate-run job, install→typecheck→test→lint→build once, with its tail posted on
the PR (`doer-rules.md` § Gate-run tail) for the exact commit released. Previews follow the project brief's **Preview.** line.

## Deploy commands stand alone (Change 6, 2026-09-22)

**A promote/deploy verb (`wrangler versions deploy`, `wrangler rollback`, `npm publish`, and
their siblings) runs as its own standalone Bash call from the thread, under the global hard
allow — never chained after a merge, and never named as a verb inside a dispatch brief.** A
brief that needs a preview built says "publish the preview by the repo's preview route" (from a
cloud thread that is a push, never an upload: `present-for-review` § 4), never "then deploy it." Two denials on record: a classifier refused the promote twice when it was chained
after a merge command or named literally in a brief, and refused a settings edit offered as a
workaround — the fix is the standalone call, never a permissions change to route around it.

## Guard: never touch settings or permissions

A deploy blocked by a permission rule is a **finding** to return (`next: parent`), never an obstacle to route around: `doer-rules.md` § Repo and safety.

**Auto-mode blocking the release gate on a production deploy is not solved by an in-chat approval —
it needs a user-level `autoMode.allow` rule naming the repo and the commands.** The thread
cannot read or edit its own settings; the fix is to hand the operator one runnable command
(with a backup) rather than retry, escalate a permission prompt, or work around it another way
(hoverboard, 2026-09-28 — `hoverboard-loader-curve-lessons-2026-09-28` item 5).

## Where this sits

Owner, bar, and each target's mapping and rollback lever (Workers, npm, Figma plugin): [references/WHERE-THIS-SITS.md](references/WHERE-THIS-SITS.md).

The release gate (preconditions, the review record, evidence, safety): [RELEASE-GATE.md](references/RELEASE-GATE.md).
