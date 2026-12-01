---
artifact: documentation
slug: feature-inventory
title: <Product> inventory — every entry point, feature and module
audience: ai
last_updated: <YYYY-MM-DD>
module_root: "<prefix of every module-index path, e.g. src/ or empty for the repo root>"
module_dirs: <comma-separated folders under module_root the merge gate watches, e.g. components, lib>
---

# Inventory — every entry point, every feature, every module

<!-- The table the merge gate reads (discipline hooks/scripts/card-gate.mjs). Built from main at <sha>.
     module_root and module_dirs above set what the gate watches: a code change under
     <module_root><dir>/ needs its feature's card in the same PR, and a module with no row below fails. -->

Built from `main` at <sha>.

## Entry points

<!-- Routes, commands, screens, plugin menus or exports: what a person reaches, and the features each puts in front of them. -->

| Entry point | What it shows or does | File | Features |
| --- | --- | --- | --- |

## Features

<!-- One row per feature, named by its code name. Depends on / Used by are import edges between features. -->

| Feature | One line | Entry points | Depends on | Used by | Card |
| --- | --- | --- | --- | --- | --- |

## Where each feature's rulings live

| Feature | Vault paths |
| --- | --- |

## Module index

<!-- Every non-test module under the watched folders, under exactly one feature. Paths are relative to
     module_root. `shared` holds utilities with no behaviour of their own (no card needed). Keep the
     heading shape exactly: ### `feature-slug` (count). -->

### `<feature-slug>` (1)

| Module | Role |
| --- | --- |
| `<path relative to module_root>` | |

### `shared` (0)

| Module | Role |
| --- | --- |
