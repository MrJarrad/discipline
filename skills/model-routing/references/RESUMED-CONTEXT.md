# Resumed context is a hidden token multiplier

Budget **per fresh dispatch**, not per resume: a resumed agent pays full inference cost
against its entire prior transcript on every turn, so the same task grows slower and
pricier with each resume with no change in the task's own size (`fresh-context-per-task`,
2026-09-16). When to resume and when to start fresh: `routing` BATON § Resume vs fresh.
