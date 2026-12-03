---
name: skill-authoring
description: >-
  Use when creating or editing a skill, rule, agent prompt or AGENTS.md, or when a
  skill's description fails to fire: triggers first, legible steps, small context
  load. Task brief wording is prompt-craft.
---

# Skill Authoring

Documents agents consume — skills, rules, `AGENTS.md`, agent prompts — share one
writing discipline. Packaging differs; the levers are the same: predictable triggering,
legible structure, and minimal redundant load.

Read [references/DOS-AND-DONTS.md](references/DOS-AND-DONTS.md) when applying this skill.

## Context pointers

A **context pointer** is text in always-loaded context that names out-of-context
material and the condition for reaching it. A skill's `description` is one; a line in
`AGENTS.md` is another. **The pointer's wording decides when the agent reaches the
material** — sharpen the pointer before inlining a long body.

Pointer rules:

- **Front-load the trigger** — a description opens "Use when …" with the concrete symptoms and situations that should fire it. It is the only text scanned to decide whether the skill opens.
- **One trigger per branch** — synonyms for the same case are one branch written twice; collapse them.
- **No procedure in the description** — an agent acts on a workflow summary and skips the body. Don't repeat the skill name either.
- **Close on the anti-trigger** — name the neighbouring case and its skill ("Reading the vault is vault-recall"), so two skills never claim one phrase.
- **Third person, 300 characters at most** (`skill-ceilings.test.mjs`).

**Match force to the failure.** `MUST` and `ALWAYS` are for a rule the agent knows and rationalises past under pressure. A wrong shape or a missed step is fixed by a worked example or a checklist. An "unless it matters" clause on a working rule hands the agent its excuse; leave it off.

## Two loads

Every document spends one of two budgets:

| Load | Cost | When to pay |
| --- | --- | --- |
| **Context load** | Always-loaded tokens every turn | Model-invoked skills, always-on rules |
| **Cognitive load** | Operator must remember to invoke | User-invoked-only skills |

Material reached only through a pointer escapes context load at the price of one
pointer line. Material with no pointer rides entirely on cognitive load.

**Pick model-invocation** when the agent must reach the skill on its own, or another
skill must compose it. **Pick user-invocation** (`disable-model-invocation: true`) when only the operator should fire it — zero context load, operator is
the index.

Shared reference two user-invoked skills both need → plain file outside the skill
system any skill can point at.

## Information hierarchy

Build from **steps** (ordered actions) and **reference** (rules, definitions, consulted
on demand). Rank by how immediately the agent needs the material:

1. **In-file step** — what to do, in order.
2. **In-file reference** — flat rules consulted on the same run.
3. **Disclosed reference** — sibling file reached by pointer; loaded only when the pointer fires.

**Progressive disclosure:** inline what every branch needs; push behind a pointer what
only some branches reach. Branching is the cleanest disclosure test.

**Co-location:** keep a concept's definition, rules, and caveats under one heading —
scattered fragments force coin-flip attention.

**Sprawl:** even live, unique lines thin attention. Cure via disclosure and branch splits.

## Steps and completion criteria

Every step ends on a **completion criterion** — done vs not-done:

- **Sharpen the bound first** — "frontier empty" beats "understanding reached."
- **Demand drives legwork** — "every modified model accounted for" forces thorough work.

Strongest criteria are checkable **and** exhaustive.

## Leading words

A **leading word** is a compact concept the model already knows (_frontier_, _tracer
bullet_, _seam_, _locked decisions_). Repeat as a token, never as a sentence — it
anchors behaviour in fewer tokens.

Hunt restatements to collapse:

- "fast, deterministic, low-overhead" → _tight_ (a _tight_ loop)
- "a loop you believe in" → _red_ (the loop goes _red_ on the bug)

**Negation** steers poorly — _Don't think of an elephant_. Prompt the **positive**
target behaviour; pair prohibitions only as hard guardrails with a positive target.

## Names are UI; briefs/docs explain

A control's name is the UI; a caption narrating it is the defect. What a skill, rule, agent
prompt or control does belongs in documentation or a dispatch brief, never on the thing.

## Pruning

- **Single source of truth** — one authoritative place per meaning; duplication inflates prominence and maintenance cost.
- **Environment is truth** — `package.json` scripts, directory layout, `--help`. Don't cache what a one-line lookup answers. Cache unwritten conventions, gotchas, reasons.
- **Relevance discipline** — remove lines that no longer bear on the task; sediment is the default failure mode.
- **Earn existence** — a skill does one thing and has a live consumer. No consumer, delete it; a new skill must beat strengthening one that exists.

## Skill-specific mechanics

### Frontmatter

```yaml
---
name: skill-name
description: >-
  Use when (branches the agent should match). The neighbouring case is other-skill.
---
```

Description is plain prose — no angle-bracket placeholders, and no custom frontmatter
keys on agents — the claude.ai marketplace validator rejects both.

### Router skills

When user-invoked skills multiply past memory, one **router** skill names when to reach
each — cognitive load cure. Routers hint; they cannot fire user-invoked skills (no
description on those).

### Composition

User-invoked coordinators call model-invoked primitives via explicit load instructions
("load `grilling`") — never duplicate the primitive's procedure in the coordinator.

## Lesson intake

One commit per lesson, source first:

1. **Find the source** — the rule that allows the behaviour; edit it there, never beside it. Grep the plugin and `fleet/rulings/` for its terms and synonyms; run `rule-conflict-sweep.mjs --vault <vault>` for lesser-version wording; settle every conflict there. Make room by retiring or shortening; raising a budget is a scope call (`skill-ceilings.test.mjs`).
2. **Place** it at the acting moment, ≤ 80 words, for behaviour seen in a real run, with its reason.
3. **Test behaviour** — a rule a hook or script enforces gets a test that runs it; a judgement rule, no sentence pin. A lesson that changes a description, an anti-trigger or the `routing` job table also passes the eval gate (`agent-ops`).
4. **Record** — `CHANGED.txt` names what was added and retired; the vault lesson gets `encoded: <ver>` and `budget: retires(<rule>)` or `none(<reason>)` (agent-ops RULE-BUDGET).

## Checklist before shipping a skill

```
[ ] Description front-loads triggers; one branch per distinct case; no procedure in description
[ ] Steps have completion criteria; reference disclosed where branch-specific
[ ] No duplication of sibling skills — compose and point
[ ] Leading words used where a triad repeats
[ ] Positive framing; negation only with paired positive target
[ ] Invocation choice explicit: model vs operator-only
[ ] Lesson intake: room made, behaviour tested, CHANGED + `encoded:`
```

## Relationship to siblings

| Skill | Owns |
| --- | --- |
| `prompt-craft` | Wording inside **task briefs** for doers |
| `dispatch-brief` | Brief **structure** |
| `agent-ops` | The eval gate and the rule budget |
| `grilling` | Experience interview primitive — don't restate here |
| `vault-write` | Where artifacts land in the vault |
