---
artifact: documentation
slug: feature-docs
title: <Product> documentation — start here
audience: ai
last_updated: <YYYY-MM-DD>
---

# <Product> documentation — start here

<!-- The one page an agent reads first: what the product is, where it runs, a map of its features,
     and a link to every card. Short, links over prose. Lives at docs/features/README.md. -->

Every feature of <product>: how it behaves now, what the operator ruled, where it lives in the code, and what it connects to. Read this page first, then the card for the feature you are touching.

## Read in this order

1. **This page:** where it runs, the map, the feature list.
2. **[inventory.md](inventory.md):** every entry point (route, command, screen, export), every feature, and the module index that puts each code module under exactly one feature.
3. **The feature's card** in [cards/](cards/). The card is the source of truth for current behaviour and rulings.
4. **[disagreements.md](disagreements.md):** where the code and a ruling differ. Check it before calling anything "as approved".

## Where it runs

<!-- Hosts, app targets, packages or plugin stores, and which one is live. -->

## The map

<!-- A mermaid flowchart: entry points and the features each one reaches. Arrows read "leads to",
     not code imports (those are the inventory's Depends on / Used by columns). -->

## Features

<!-- One link per card: [`<feature-slug>`](cards/<feature-slug>.md). Every feature has a card. -->

## Writing or updating a card

- Copy the discipline plugin's `skills/doc-formats/templates/feature-docs/CARD.template.md` to `cards/<feature-slug>.md`. The slug is the feature's name in the inventory.
- Names are the code's and Figma's own. Rulings are quoted verbatim, with the date and the vault path. A reading by an agent is never a ruling.
- A change to how a feature behaves updates its card in the same PR, and adds a row to its Changelog. The merge gate checks this; `Card: no change — <reason>` in a commit message exempts, and the reviewer reads the reason.
- Found a place where the code and a ruling differ? Add it to the card and to [disagreements.md](disagreements.md). Never resolve it silently.
- A new module gets a row in the inventory's module index under its feature, in the same PR.

## Sources

- Behaviour: the code on `main` (this repo).
- Rulings: the vault (`MrJarrad/jhd-vault`), mainly `projects/<name>/decisions/` and `fleet/rulings/`.
