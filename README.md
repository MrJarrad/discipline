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

**40 skills**, grouped by the type of work they serve (the same jobs `routing` starts; the list lives in `skills/routing/references/skill-categories.json`):

**Plan** — `shape` · `grilling` · `issue-triage` · `define-terms` · `summarise-meeting`

**Research** — `research-synthesis` · `skill-review`

**Design** — `design-craft` · `motion` · `brand-voice` · `capture-figma` · `capture-website` · `capture-motion-source` · `audit-build` · `design-review`

**Build** — `architect-systems` · `design-modules` · `code-minimalism` · `markup-standard` · `nextjs` · `handoff-to-code` · `media-loading` · `prototype` · `test-first` · `webapp-testing` · `diagnosing-bugs` · `verify-finding`

**Review and ship** — `quality` · `merge-review` · `present-for-review` · `release-deploy`

**Run the system** — `routing` · `model-routing` · `dispatch-brief` · `vault-write` · `status-board` · `doc-formats` · `skill-authoring` · `agent-ops` · `new-product`

`routing` decides who handles the work and chain-loads `model-routing` and `dispatch-brief`; `doer-rules.md` holds the standing rules a thread and its subagents carry.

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
