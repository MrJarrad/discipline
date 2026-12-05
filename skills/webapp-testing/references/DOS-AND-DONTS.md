# Webapp Testing — device, motion and flake rules

Beyond SKILL.md: rules for device-faithful and motion proof.

## Do

- **Verify an on-screen claim from pixels** (recording or screenshot at the operator's framing); after one device-vs-headless disagreement, start the next round from the operator's recording and name a device-faithful check (`jhd-device-tests` in cloud).
- **Drive the real gesture.** Navigation, hover and page-transition work is driven with a real mouse (move, dwell, press) in headed Chrome, on the device the brief names.
- **Launch Chromium through `chromiumLaunchOptions()`** (`hooks/scripts/lib/browser-launch.mjs`). Playwright adds `--no-sandbox` to every Chromium launch unless `chromiumSandbox: true`, so a bare `launch()` runs unsandboxed on a Mac and a headed Chrome shows the unsupported-flag banner; the helper turns the sandbox off only inside a Linux container. A Mac run or Mac job script never hard-codes `--no-sandbox`.
- **Measure motion with the clock installed before `goto`**, pause from `page.evaluate(() => Date.now())`, report the subject's x/y travel per run, and read the known answer off a known-good build before trusting a number.

## Don't

- **Don't pass a visual claim on DOM state** (opacity, node identity, `elementFromPoint`) or run a third headless-only round against a device disagreement.
- **Don't pass navigation, hover or transition work on a scripted `a.click()`** — it never hovers, so it skips the state the operator's path sets.
- **Don't install a fake clock mid-session** (it sends `performance.now()` backwards and freezes every move already started) or count an overlap the page's own rule says is invisible.
- **Don't leave a flaky test green.** One pass and one fail on the same code means the wait/mask is wrong; fix it or the test gets muted and stops guarding.
- **Don't trust a dev server after a rebase in its worktree.** HMR does not survive tree rewrites; restart it and verify by a marker in the served output, not a 200 (`process-laws-2026-08-08`).
