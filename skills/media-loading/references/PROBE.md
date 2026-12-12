# media-load-probe.mjs — flag reference

`hooks/scripts/media-load-probe.mjs` (+ `hooks/scripts/lib/media-load-lib.mjs`)
is `media-loading`'s done-when script. This file is the flag reference and
worked examples; the rule and the bar are in `SKILL.md`.

## What it measures

Two independent counts, both must be **0**:

- **paint** — a visible media slot whose crop of that frame's **screenshot**
  classifies as empty, once it's stayed that way long enough to rule out a
  sample landing mid-fade. The signal is what's actually **composited on
  screen**, not the element's own source bitmap — the probe's first cut drew
  the element into an offscreen canvas and read its pixels back (`drawImage`
  + `getImageData`); that samples the SOURCE, so it still read "painted" on a
  slot that's clipped by an `overflow:hidden` ancestor, covered by an opaque
  sibling, `visibility:hidden`, or at `opacity:0` behind a thread (the holding-page
  precedent: "screenshot + pixel region-stats"). The method, per sampled frame:
  1. Take a full-page screenshot (`page.screenshot()`), decoded by
     `lib/png-lib.mjs` (Node's built-in `zlib` only — no image-processing
     dependency added to consuming repos).
  2. For each on-screen `<img>`/`<video>`, intersect its own rect with the
     viewport and every ancestor whose computed `overflow-x`/`overflow-y` is
     `hidden`/`clip`/`auto`/`scroll` (`clippedVisibleRect`, `lib/media-load-
     lib.mjs`) — `null` (nothing left visible) or a `visibility:hidden`
     element counts as empty immediately, no pixels sampled.
  3. **Skip a trivial edge sliver, but only when it's actually in motion**
    : if the on-screen (clipped) area is a
     NONZERO but small share (under `--min-visible-area`, default `0.15`,
     i.e. 15%) of the element's own natural rect, AND the element's rect has
     actually MOVED since the previous frame it was seen in, it's excluded
     from judgment — a tile transiting the viewport edge during a fast drag
     shows only a hair of its own operator-approved edge fade, not a real
     half-painted tile. A **static** sliver — the first frame of any session,
     `load`, or an unchanged rect — is never exempted: a genuinely blank tile
     sitting at the fold at load would be silently hidden by it. An element with **zero** visible area
     (fully clipped by an ancestor, or `visibility:hidden`) is never exempted
     by this either way — that's still a hard defect, **when its clip frame
     is in view**. An element whose clip frame is wholly outside the viewport
     (a parallax picture whose frame scrolled above it while the hidden
     overhang still crosses it; a header rising from below the fold) shows
     nothing and is not judged (`isClippedOutOfView`). The gap scan
     likewise uses each element's clipped rect and counts visible text blocks
     as covering, so a text block between two media is not a gap. A text block
     inside a `position: fixed` ancestor (a skip link at rest, a footer nav) is
     never covering: it overlays the page, and counted it would anchor a column
     and make ordinary row spacing read as a hole.
  4. Crop that rect (scaled to the screenshot's own pixel size) out of the
     decoded image (`cropRegionPixels`).
  5. Classify the crop painted once EITHER (a) more than
     `--min-painted-fraction` (default `0.05`, i.e. 5%) of its pixels differ,
     past `--color-tolerance` (default `8` per RGB channel), from every named
     empty colour — the page's own computed `background-color` plus any
     `--placeholder-colors` — OR (b) the crop's luma standard deviation
     crosses `--min-painted-stddev` (default `10`) AND its
     largest single-step luma jump between spatially-adjacent pixels crosses
     `--min-structure-edge` (default `20`): real media almost
     always has internal structure (edges, shading, detail) a flat swatch
     never does, even when most of its area happens to be close to the
     background (a white product shot, a dark-framed video) — but a smooth
     gradient/shimmer LOADING SKELETON also has real spread without being
     real content, so path (b) requires a genuine edge too, never spread
     alone. This is an OR alongside (a), so it only ever rescues a false
     EMPTY, never masks a real one.
  6. **Debounce against the page's own entrance fade**: a
     blank, non-sliver-exempt slot only counts once it's stayed that way for
     `--arrival-window-ms` (default `300`, strictly past the fling session's own 250ms sampling cadence, so a single sample can never cross it alone)
     decode-gated fade) of running wall-clock time — tracked per element
     across frames (`classifyEmptyAcrossFrames`, keyed by `src`/`currentSrc`)
     — never on the single frame that happens to land mid-fade. `load`'s
     fixed-frame check always debounces at `0` (no session to fade across —
     the bar is real from first paint), so every load-time defect is still
     caught on its very first blank frame.
  Never `.complete`/`readyState` either — those DOM flags read PASS on a
  stuck-at-opacity-0 element whose bytes already decoded (true of DOM state generally).
- **gaps** — a visible region with **no covering DOM element at all**
  (a windowed-mount state update skipped a render during a fast pan, leaving
  a hole with nothing to read paint state from). Gaps use a **per-column**
  model, never a horizontal-line scan (which merges spans ACROSS independent
  columns and flags a column's own real gutter):
  1. Group the frame's visible rects into columns by x-range overlap
     (`groupRectsIntoColumns`) — a masonry stacks each column's own tiles at
     a shared x-position, one above the next.
  2. Within each column (sorted top-to-bottom), the gaps between ADJACENT
     tiles only (`columnInternalGaps`) — never before the first or after the
     last, which is real layout whitespace, not a hole — past
     `--gap-tolerance` (default `24`, anti-aliasing seam floor).
  3. Compare each candidate gap's HEIGHT against the frame's own recurring
     row-gap height — the median across every column's candidate gaps
     (they share the same design token) — via `--gap-width-ratio` (default
     `2`, i.e. a gap must be more than twice the frame's own rhythm to count
     as a genuine hole, never a real row-gap).
  4. Judge it against the page's own **spacing steps** too (DISC-490): the probe
     reads the page's spacing custom properties once (`--space-*`, `--gap-*`,
     `--grid-gap-*`, gutter, margin, stack, inset, declared directly on `:root`/`html`
     in a same-origin stylesheet, resolved to px at the run's viewport; steps over
     400 px are layout sizes and ignored; names with a `letter-`, `word-`, `line-`, `border-`,
     `offset-` or `sidebar-` segment are skipped) and prints them as
     `gap judging: page spacing steps …`. A gap whose height is one step, or one step
     plus the frame's own gutter (the median above), within 1 px for sub-pixel layout, is the
     design's own spacing, never a hole: a 48.6 px paragraph-to-image gap beside 24 px
     gutters is the 48 px step. A gap that fits no step goes to the rhythm rule above,
     so a large section token cannot hide a missing tile. Tokens declared only inside
     `@layer`, `@media` or a cross-origin stylesheet are not read; then the run prints
     `no spacing steps read` and the rhythm rule decides alone.

**One frame, one moment.** Each sample reads the boxes, takes the screenshot, then reads the
boxes again; if anything moved by more than 1 px between the two reads (the page was still scrolling under a
throttled screenshot) it waits 100 ms and retries, and drops the frame after six tries (`dropped=` in the rep line).
**Long runs:** each frame keeps one `painted` verdict per slot and drops the pixel crop, so a `--duration 60000` session fits the default Node heap (it used to run out at 2 GB).
**Drop rule:** a dropped frame is not judged, so a rep is green only if at least one frame was judged and
dropped frames are at most `--max-dropped-share` (default `0.25`) of all samples; otherwise the rep prints
`NOT GREEN` and the run exits 1, whatever paint and gaps read.
**Smooth-scroll sites:** before each frame the probe waits until `window.scrollY` has held within 1 px for `--glide-quiet-ms` (default 150), for at most `--glide-max-ms` (default 2000). A frame whose page is still gliding at that cap is not judged and is counted as `glide-dropped=N` in the rep line (shown only when N > 0), apart from `dropped=`; glide-dropped frames stay out of the `--max-dropped-share` maths, but a rep where every frame glide-dropped is still not green (raise `--glide-max-ms`). A site that eases with transforms instead of moving `scrollY` is not detected. Each judged frame now waits at least one quiet window (default 150 ms), so a long fling run covers fewer frames. `--glide-quiet-ms 0` turns the wait off. Fixture: `lib/fixtures/media-load-probe-glide-fixture.html` (served at `/glide`, `?smooth=0` for native scroll).
Without this a healthy tile read as blank because its box no longer matched the pixels. The gap scan
explains only the whitespace a row layout really covers: a taller neighbour whose top matches the tile above
the gap, and blocks wider than the gap that sit in it. A row neighbour counts only if it ends inside the gap (a column running past the gap's lower edge is a column, not a row). A gap whose longest uncovered run is more than 4× `--gap-tolerance` (96 px at the default 24)
still flags, so a missing tile above or around a full-width heading is still a hole.

## Flags

| Flag | Default | Meaning |
|---|---|---|
| `--viewport WxH` | `390x844` | CSS viewport size. |
| `--dpr N` | `2` | Device scale factor. A Mac frame-rate or smoothness run sets the display's real ratio (`deviceScaleFactor`), never the default. |
| `--interaction load\|scroll\|drag` | `load` | What drives the session. |
| `--browser chromium\|webkit` | `chromium` | Engine. |
| `--channel chrome` | (bundled) | Launch a real installed Chrome instead of Playwright's bundled Chromium — closer to what a reader's own browser does. |
| `--headed` | off (headless) | Show the browser window. Combine with `--channel chrome` for the closest-to-real run this probe supports. |
| `--paced` | off | Opts `scroll`/`drag` into the old short, evenly-spaced crawl (`STEP_PACE_MS`, 500ms/step) — never the default any more, and never proof of fast-motion behaviour on its own (it gives the page's own decode pipeline time to keep up that a real fast fling never grants: on the holding page a paced run read 0 misses where the same session at real fling speed read 16-36). Prints its own caveat note whenever used. |
| `--network fast3g\|slow3g\|none` | `none` | Throttle profile (real CDP bandwidth shaping on Chromium; latency-only approximation on WebKit — no CDP there). |
| `--frames N` | `24` | Sample count for `load`'s fixed-frame mode, or `--paced`'s. |
| `--duration MS` | `0` (off, meaning the default fling length) | For `scroll`/`drag` (not `--paced`), extends the realistic fling/drag **session** — repeated varied-distance gestures, not one smooth crawl — past the default `8000`ms. Round 10's own finding: a short synthetic drag didn't disagree with the operator's real phone until the session ran 60s+ — use `--duration 60000` or longer for the run that closes a job. |
| `--settle MS` | `0` | After the session ends, wait this long and take one final sample — round 13's "first screen settled" check (does a background warm/decode task ever actually resolve once the reader stops moving). |
| `--reps N` | `1` | Repeat the whole run this many times; every rep is printed, never averaged away. |
| `--gap-tolerance PX` | `24` | Minimum candidate gap height (anti-aliasing seam floor) before it's even considered against the frame's own rhythm. |
| `--gap-width-ratio N` | `2` | How much taller than the frame's own recurring row-gap (median, pooled across every column) a column's own internal gap must be before it counts as a genuine hole. |
| `--placeholder-colors "#eee,#f2f2f2"` | (none) | Comma-separated extra "not-yet-painted" colours (a skeleton/loading swatch) the paint classifier treats as empty alongside the page's own computed background colour. |
| `--color-tolerance N` | `8` | Per-RGB-channel slack when matching a cropped pixel against the background/placeholder colours — past PNG anti-aliasing at a tile's own edge. |
| `--min-painted-fraction 0-1` | `0.05` | Share of a slot's cropped pixels that must differ from every empty colour before the slot counts as painted (path a — background-match). |
| `--min-painted-stddev N` | `10` | Luma standard deviation a crop must cross to count as painted via structure alone (path b), rescuing real content that's mostly background-close. |
| `--min-structure-edge N` | `20` | Largest single-step luma jump between spatially-adjacent pixels a crop must ALSO cross before path (b) rescues it — a smooth gradient/shimmer skeleton has real spread but no real edge, so spread alone no longer counts as structure. |
| `--arrival-window-ms MS` | `300` | How long a slot must stay blank (consecutive sampled frames × the drive mode's own cadence) before it counts — strictly past the fling session's own 250ms sampling cadence (`FLING_SAMPLE_EVERY_MS`), so a single sample can never cross it alone; past the page's own approved ~250ms entrance fade either way. Forced to `0` for `--interaction load` (no session to fade across). |
| `--min-visible-area 0-1` | `0.15` | Share of an element's own natural (unclipped) area that must be on screen before its paint state is judged at all — below this AND above 0 AND the element is in MOTION since the previous frame, it's a trivial edge sliver, exempted; a static tile (at rest, on load) at the same small share is judged normally, and exactly `0` visible area (fully clipped/hidden) is never exempted either way. |
| `--header "Name: value"` | (none) | Repeatable. Sent with every request as the browser context's `extraHTTPHeaders`, so it works for chromium, webkit and `--channel chrome` (for a page behind an access token, for example `--header "CF-Access-Client-Id: …" --header "CF-Access-Client-Secret: …"`). Only the header names are printed (`headers sent: …`); values never reach the output. A header not in `Name: value` form stops the run, and so does any `--header*` token that is not exactly `--header` or `--header-file` (a typo would otherwise run unauthenticated). |
| `--header-file PATH` | (none) | Repeatable. One `Name: value` per line (blank lines and `#` comments skipped), merged with any `--header`; use it so an access secret never sits on a command line or in shell history. Refuses a file readable by group or other (`chmod 600` it first); errors name the path or the line number, never the contents. Not checked on Windows. |
| `--max-dropped-share 0-1` | `0.25` | Share of samples that may be dropped for never holding still before the rep stops being green (and `frames=0` is never green). |
| `--glide-quiet-ms N` | `150` | How long `window.scrollY` must hold within 1 px before a frame is judged; `0` turns the glide wait off. |
| `--glide-max-ms N` | `2000` | Longest wait per frame for the glide to land; a frame still gliding then is counted `glide-dropped`. |
| `--help`, `-h` | — | Print usage and exit `0`. Recognised anywhere in argv, including as the URL slot — never navigated to as a URL. |

## Worked examples

Quick load check, both engines:
```
node hooks/scripts/media-load-probe.mjs https://example.com --interaction load --browser chromium
node hooks/scripts/media-load-probe.mjs https://example.com --interaction load --browser webkit
```

Realistic drag session (the DEFAULT shape — no `--paced` needed) with a settle dwell, repeated 3 times, on a real installed Chrome
(not just the bundled one) — the shape that actually caught the holding-page
regressions:
```
node hooks/scripts/media-load-probe.mjs https://example.com \
  --viewport 390x844 --dpr 3 --interaction drag \
  --browser chromium --channel chrome --headed \
  --duration 90000 --settle 3000 --reps 3
```

A headless/bundled-browser run (no `--channel`, no `--headed`) is still worth
running — it's fast and catches the same code-level regressions — but the
probe prints a floor-not-proof note on every such run; don't close a job on
that note alone.

The old short, evenly-spaced crawl is still available (`--paced`), but it is
NOT proof of fast-motion behaviour — it
read 0 paint misses on the same page/session where the default fling read
16-36. Only use it for a quick smoke check between real fling runs; the probe
prints its own caveat whenever a rep used it.

## Proving the classification/gap rules against a live fixture

`hooks/scripts/lib/fixtures/media-load-probe-fixture.html` is a static page
covering every round-1/round-17/round-3 false-pass shape at once — three
healthy columns (a consistent row-gap rhythm) with one genuine missing tile,
plus eight isolated paint cases (opacity-0, covered by a registered
placeholder colour, clipped, `visibility:hidden`, a uniform-colour
placeholder equal to the page background, a white-heavy true negative that
must still read painted, and a smooth gradient loading
skeleton and a shimmer sweep, both real spread with no real edge, that must
both still read empty). Serve it on a real URL (never `file://`) and run the
probe against it:
```
node hooks/scripts/lib/fixtures/serve-fixture.mjs 3241 &
node hooks/scripts/media-load-probe.mjs http://localhost:3241 \
  --viewport 1250x750 --dpr 1 --interaction load --frames 1 \
  --placeholder-colors "#eeeeee" --color-tolerance 40
```
`--color-tolerance 40` here is deliberately generous — it isolates exactly
what the structure-edge bound (`--min-structure-edge`) is for: with this
tolerance, the two skeleton tiles already read empty via the fraction path
alone (mirroring `media-load-lib.test.mjs`'s own isolation of the same OR
condition), so the only thing standing between them and a false PAINTED is
the edge-jump floor. Expect exactly `paint=7 gaps=2` on both
`--browser chromium` and `--browser webkit` (verified live, both engines,
2026-09-27) — 5 real defects plus the 2 skeleton tiles caught (never the
white-heavy true negative), the genuine hole caught (never the healthy 20px
rhythm elsewhere on the page). Kill the server (`pkill -f serve-fixture.mjs`)
when done.

## How the probe judges a slot

The probe never reads `.complete`/DOM presence, which reads PASS on a stuck-at-opacity-0 element with its bytes already decoded (the exact
failure method 3 exists to stop), and never a canvas read of the element's
own source bitmap either (that samples the
SOURCE, not the composited page, so it still reads PASS on a slot that's
clipped by an `overflow:hidden` ancestor, covered by an opaque sibling,
`visibility:hidden`, or at `opacity:0` behind a thread). The paint signal is
a full-page screenshot, cropped per slot to its rect intersected with the
viewport and every clipping ancestor, classified against the page background
and any named placeholder colours **plus internal structure past a real
edge** (a white-heavy real photo or a dark-framed
video can be mostly background-close by colour alone — real content almost
always has edges/shading a flat swatch never does — but a smooth gradient/
shimmer loading skeleton also has real spread without a real edge, so spread
alone is never enough). A slot that's mostly scrolled past the viewport edge,
showing only a trivial sliver of its own natural rect, is excluded from
judgment only while it's actually IN MOTION (moved since the previous frame)
— a static tile at the same small on-screen share, at rest or on load, is
judged like any other slot (never a slot that's fully clipped/hidden either
way — that stays a hard defect). And a blank slot only counts once it's
stayed that way past the page's own entrance-fade duration (`--arrival-
window-ms`, default 300ms — strictly past the fling session's own 250ms cadence, so one sample can never cross it alone) — never on the single sampled frame that lands
mid-fade.
