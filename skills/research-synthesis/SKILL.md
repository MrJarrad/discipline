---
name: research-synthesis
description: >-
  Use for research, a market or competitive scan, what's the best X, compare A vs
  B, or any multi-source question: primary sources, adversarial checks, confidence
  stated. Adopting an external skill or repo is skill-review.
---

# Research Synthesis

A link dump is not research. The deliverable is a **decision-ready answer**: what's
true, how you know, and how sure you are. Never answer live-world facts from training
memory alone.

A product, competitor, pattern or benchmark read starts from the reference's own inventory (its pages, sections, functions, patterns and components). A product's inventory is every page, section and function, walked in the product itself (`capture-website` references/PRODUCT-WALK.md, signed-in screens in his Chrome on the Mac); its API, docs and marketing are sources about the product, never the walk. The read then makes a call on each, against our product as it is today: adopt, improve or skip, each adopt or improve filed as a backlog row (`capture-website` Stage 4 § Calls); a clash with a ruling is reported as "conflicts with <ruling>, worth revisiting?", never resolved to "keep"; the brief asks the question and does not frame the answer around our current parts, `neutral-briefs-never-steer` (lesson `2026-10-18-pattern-reads-start-from-the-reference`).

Read [references/DOS-AND-DONTS.md](references/DOS-AND-DONTS.md) when applying this skill.

## Lookup mechanism (Claude-native)

1. **WebSearch** — fan out several query angles (not one). Prefer recent, primary-source
   queries (official docs, RFCs, GitHub, standards, filings).
2. **WebFetch** — open the actual pages you will cite. Titles/snippets are not sources.
3. **Repo/docs already on disk** — for in-estate questions, read files first; don't
   web-search what the vault or code already answers.
4. **The product itself** — a product or competitor review walks it (above); the API and
   docs fill in what the screens cannot show.
5. If search returns nothing usable → say so. Never invent URLs, papers, or numbers.

## The loop

1. **Decompose** — restate the question; break into deciding sub-questions.
2. **Fan out** — search several angles; prefer primary over secondary summaries.
3. **Source or stop** — every load-bearing claim cites a source you actually opened.
4. **Adversarially verify** — for each key claim: "what would prove this wrong?" Find
   the counter-source before committing.
5. **Synthesize** — lead with the answer; then evidence; then confidence.

## Source priority

1. Primary — official docs, specs, source repos, filings, API references you fetched
2. Secondary — reputable technical write-ups that cite primaries
3. Weak — forums, undated blogs, marketing pages — never alone for ≥ medium confidence

## Output shape

- **Answer** — bottom line first
- **Evidence** — each claim → URL or `path:line` you opened
- **Confidence** — high / medium / low, and what would change it
- **Coverage** — for a product review, pages, sections and functions walked as N of M, and
  each one not covered with why, in the answer's first lines, then its Calls with their row
  ids; a gap he learns of by asking is a defect
- **Open questions** — unresolved gaps
- **Alternatives** — when comparing options, name the rejected path in one line
- **Tooling and vendor picks** — budget is free or near-free (operator, 2026-10-04: "way out of
  budget, we're looking for free or close to"): recommend free options first, self-built ones
  included as first-class candidates; a paid option appears only as the named alternative, with
  its monthly cost.

## Non-negotiables

- Never fabricate a source, statistic, quote, or citation
- Separate fact (sourced) from inference (yours)
- A verified "unknown" is a finding, not a failure
- A skimmed SERP snippet is not a read source

This is the research-specific expression of `quality` (verify before claiming, never
fabricate). Assign both together.

A dispatched research job's method and evidence return: [RESEARCH-JOB.md](references/RESEARCH-JOB.md).
