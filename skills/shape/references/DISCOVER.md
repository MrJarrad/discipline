# Discover — the discovery cycle in full

Part of [`shape`](../SKILL.md), stage 1. The body holds the stage's summary and exit bar;
this file holds each step's detail. Worked example and branches:
[DISCOVER-DOS-AND-DONTS.md](DISCOVER-DOS-AND-DONTS.md).

## The discovery cycle

One lap: **Gather** -> **Research** (when it beats asking) -> **Validate** new
facts against the SCOPE doc -> **Update** the doc -> optional **Ideas backlog**.
Repeat until shaping readiness, or until the user pauses.

Track cycles plainly:

```
Discover scope - <initiative>
- [ ] Gather - stakeholder input captured
- [ ] Research - launched (if warranted) or skipped with reason
- [ ] Validate - new facts checked against the SCOPE doc
- [ ] Update - SCOPE doc written/refreshed
- [ ] Ideas - backlog updated (if any)
- Open questions: N
- Contradictions: N
```

### 1. Gather

Pull details from the user — pasted notes, transcripts, a raw ask. **One focused
question at a time**, or a short batch of 2-3 tightly related ones — never a
requirements questionnaire. If the user pasted raw material, extract what it
already answers before asking anything new.

Tag every answer as you take it in:

| Tag | Meaning |
| --- | ------- |
| **Confirmed** | Stated explicitly by the user/stakeholder |
| **Assumed** | Reasonable inference — needs validation |
| **Open** | Genuinely unknown — goes to Open questions |

**Done when:** this cycle's new facts are listed and the next question (if any)
is named.

### 2. Research open questions (readonly)

When a real source can answer an open question faster or more reliably than
asking — codebase constraints, existing docs, public market facts, technical
feasibility — go research it instead of guessing or asking the user something
you can look up yourself. Keep it readonly: this step explores and reports, it
never writes code or scope decisions on its own.

Fan out across independent jobs (codebase, docs, market, feasibility) rather
than one serial lookup — parallel research subagents work well here. Follow
`quality`'s never-fabricate bar: **source every finding, or flag it as
still open** — never invent a fact, a file path, or a number to fill a gap. For
the research method itself (decompose, fan out, source-or-stop, adversarially
verify, synthesize with confidence), use `research-synthesis` (WebSearch +
WebFetch). Don't restate the method here — just apply it.

Merge findings into the SCOPE doc yourself; don't paste raw research dumps in.

**Done when:** research findings are merged (with sources) or skipped with a
one-line reason ("nothing to look up yet").

### 3. Validate (on every new fact)

Whenever new context arrives — a reply, a research finding, a correction:

1. Read the current SCOPE doc (or start one from the structure below if this is
   cycle one).
2. Cross-check the new fact against existing **Confirmed** facts and
   **Assumptions**.
3. On **contradiction**, surface it immediately: *"Earlier we had X (confirmed),
   now Y — which wins?"* Log it under Contradictions until resolved.
4. Downgrade Assumptions that new evidence disproves. Promote Assumed ->
   Confirmed only on explicit confirmation — never on inference alone.

Never silently overwrite a Confirmed fact.

**Done when:** contradictions are flagged, or "no conflicts" is stated briefly.

### 4. Update the SCOPE doc

A SCOPE doc is a **living artifact** — it grows and gets corrected every cycle,
it is not written once and filed away. It lives in the vault at
`projects/<name>/artifacts/<slug>-scope.md`, filed with `vault-write`. Its sections are the
template's (`doc-formats`, `templates/SCOPE.template.md`): fill every heading, never add or
rename one. Problem holds only Confirmed facts; each goal is tagged `[confirmed]` or
`[assumed - validate]`; Contradictions lists unresolved ones only.

Keep it tight — under ~200 lines; link out to deep research rather than pasting
it inline. Merge this cycle's deltas rather than rewriting the doc from scratch.

**Done when:** the doc is saved and the user sees a 3-5 line delta summary of
what changed this cycle.

### 5. Ideas (optional)

When research or conversation surfaces an option nobody has committed to, it is a
backlog row in the same action (`row-add.mjs --to backlog --status idea`; `vault-write`
WRITING.md § Row numbers), never a Goal. The doc's **Ideas backlog** table cites the row
ID. Only the user's explicit commitment moves something into Goals.

**Done when:** each new idea has a row ID and a source, or "none this cycle."

### 6. Next cycle or exit

- **More to learn** -> ask the single highest-leverage open question; loop again.
- **User says it's ready to shape/build** -> run the shaping readiness checklist;
  if gaps remain, name them plainly; if it's clear, move to stage 2 (shape).

The exit bar (shaping readiness) and living vs done: [`shape`](../SKILL.md) § Stage 1.
