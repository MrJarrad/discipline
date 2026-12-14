# Product walk: a product or competitor review

A review of a product (to match it, replace it or learn from it) walks the product itself, and
it is design research as much as a feature list: how the product is laid out and operated is
what we would build. Its API, docs and marketing are sources about the product; they fill in what
a screen cannot show (limits, data model, pricing) and never stand in for walking a screen.
Why: Tally's Umami review (TY-7, 13 Dec 2026) read only the API, and the screen walk that
followed (TY-28, 14 Dec) was briefed to fill a parity list, so it recorded Umami's sidebar,
panel tabs, change pills and filter bar as observations and Tally's plan never took them up.

## 1. Inventory before walking

List every page reachable from the navigation, footer, account and settings menus, then each
section and function on each page: filters, date ranges, reports, exports, sharing, settings
screens, integrations, empty and filled states. One ledger row each (`quality` § The coverage
ledger). The walk is done when every row is walked or marked not covered.

## 2. What each page records

Per page and state: a screenshot, then in words its **structure** (navigation pattern, regions and
their order, panels), every **control** (what it is: tabs, toggle, pill, picker, button; what it
does when used) and every **interaction** (what responds and how: a row that filters, a drawer, a
period that steps). The features a page offers are recorded with them, never instead of them.

**Every control is used, not looked at.** A screen at rest hides what its controls show: the walk
of 14 Dec read Umami's pages at rest and missed its open dropdowns, menus, hovers and popovers.
Each page runs `capture-states.mjs` (STAGE1-ARTIFACTS.md § Interaction states): every kind of
control in each state it has, rest, hover, focus, open (the panel, an item hovered, the selected
item), selected, filled and loading, as screenshots, paint changes and insets in `states.json`, and
every kind of data mark (a chart node, bar or row) hovered and picked, with what it drew. Where the
product's source is public (Umami's is), read the component behind each control and chart too: it
names the states and props a screen may never show.
Empty states need a record with no data: open them on a fresh test record (§ 3) and add their
screenshots beside the file. A state the product does not have is written down as absent; one the
walk could not reach is a ledger row marked not covered, with why.

Every page runs the full Stage 1-4 pipeline, signed-in pages included (§ 3). The walk is filed as
one capture under `references/<name>/` with its reference note, like any design reference.

## 3. Signed-in screens

Without a profile the capture scripts launch a fresh, signed-out Chromium, so on a signed-in
screen they record the login page. `capture-states.mjs --profile <dir> --headed` keeps a browser
profile on disk: the first run opens the product's sign-in, he signs in once (on the Mac, in a
Remote Control session started from the thread, routing `MAC-JOBS.md`, only after he says he is
ready, s67), and every later run reuses it. A profile signs in to a test account where the
product has one; it lives outside every repo and the vault. Where a screen cannot be scripted (a
second factor each time), the session drives his own signed-in Chrome (Claude in Chrome or
computer use) to open each screen and put every control through the same states, and those rows
say `browser-walked`. Functions are exercised on test data (a throwaway site or record, as TY-7
did), never on settings that touch real visitors.

## 4. It ends in Calls

The walk ends with the capture's `## Calls` (SKILL.md Stage 4): one adopt, improve or skip per
page, navigation pattern, panel control and kind of control in `states.json`, its states included
(the vault's `reference-calls-check.mjs` refuses a note that leaves a kind out), judged against the product it serves as it is today,
each adopt or improve filed as a row in that product's backlog. A brief that names a list for the
walk to fill (a parity list, a feature count) does not narrow it: that list is one reader of the
Calls.

## 5. Coverage leads the answer

The review opens with pages, sections and functions walked as N of M, then each one not covered
and why (no access, plan-locked, would touch live data), then the Calls with their row ids. A gap
the operator learns of by asking is a defect.
