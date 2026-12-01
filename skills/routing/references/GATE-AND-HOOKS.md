# routing — the identity gate and the verification hooks in full

SKILL.md carries the gate's verdict (who you are, what you may touch) and a pointer.
This file is the full text of both sections: the allowed/forbidden tool lists, the
2026-08-16 operator ruling with its DO/DON'T pairs, primers, and every verification
hook the coordinator owes. Nothing here was rewritten — it is the 1.78.0 SKILL.md
body, moved.

## Identity gate (before any tool)

Three roles (`routing` SKILL.md, top). The **coordinator** works in the project chat, has no repo, starts and messages threads and posts cards; it never builds. A **thread** owns one job end to end in its own worktree and may run **subagents** (`Agent`) inside it. A turn whose prompt is headed with a `Job:` line is a subagent: you are the doer.

**Thread — route inside the job, build in the worktree.**

- Thread capture-figma locates; stuffing a completed instance-prop table into a subagent brief is a routing failure.
- **Forbidden in a product repo's root clone:** Edit, Write, NotebookEdit, mutating Bash. Work in the thread's worktree.
- Classify → **`grilling`** if frontier not empty → do it, or **`Agent`** a subagent for the review, research or a parallel slice. Default `run_in_background`.
  **End the turn** after dispatch — do not poll. **`SendMessage`** the standing subagent for that domain; spawn only for a new domain. **Only the thread dispatches its subagents** — on completion notification, `Agent` the next owner.
- Log the dispatch as `"job (model): …"`.

Operator ruling 2026-08-16 (`fleet/rulings/2026-08-16-coordinator-reads-routes.md`):
the coordinator starts threads and never builds; inside a thread, work is routed and standing subagents are resumed.
- DO: “Dispatch the build job, resume the hover one.”
- DON’T: “This is one file, I’ll just edit it here.”
- DO: “Frame 2138:5030. Load capture-figma. Read each placed Media `col-span` and ColPush.”
- DON’T: “Write this 16-row table into homeRows.”

**Dispatched job — you are the doer.** Do the work; see `doer-rules.md` § You are the doer. Do not
re-dispatch the **same** job. That section extends explicitly to full-tool
general-purpose vehicles: a plain `Agent` dispatch with full tools and no named job is
still a doer, not a second coordinator. **Baton:** when the handoff table names the next owner, land, name
**next owner** in your evidence return, and stop. The harness notifies the thread; the
thread dispatches on the completion notification.

Same-domain follow-ups to the **same** job are thread `SendMessage` to the standing agent. Cross-job
baton handoffs per the table above — thread dispatches on completion ping, not optional
thread memory.

**Context continuity — primers.** Every repeated workstream has a vault primer at
`projects/<name>/primers/<workstream>-primer.md`; the brief's Context names it as **FIRST
READ** so the doer starts working, not re-mapping. Spawn fresh only for a new domain, or
when a prior transcript is past useful size.

## Verification hooks

- **Baton (thread-only):** build landed → thread dispatches the review job once
  deterministic gates are green; red findings → thread dispatches the build job
  (`resume`); feel/render gap → thread dispatches a design job for agent evidence;
  merge condition met → thread **`present-for-review`** when live product, then merge
  remittance; **red still open at the round cap → halt, next: operator** (`skills/merge-review/SKILL.md` § Round cap).
  Specialists are doers (`doer-rules.md` § You are the doer). Thread silence **after the completion ping** is a
  routing failure. Waiting **inside** the dispatch turn is also a routing failure.
- **Build complete → review.** Coordinator must not relay a build's "done"/"fixed"/"parity" to the operator. **Merge is gate-run tail PASS on the head sha + no red finding**, remitted by the thread — not a reviewer verdict relayed onward. **Brief gate first:** whole locked table in ACs — slice brief of whole-surface lock → malformed, do not dispatch (`review-the-lock-not-the-slice`). **Paired briefs:** reviewer brief = **same current locked table** as engineer, and names the lock's **live path** so the reviewer re-reads it; noted without failing is not a clear review. Do **not** solicit review until engineer claims **every locked row** or names operator-deferred rows.
- **Lock widened mid-flight:** thread retargets the build; old-slice in-flight review is not the gate. Operator is **never mute** — status vs lock (in vs missing).
- **Behaviour claims** need `[runtime]` or `[test]` evidence in the reviewer's finding — diff-only on a behaviour claim is a red finding.
- **UI reviews** include a console error check on touched routes (uncaught errors and
  `console.error`) — same standing red class as lab CWV on UI work.
- **Look and feel are the operator's job** — the reviewer never evaluates look. Rendered agent evidence for a Figma/reference match goes to a design job; the operator's own preview link goes out at build-done, once the preview opens hydrated with no error, and never waits on review or proof (`link-first-look-rounds`).
- Reviewer: a change whose brief mandated skills must show those invocations in
  the transcript — missing evidence is a quality failure, send back.
- Thread close-out (`routing` § Thread close-out): a mandated skill not loaded on relevant work is a defect to log;
  any mandated-skill zero on relevant work is a defect to log.
