# Do's and Don'ts — present-for-review

---

## Do

| Do | Why |
|----|-----|
| Quit Capture fully, relaunch `/Applications/Capture.app`, then: *Ready to look. Hairline is off the pills; same fill. Check the bar edges.* | The running signed app is the review surface |
| Wait until the process is gone before relaunch | A stale process is a lying review |
| Web: *Preview ready: Home. [Open preview](https://jarrad.design) Check: 1. The pills have no outline. Say yes, or what's off.* One message, one link (plus the thread link in the project chat), the Check list first, background below | Operator opens the link themselves and sees at once what to judge |
| Block present when Capture is mid-recording | Do not destroy an in-flight recording |
| From a cloud thread, run the native quit and relaunch as a Remote Control session | Cloud cannot quit the operator's app |
| Lead with what to check (where, what to try, what right looks like); one background line below | He is a designer — outcomes, not machinery, and the ask is never buried in explanation |
| Give the design-system token beside every look or motion value an ask, status line or decision quotes: "1.6 s (`--duration-1600`)"; a value with no token says so: "160 ms, no token" (`2026-11-24-s111-values-name-their-token`) | A raw value is a defect under the design-system law, and he asked to see which token it is |
| Add each preview link sent to `coordinator/preview-log.md` the same turn: plain title of what it shows, link, item ID, newest first per project; a link found broken is marked in its title, never dropped (`2026-11-24-s111-preview-log`) | He looks links up again from the preview log and the card's Look link |

---

## Don't

| Don't | Why |
|-------|-----|
| *The hairline pass is in Applications — it isn't signed off until you've looked.* | Sending the operator to find the build is homework |
| Open a new Browser tab/window as the web present step | Operator does not need a thousand new windows to close |
| Send a screenshot instead of the link | A screenshot is not the presentation |
| Open `mac/.build/.../Capture` instead of the signed bundle | Unsigned dev build is not operator sign-off |
| Say "go look at localhost" or "check Applications" | Present means quit+relaunch native or the preview-ready message for web |
| Hold a UI preview link back until review finishes | The operator is first eyes on UI — review runs after his yes and never gates the link |
| Present a partial when the locked table was wider | Partial ≠ the agreed update — spec incomplete |
| Substitute a PR link or diff for the live product | Operator visual sign-off is the running product |
| *Nothing else until you look* or hard-refresh homework | Web present is one preview hyperlink — operator is never mute |

---

## Contrast pair (native — operator packet)

**DO:** Quit Capture, relaunch `/Applications/Capture.app`, then: *Ready to look. Hairline is off the pills; same fill. Check the bar edges.*

**DON'T:** *The hairline pass is in Applications — it isn't signed off until you've looked.*

## Contrast pair (web — operator packet)

**DO:** *Preview ready: Home. [Open preview](https://jarrad.design) Check: 1. The pills have no outline. Say yes, or what's off.*

**DON'T:** Open a new Browser tab/window they have to close, or open with paragraphs of numbers and caveats before the link.

**DO:** Run `live-walk.mjs` against the link he last approved, with the states the change touches on and off; fix every finding or mark it intended and name it in the Check list, then send.

**DON'T:** Walk only the item the round changed, on one viewport, and let him find the header that vanished, the footer on desktop or the bandit with Time Circuits off.
