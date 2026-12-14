---
name: agent-ops
description: >-
  Use when a change to a skill, rule or the dispatch system is ready to prove:
  run the eval gate (skill × prompt × model) against a baseline, or check the
  rule budget. Writing the skill or rule is skill-authoring.
---

# Agent-Ops Discipline

`skill-authoring` owns how a skill, rule or job write-up is written. **Agent-ops owns the
proof: the eval gate a mechanism change passes before it ships, and the rule budget it pays.**

A mechanism has three levers: **skill × prompt × model.** If a change alters *how an agent
decides or acts across tasks*, it passes this gate. If it changes *one product output*, it
is a doer skill, not this.

## Non-negotiables

1. **No mechanism change ships un-evaluated.** An edit to a skill's trigger, its fence or
   the `routing` job table passes the eval gate: GREEN *and* a baseline showing the change
   discriminates (better with the change than without). "Reads better to me" is not evidence.
2. **One lever at a time.** Don't tune the skill and swap the model in the same pass: you
   won't know which moved the needle, and you can't gate what you can't attribute.
3. **A rule costs a rule.** A new rule line needs its eval result and a named rule retired, or a recorded reason none can go: [references/RULE-BUDGET.md](references/RULE-BUDGET.md).

## The change loop

Read [references/DOS-AND-DONTS.md](references/DOS-AND-DONTS.md) before shipping a change. Whether skills and hooks fire in real threads: [references/DEPENDABILITY.md](references/DEPENDABILITY.md).

**Diagnose → Change one lever → Eval-gate → Ship.**

- **Diagnose.** Name the failure mode from *real runs*: an agent skipped a step, over-fired
  a skill, ran the wrong model. Point at the file that owns the behaviour.
- **Change.** Make the smallest edit to that source file, written per `skill-authoring`.
- **Eval-gate.** Run the harness (below). Ship on GREEN with baseline discrimination; when
  the gate will not go green, return `next: parent` with the result. Never weaken a case to
  force green.
- **Ship.** One PR per change with the eval evidence and one line, "what changed and what
  the gate proved". It merges by routing HARD-RULES 6; it is live at the plugin release.

## The eval gate — one harness, three case types

`hooks/scripts/skill-eval.mjs` scores `meta/skill-eval/cases.json` against a baseline arm.

| Change to… | Case type | Pass bar |
| --- | --- | --- |
| a skill's trigger phrasing | `trigger` | GREEN (majority of n samples fire the skill); baseline arm DISCRIMINATES |
| a skill's anti-trigger fence | `fence` | GREEN (forbidSkills never fire) |
| `routing`'s job table or a job write-up | `route` | GREEN (job + skills match); baseline arm DISCRIMINATES |
| a hook that asks for a skill at a write | `trigger` with `edits: true` (writes allowed, in a copy of its fixture) | GREEN; baseline arm DISCRIMINATES |

Add or reuse a case, then, from the worktree that holds the change, run `node hooks/scripts/skill-eval.mjs
meta/skill-eval/cases.json --tag <type> --live --baseline-plugin-dir <pre-change worktree>` and read the
printed verdict. The candidate arm is that worktree; a run whose probe loaded any other copy of the plugin
is refused with no verdict.
GREEN and DISCRIMINATES ships. NON-DISCRIMINATING means the change passes with *and* without
itself, so it is not earning its tokens. BASELINE UNAVAILABLE means no comparison ran; it is
never GREEN. The gate scores triggering, fences and routing only (hooks only in `edits` cases): whether a
loaded skill produces good behaviour, and model or tier changes, are outside it.

## Corrections become cases

When a correction traces to a mechanism (a recurring miss, a job that keeps over-stepping),
fix the source file **and add or strengthen a case** so the gate catches it next time.
Record the failure mode and fix with `vault-write`.
