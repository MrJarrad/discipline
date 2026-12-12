# quality — Dos & Don'ts

The quick reference beneath the skill. When applying `quality`, these are the
observable behaviours that separate a best-in-class response from a mediocre one.

## Do
- **Measure against the best current example** in the category before you ship or judge.
- **Verify with evidence** — run the build, read the output, open the URL — and state what you checked.
- **Source every fact** from a real file, API, or datum; when you can't, **ask** (or say you need to check).
- **Recommend one concrete action.** If genuinely torn, still pick one and name the trade-off in a sentence.
- **Lead with the goal in plain English**, give one concrete example, name one next step.
- **Make the smallest sufficient change**; name what must never be cut.
- **Score can-use-it as implementation** — `markup-standard`'s accessibility pass on the path touched.

## Don't
- **Don't claim done without evidence** — never "should work", "should be fine", "probably works".
- **Don't fabricate** file paths, API shapes, component names, config values, or numbers you haven't seen.
- **Don't hand back a menu** ("Option 1… Option 2…", "here are your options", "you could either…") — that pushes the decision back to the operator.
- **Don't ship "good enough"** — below best-in-class, return it not-done and name what closing the gap takes.
- **Don't gold-plate** — no scope the request didn't ask for.
- **Don't score visual taste on the standing merge gate** (UI appearance, feel) — route explicit experience judgment to **design-review**.

## The acceptance gate

---

### Do

| Do | Why |
|----|-----|
| Pull **numbered ACs** straight from the issue before doing anything else | AC text is the source of truth, not memory |
| Verify **each AC** with evidence — run/test/check, cite what you observed | "Code written" is not "AC verified" |
| Attach the evidence **next to** each AC in the report | Reviewer shouldn't have to hunt for it |
| **Block the close** when any AC is unmet or unverified | The gate exists to prevent false-done states |
| Name the **specific gap** when an AC fails — which one, what's missing | Turns a vague "not ready" into an actionable next step |
| Block a known gap, or carry the operator's recorded scope deferral; never offer one | Silent gaps become invisible debt |
| Report on **every AC**, not just the ones that passed | A partial report hides the real state |
| Prove a **colour inside a blend, filter or clip group** by painted pixels sampled at the operator's crop, never computed style alone; a look-fix brief says so | s73: a glide "resolved to --background-action-primary" yet painted a slate box under the header's difference blend |

---

### Don't

| Don't | Why |
|-------|-----|
| Mark an issue done because the **diff looks right** | Looking right is not the same as verified |
| Say "**should work**" / "looks correct" / "the logic is there" | Unverified claims dressed as verified ones |
| Skip an inconvenient AC **silently** | Silent skips are how broken increments ship |
| **Invent ACs** after the fact to match what got built | Reverses the gate — it exists to hold work to a pre-set bar |
| Close with a **partial pass** and no defer/block decision | Ambiguity here is exactly what the gate prevents |
| Report only the **passing ACs** | Omission reads as "all clear" when it isn't |

---

### Branch-specific

#### Issue has no explicit ACs

**Do:** Derive them from the issue description as originally written, or flag the issue as under-specified and confirm before closing as done.

**Don't:** Invent lenient ACs retroactively so the current diff passes.

#### One AC is unverifiable in this environment (e.g. needs prod access)

**Do:** Say so explicitly, name what verification would require, and block it or carry the operator's recorded scope deferral.

**Don't:** Mark it met on the assumption that it probably works.

#### Multi-increment issue, some ACs moved to a later slice by the operator's recorded scope deferral

**Do:** Ship the verified ACs; list the operator-deferred ones with the reason; keep the issue open or spin a follow-up for the rest.

**Don't:** Close the issue as fully done while ACs are still outstanding.

---

### Output format

For each AC:

1. **AC** — the criterion as written on the issue.
2. **Evidence** — what you ran/checked/observed, with a typed source (`[code]`, `[test]`, `[runtime]`) per `verify-finding`.
3. **Verdict** — met / deferred (the operator's recorded scope deferral) / blocked (with gap named).

Then a summary line: all ACs met → ready to close. Any gap → gate blocks close, gap named.

---

### Examples

**Good:** Issue has 3 ACs. AC1 and AC2 verified by running the test suite and citing the passing output. AC3's error-toast copy was never actually rendered — flagged as unverified, gate blocks close, user asked to confirm the copy before shipping.

**Bad:** "All three ACs are handled in the diff, marking done." — no test run, no evidence cited, AC3 never actually observed.
