# Discipline

A quality discipline, packaged as a portable **Claude Code / Claude
Desktop plugin**: best-in-class craft skills, model routing and goals. There are no agent roles: a job loads the skills it needs. Everything runs
on Claude models.

> **Best-in-class is the bar.** Turn "done" into "best-in-class, with evidence — or
> returned not-done with what closing it takes."

## The coordinator — you never name a skill

The plugin ships an **always-on output style** (on by default while the plugin is enabled)
that sets how every thread talks to you: outcome first, plain words, done or not done. It is
role-neutral; the coordinator's duties live in the `routing` skill, which a coordinator or thread
loads to classify each request, pick the model and effort, and hand the job to a thread or subagent with the right skills loaded, then answer as one voice. Say
*"is this safe to merge?"* and `merge-review` runs in a separate context; *"the panel feels janky"*
loads `design-craft` and `motion`. No role names, no menus.

> If you also run a separate always-on output style or coordinator plugin, disable one —
> two always-on styles conflict.

## What's inside

**47 skills** — craft and delivery discipline that any agent can draw on.

**Dispatch** — who does the work, on what model, in what brief:

- `routing` — decide WHO handles the work; chain-loads the three below
- `model-routing` · `dispatch-brief` · `prompt-craft`
- `doer-rules.md` — standing rules a thread and its subagents carry

**Discovery & shaping** — `discover-scope` · `shape-stress` · `define-terms` · `doc-formats` · `issue-triage` · `prototype` · `grilling`

**Design & build** — `design-craft` · `design-system` · `motion` · `markup-standard` · `design-modules` · `architect-systems` · `code-minimalism` · `nextjs` · `media-loading` · `banana`

**Capture & audit** — `capture-figma` · `handoff-to-code` · `capture-website` · `capture-motion-source` · `audit-build` · `design-review`

**Verify & ship** — `merge-review` · `quality` · `qa-acceptance` · `verify-finding` · `test-first` · `webapp-testing` · `diagnosing-bugs` · `present-for-review` · `release-deploy`

**Research & knowledge** — `research-synthesis` · `vault-recall` · `vault-write`

**Ops & meta** — `ops-inbox` · `status-board` · `summarise-meeting` · `brand-voice` · `agent-ops` · `skill-authoring` · `skill-review` · `new-product`

**Jobs, not roles.** Work is described by its job (build, design, research, review, release, plan) and the skills it loads; there are no standing personas. Two steps run in a separate context by design: `merge-review` (the reviewer never marks its own homework) and the release gate in `release-deploy` (one release at a time, after a clean review).

## Install

This repo is both a plugin and its own single-plugin marketplace.

```
/plugin marketplace add MrJarrad/discipline
/plugin install discipline@discipline
```

Or point at a local checkout:

```
/plugin marketplace add /path/to/discipline
/plugin install discipline@discipline
```

Once installed, the skills auto-trigger by description, and a dispatched subagent loads the skills its brief names.

## Provenance

This plugin is the canonical home of the discipline library (`skills/`).
Each skill shipped GREEN through an eval harness before inclusion.

MIT licensed. The `motion` skill preserves its Emil Kowalski / MIT attribution — see `LICENSE`.
