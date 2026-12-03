# Do's and Don'ts — grilling

---

## Do

| Do | Why |
| --- | --- |
| Ask the **whole frontier** each round — every decision whose prerequisites are settled | Independent decisions in one round; dependent ones wait for the next |
| Put each question on **one decision card**: recommended answer first, one named alternative | Concrete to react to, not a bare quiz |
| Ask at **experience altitude** — what the user sees, feels, owns | Operator is a designer, not an engineer |
| **Translate** experience answers into technical meaning in Locked decisions | Doer gets one translation, not a vibe word |
| **Look up facts** in code/docs/vault yourself | Facts are never the operator's job |
| Compose **`define-terms`** when a repo is open | Vocabulary stays sharp as decisions land |
| Confirm **shared understanding** before dispatch | Empty frontier alone is not permission to build |
| Emit **Locked decisions** verbatim before `Agent` | Briefs quote operator words, not paraphrase |

---

## Don't

| Don't | Why |
| --- | --- |
| Ask **engineering fork** questions (stack, pattern, library names) | Operator can't answer; agent decides or reframes as experience |
| Put **dependent** questions in the same round as their prerequisites | Cherry-picking — user answers easy ones, hard dependency stays open |
| Offer a **menu** of technical options | One recommendation and one named alternative per card |
| Ask the operator to **restate what code shows** | Wastes their time; do the read |
| **Dispatch** while the frontier is non-empty (unless explicit skip) | Root cause of many-round rework |
| **Paraphrase** locked decisions in the brief | Translation drops; quote verbatim |
| Grill a **bugfix with repro** or **just implement this** | Wrong tool |

---

## Branch-specific

### Assumptions (two examples)

**Real-world property (velcro example, hoverboard 2026-09-08)**

**Do:** three cards in one round. "Q1 — velcro construction. Recommended: cut from a
sheet. Alternative: tape strips." "Q2 — hook type. Recommended: micro-hook. Alternative:
standard." "Q3 — loop type. Recommended: unnapped. Alternative: napped (fuzzy)." The
operator's answers took one message; they'd
sourced the type vocabulary themselves by asking Gemini "are there different types
of velcro textures".

**Don't:** Build a 1 mm die-cut margin band and a fuzzy loop pile, then explain
"margin" after the operator asks what it means — two rounds spent assuming standard
stubby hooks and fuzzy loop pile before asking. Never coin a term (like "margin")
for a real-world feature the operator hasn't named — ask instead.

**Behaviour and copy**

**Do:** "Q1 — after a save. Recommended: stay on the page with a 'Saved' note.
Alternative: return to the list." "Q2 — empty state copy. Recommended: 'No projects yet'.
Alternative: leave it blank." One round settles both.

**Don't:** Pick the after-save behaviour and invent the empty-state copy, then explain
both after review.

### Thin context / vague ask

**Do:** Draft the implicit tree from context; mark Assumption on unsettled branches;
grill the frontier anyway.

**Don't:** Dispatch hoping the doer will figure it out.

### Operator says skip grill

**Do:** Name what's still open once; proceed if they insist.

**Don't:** Re-litigate after they've overridden.

### Technical question feels unavoidable

**Do:** Reframe as experience ("what should happen when X fails?") or decide it in
Locked decisions without asking.

**Don't:** Ask "Redis or Postgres?" and wait.

---

## Output format

Each round:

1. **Frontier** — count of open decisions this round.
2. **Questions** — one decision card each, experience-level, recommended answer first.
3. **After answers** — what settled, what moved to next round's frontier.

When done:

4. **Locked decisions** table — operator verbatim + technical translation.
5. **Confirm** — shared understanding before dispatch.
