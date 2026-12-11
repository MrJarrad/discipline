# Rule budget

A rule costs a rule. Adding a line of law to a skill, reference, hook or job write-up needs three things in the same change:

1. **An eval-gate result** showing the rule changes the outcome it targets (`agent-ops` non-negotiable 1: GREEN, with a baseline showing the change discriminates).
2. **A rule retired**, named, or a recorded reason none can go. The ledger carries it as `budget: retires(<rule>)` or `budget: none(<reason>)` on any lesson or ruling dated 2026-11-27 or later that is encoded in a release (`lesson-ledger.mjs` refuses a record without it). `none` fits a change that adds no rule line, such as a script fix.
3. **A model stamp** when the rule patches a model mistake: say which model family showed it, so the next model release can re-test it.

**Re-test at each new model release.** Take the rules sorted as pile (c), a workaround for a past model mistake, and run them through `skill-eval.mjs --live` old against removed, same cases, same samples. A rule whose removal costs nothing comes out. Pile (a), the operator's preference, and pile (b), house and design-system law, are not budgeted away.

**Limits to state with any eval result:** the gate scores skill triggering, routing, fences and three reply cases, not full build tasks, and it exercises hooks, which enforce at tool-call time, only in `edits` cases.
