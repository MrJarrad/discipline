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
does when used; its states) and every **interaction** (what responds and how: a row that filters,
a drawer, a period that steps). The features a page offers are recorded with them, never instead
of them. Public pages run the full Stage 1-4 pipeline; signed-in pages, which the scripts cannot
reach, get the screenshots and these notes. The walk is filed as one capture under
`references/<name>/` with its reference note, like any design reference.

## 3. Signed-in screens

The capture scripts launch a fresh, signed-out Chromium and take only a URL, so on a signed-in
screen they record the login page. Signed-in screens are walked in his own signed-in Chrome on
the Mac, in a Remote Control session started from the thread (routing `MAC-JOBS.md`): it starts
only after he confirms he is signed in (s67), and drives his Chrome (Claude in Chrome or computer
use) to open each screen, screenshot it and exercise each function. Functions are exercised on
test data (a throwaway site or record, as TY-7 did), never on settings that touch real visitors.
These rows say `browser-walked`.

## 4. It ends in Calls

The walk ends with the capture's `## Calls` (SKILL.md Stage 4): one adopt, improve or skip per
page, navigation pattern and panel control, judged against the product it serves as it is today,
each adopt or improve filed as a row in that product's backlog. A brief that names a list for the
walk to fill (a parity list, a feature count) does not narrow it: that list is one reader of the
Calls.

## 5. Coverage leads the answer

The review opens with pages, sections and functions walked as N of M, then each one not covered
and why (no access, plan-locked, would touch live data), then the Calls with their row ids. A gap
the operator learns of by asking is a defect.
