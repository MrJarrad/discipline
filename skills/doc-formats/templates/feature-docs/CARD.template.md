---
artifact: documentation
slug: <feature-slug, as in inventory.md>
title: <feature name, 1:1 with the code or Figma name>
audience: ai
last_updated: <YYYY-MM-DD>
---

# Card — <feature name>

<!-- A card is the one page an agent reads before touching, briefing or asking about this feature.
     Keep it short: plain words, one fact per line, links over prose. Names are the code's and
     Figma's own (component, prop, class, token, route); never a coined label. Every behaviour line
     is backed by code you opened (path:line in the Code section) or a test; no "should". -->

## Summary

<!-- One line: what a person sees or does. -->

## How it behaves now

<!-- Numbered, plain words, as built on main today. Split by breakpoint, platform or state where it
     differs. Say what turns it off (reduced motion, no script, a setting, an unsupported host). -->

1.

## Rulings

<!-- The operator's words verbatim, newest first: date, ID, quote, vault path. A ruling that a later
     one replaces is struck through with the replacing ID named. A thread's or agent's reading is
     never listed here as a ruling. -->

| Date | ID | Operator, verbatim | Vault |
| --- | --- | --- | --- |

## Code

<!-- Entry points only: the component or module that owns the behaviour, with path:line. Styles too. -->

| Part | Where |
| --- | --- |

## Connects to

<!-- Depends on: what this feature needs to work. Used by: what breaks or changes if this changes.
     Both from imports (inventory.md) plus runtime links that imports do not show (shared data
     attributes, CSS hooks, events, messages). Link other cards when they exist. -->

- **Depends on:**
- **Used by:**
- **Runtime links (not imports):**

## Design system

<!-- Tokens with their resolved values (never a name alone), motion atoms, components and their
     states. "N/A" for a product with no UI. -->

| Token / atom | Resolved value | Used for |
| --- | --- | --- |

## How to test it

<!-- The tests that pin this behaviour, and one manual check a person can run (a preview, a build). -->

- **Tests:**
- **By hand:**

## Open disagreements

<!-- Code vs ruling, listed, never silently resolved. Also in disagreements.md. "None found" is a
     valid entry. -->

-

## Changelog

| Date | Change |
| --- | --- |
| <YYYY-MM-DD> | Card created |
