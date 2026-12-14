# Product walk: a product or competitor review

A review of what a product does (to match it, replace it or learn from it) is a feature walk of
the product itself. Its API, docs and marketing are sources about the product; they fill in what
a screen cannot show (limits, data model, pricing) and never stand in for walking a screen.
Why: Tally's Umami review (TY-7, 13 Dec 2026) read only the API, so layouts, filters and
settings screens were never seen and four features went unchecked; the operator learned it by asking.

## 1. Inventory before walking

List every page reachable from the navigation, footer, account and settings menus, then each
section and function on each page: filters, date ranges, reports, exports, sharing, settings
screens, integrations, empty and filled states. One ledger row each (`quality` § The coverage
ledger). The walk is done when every row is walked or marked not covered.

## 2. What each screen needs

A feature walk needs, per screen and state, a screenshot and a written note of every section and
control and what it does when used. Run the full Stage 1-4 pipeline only on screens the review
also reads as design. Public pages: `capture.mjs` gives the screenshots and geometry. The ruling
that every website reference gets the full procedure (vault `fleet/rulings/reference-database-schema.md`)
binds design references filed under `references/<name>/`; a feature walk is the review's evidence,
filed with the review note, and a screen that is also wanted as a design reference is captured in full.

## 3. Signed-in screens

The capture scripts launch a fresh, signed-out Chromium and take only a URL, so on a signed-in
screen they record the login page. Signed-in screens are walked in his own signed-in Chrome on
the Mac, in a Remote Control session started from the thread (routing `MAC-JOBS.md`): it starts
only after he confirms he is signed in (s67), and drives his Chrome (Claude in Chrome or computer
use) to open each screen, screenshot it and exercise each function. Functions are exercised on
test data (a throwaway site or record, as TY-7 did), never on settings that touch real visitors.
These rows say `browser-walked`.

## 4. Coverage leads the answer

The review opens with pages, sections and functions walked as N of M, then each one not covered
and why (no access, plan-locked, would touch live data). A gap the operator learns of by asking
is a defect.
