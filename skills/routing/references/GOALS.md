# Goals: writing them, tasking from them, and showing the result

One home for how a goal is written, how threads are tasked from it, and what the operator is shown. It extends `doer-rules.md` § Work from the goal; it adds no rule to the always-read files.

## Writing a goal

A goal is an outcome in the operator's own words, then the facts around it. Claude drafts; the operator sets the outcome line. Goals Claude writes alone come out too narrow: a goal that names only what Claude can already measure is met while the problem is not.

1. **Outcome, in his words.** One sentence of what a person experiences or what changes. *"A visitor feels no difference in performance with Time Circuits on."*
2. **Start from what is settled.** Read the project brief and rulings first and never re-ask a fact they hold (for example, Time Circuits is desktop-only).
3. **Audience and reference device, with a buffer.** Name the realistic audience and the device they use (a mid-range laptop a few years old), then set the bar below it so it still holds on a weaker one.
4. **Fixed:** what must not get worse (scrolling, the arrival and landing, interactions, no idle fan or heat).
5. **Can flex:** what may cost more if the experience gets better (load time can grow; loading everything up front beats an experience that suffers).
6. **Does not count:** hiding the effect, lowering its quality, or any other lever the rulings refuse. A measure that moves this way has not moved.
7. **Two or three measures,** one per way a person would feel it fail, each with a target and a number now ("unmeasured" is a number; the first task is to take it).
8. **Widening test:** could every measure hit its target and he still be unhappy? Then a measure is missing.
9. **Never task-shaped.** "Fix the decode frame" is a task under a goal.

## Tasking threads from a goal

- Every thread names the goal it serves. A task that serves no goal is questioned before it starts.
- **Routes before bets.** Map the routes at every scale: fix the current build, rework it, or rebuild on a different foundation (GSAP, WebGL). Cost each route by testing and verification effort, never build time. Prototype the top routes on the same props and tokens so they compare like for like, and measure them on the reference device. The operator picks the route.
- **Escalation.** If two bets do not move a measure, the next step is a wider route, never a third patch.
- **Done means the measure moved, or the cause was disproved.** Never just "merged".
- Numbers come from real data (a script or a run), not from an agent remembering to write them. Each goal has a regular check, with a card for the operator only when it is off track.

## What the operator is shown for review

In this order: **the live link first, and it matters most**; the numbers before and after; one decision, if there is one; nothing about how it was built.

## Build and estimate standards

- **Props and tokens.** Everything is built so colours, dimensions and the like swap through props and tokens (`design-system`; props by default, `dispatch-brief/references/HOUSE-RULES.md`). This is what makes routes cheap to compare and a rebuild cheap to do.
- **Rebuilding is cheap.** A feature rebuilt from scratch takes seconds to hours, and the long part is testing. Estimate and compare routes by testing and verification time, and never use human-scale estimates such as "a week".
