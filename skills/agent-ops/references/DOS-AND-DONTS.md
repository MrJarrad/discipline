# agent-ops — Dos & Don'ts

The quick reference beneath the skill. When applying `agent-ops`, these are the observable
behaviours that separate a change that makes the system better from one that just *reads*
better.

## Do
- **Diagnose from real runs first** — name the failure mode and the file that owns it before editing.
- **Change one lever at a time** — skill *or* prompt *or* model, never two in a pass.
- **Gate every change with an eval** — GREEN *and* a baseline that shows it discriminates.
- **Turn each correction into a case** — so the gate catches the regression next time.
- **Name what makes it live** — a merge is not live: the plugin release and the setup-script refresh are (`release-deploy` RELEASE-PATH).
- **State the per-use cost when you tighten a gate**. A PR about a gate or guard carries `Per-use cost: <calls one use takes now, and before>`. A check costing more than a few calls needs a cheaper evidence source (DISC-315: one open-PR lookup).

## Don't
- **Don't ship a mechanism change un-evaluated** — "reads better" is not evidence.
- **Don't weaken a case to force GREEN** — fix the source file or return `next: parent`.
- **Don't tune the skill and swap the model together** — you lose attribution and can't gate it.
- **Don't tighten a gate round by round without pricing a use** — each added requirement multiplies the calls a job pays; the guard that cannot be passed in one thread has failed its job.
