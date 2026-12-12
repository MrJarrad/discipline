# Do's and Don'ts — JHD web (`@jhd/design-system`)

---

## Do

| Do | Why |
|----|-----|
| Reference a **semantic token** for every colour (`bg-background`, not `bg-white`) | The name survives a rebrand; the hex doesn't |
| Pull the **value from the scale** — radius from the one root, spacing from the 4px scale, type from the four roles | One source per axis; derive, don't hand-pick |
| Reach for the **correct** semantic token, not the nearest-looking one | A `muted-foreground` that happens to match isn't a real `warning` |
| Handle dark mode by **variable swap** — components reference tokens and inherit the flip | Dark is a value swap, not a per-component restyle |
| Install the component **from the system** (`npx shadcn add …`) before building | Never hand-roll a primitive the set already ships |
| Propose a **new token/component** with rationale when the contract lacks the value | System changes are deliberate, not silent inlines |

---

## Don't

| Don't | Why |
|-------|-----|
| Hardcode a **hex / oklch / bare `bg-zinc-500`** in shipped UI | A raw value is a bug, not a shortcut |
| Write a raw **`rounded-[7px]` / `p-[7px]` / `z-50` / `shadow-md`** | Off-scale values drift; use the scale / role token |
| Add a **`dark:` colour override** to fix a component's base look | That's the tell you skipped a token |
| Reuse a **`--chart-N`** hue as a semantic colour | Categorical ≠ semantic |

---

## Branch-specific

### When you find a raw value

**Do:** Name the nearest token (semantic colour by role/value; radius/spacing by nearest scale step; shadow/z by role), and keep the fix on-system.

**Don't:** Quietly leave it, or map it to the nearest-*looking* token when the correct *semantic* one differs.

### When a component needs a state the system does not define

**Do:** An on/off toggle uses the Action's **activated** state; a fill the system lacks (a 60%→solid "open" fill) is flagged to the operator, and a wanted one (pressed) is added to the system.

**Don't:** Keep a persistent fill built outside the system because it looks fine, or ship a one-off pressed style only in product code.

### When the contract genuinely lacks the value

**Do:** Flag it as "extend the system" with a rationale + where else it's reused; add the token, then reference it.

**Don't:** Inline the one-off value and move on — the next screen will want it too.
