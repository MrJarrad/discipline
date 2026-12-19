#!/usr/bin/env node
// live-walk — the walk before any UI preview link reaches the operator (DISC-471; ruling
// 2026-10-18-live-walk-before-look-links, rewritten 11 Dec 2026).
// Why. The old walk was prose: drive the preview with real gestures and check "each item of the round". It
// looked only where the change was, on one viewport, in one state, judged by the agent that built it, and only
// for interactive or motion work. In one week Jarrad then found, on links that had "passed": a tappable element
// with no pointer cursor, a header that vanished after a hover change, a footer fix checked on mobile when he
// meant desktop, a board that landed off-centre after a fix, and a bandit entering with Time Circuits off.
// What it does. Drives the preview AND a base (the link he last approved for this work, else main's preview) the
// same way, in desktop and mobile, in every combination of the states named with --state, through the same
// stops: load, pointer over every control, scroll down with a trackpad stream to the middle and the bottom,
// mouse notches back to the top. At every stop it records every landmark, heading, media element, control and
// named element, then reports, without being told where to look:
//   cursor    a control (link, button, role, onClick handler) without a pointer cursor
//   overflow  the page scrolls sideways
//   error     an uncaught page error
//   vanished  shown on the base, not shown on the preview (the header, a footer at one width)
//   appeared  shown on the preview, not on the base (an entrance in the wrong state)
//   moved     shown on both, in a different place (a landing off-centre); elements that shift together are one finding
//   resized   shown on both, a different size; what sits inside it is still checked for moves
//   (stacking: a pinned or landmark element another layer paints over counts as not shown)
//   inset     text, an icon or a small box sits closer to the painted edge of the box it is in than the page's
//             spacing step allows (a chevron against a select's border, buttons touching a canvas's edge), at load
//             and inside each open overlay (lib/inset-lib.mjs, DISC-517)
//   drawn     a canvas paints differently from the base (WebGL scenes the DOM cannot see), live cells masked
// Then it opens every kind of overlay on the preview (an opener: aria-haspopup, or aria-expanded=false with
// aria-controls), with a real click or tap, films the opening and the closing frame by frame, and reports:
//   cursor    a control inside the open overlay (its close above all), or the panel where a press closes it,
//             without a pointer cursor
//   flash     a frame lighter or darker than both where the opening or closing started and where it lands
//   snap      a change that was easing along, then jumped the rest of the way in one frame
//   lingers   once closed, the page does not paint as it did before it opened (a glow left lit)
//   stuck     the overlay did not close with its close control, the opener or Escape
//   dead      an opener that opened nothing
// And on a desktop it comes over one element of each kind that has a hover (a :hover rule or an enter handler,
// biggest first: a grid of gallery cards is one kind) from just outside it, films the pointer coming over and
// leaving, and reports flash, snap and lingers (still painting differently once the pointer has gone) the same way.
//   unwalked  a hover or an overlay the walk could not finish (it threw, or the page went somewhere else), or one past
//             the most it films a page: said, never passed over (a kind past the most is cleared by raising the
//             most, never by --intended)
// A film finding the base shows too, and no worse, came with the base: it is listed and does not hold the link.
// Each finding has a stable id. Fix it, or, when it is the change the link is for, pass its id to --intended
// and name it in the link's Check list. The result is written where every session of the project reads it, and
// `preview-link-gate` refuses a stamped preview link until a walk of the commit it serves has nothing unaccounted.
//   node live-walk.mjs --url <preview link> [--base <url>] [--state name=on,off]... [--intended id,id] [--out dir]
//   node live-walk.mjs --verify --url <preview link>      (the send gate's question: walked, nothing unaccounted?)
// Exit 0 nothing unaccounted · 1 findings to fix or mark intended (or kinds past its limit to film) · 3 could not load or read.
// Reopened 14 Dec 2026: on one thread after 1.250.0 Jarrad still found a Glossary close without a pointer cursor,
// flashes entering and leaving Read view, gallery blur that snapped, and a Time Circuits glow lingering after an
// overlay closed. The walk never opened an overlay, so none of it was in front of it.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng } from "./lib/png-lib.mjs";
import { loadRoutes, defaultBase, walkRequired } from "./lib/preview-routes.mjs";
export { walkRequired, defaultBase };
import { chromiumLaunchOptions } from "./lib/browser-launch.mjs";
import { readInsetsInPage, insetFindings, measureNativeArrows } from "./lib/inset-lib.mjs";

export const EXIT = { OK: 0, FINDINGS: 1, UNREADABLE: 3 };
export const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844, isMobile: true, hasTouch: true },
];
export const MOVE_PX = 4; // a shift smaller than this is sub-pixel layout noise
/** A control's cursor says it can be pressed: the hand, a drag or zoom affordance, or a designed cursor image. */
export const POINTERS = /^(pointer|grab|grabbing|zoom-in|zoom-out|url\()/;
const GRID = { cols: 16, rows: 10 }, CELL_DIFF = 14; // drawn content: a cell differs when its mean channel delta passes this
const MAX_HOVERS = 40, GESTURE_MS = 8000;
/* Overlay films: a frame's cells (FILM.cols x FILM.rows), each read as its mean red, green and blue and its
   contrast (the spread of its brightness, which a blur lowers while the means hold). */
export const FILM = { cols: 24, rows: 15, live: 10, stepMs: 32, netMs: 5000, idleFrames: 4, minMs: 400, quietMs: 300, flash: 40, flashMs: 250, flashCells: 2, snapMin: 12, snapRatio: 3, snapCells: 2, linger: 14, baseSlack: 1.5 };
/* At most this many hover kinds (biggest first) and overlay kinds (in reading order) are filmed a page; any past it is
   named as unwalked, never passed over, and holds the link until the limit covers it (never --intended: nothing was
   filmed to intend) (DISC-552: at 6, the older portfolio build's Profile hover fell off the preview's list unsaid
   once its header link showed at every load, while the base still filmed it). */
const MAX_HOVER_FILMS = 12, MAX_OVERLAYS = 8, MAX_OVERLAY_HOVERS = 20, FILM_MAX_MS = 2500, IDLE_MS = 500, SETTLE_MS = 8000, OPEN_WAIT_MS = 4000;
const SETTLE_SLACK = 1; // a cell's mean channel may differ by this between two pictures of a page at rest (settleHeld)
const T0 = Date.now();
const log = (m) => { if (process.env.LIVE_WALK_DEBUG) console.error(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${m}`); };

const host = (url) => { try { return new URL(url).hostname; } catch { return ""; } };
/* walkRequired and defaultBase read each project's brief (preview-stamp, preview-base; lib/preview-routes.mjs, DISC-545): a
   stamped branch preview is walked against its project's main preview, and main's own preview is never walked. */

/** --state "time-circuits=on,off" ... → every combination, as query params ({} when none). */
export function stateCombos(specs = []) {
  let combos = [{}];
  for (const spec of specs) {
    const [name, vals] = String(spec).split("=");
    const values = (vals ?? "").split(",").map((v) => v.trim()).filter(Boolean);
    if (!name || !values.length) throw new Error(`--state ${spec}: write it as name=value,value (e.g. time-circuits=on,off)`);
    combos = combos.flatMap((c) => values.map((v) => ({ ...c, [name]: v })));
  }
  return combos;
}
export const stateLabel = (s) => Object.entries(s).map(([k, v]) => `${k}=${v}`).join("&") || "default";

/** The URL a side loads: its own origin (and path, when the base names one), the preview's path and query, the state. */
export function sideUrl(previewUrl, sideOrigin, state) {
  const p = new URL(previewUrl), s = new URL(sideOrigin);
  const u = new URL(s.pathname !== "/" ? s.href : p.pathname + p.search, s.origin);
  for (const [k, v] of Object.entries(state)) u.searchParams.set(k, v);
  return u.href;
}

/** Stable across runs: the same problem in the same viewport and state keeps its id, at whichever stops it shows. */
export const findingId = (f) => createHash("sha1").update([f.kind, f.viewport, f.state, f.key].join("|")).digest("hex").slice(0, 8);

/** One finding per problem: the same kind, element, viewport and state seen at several stops is one row naming them. */
export function foldStops(findings) {
  const rows = new Map();
  for (const { touch, ...f } of findings) {
    const k = [f.kind, f.viewport, f.state, f.key].join("|");
    const had = rows.get(k);
    if (had) { if (!had.stops.includes(f.stop)) had.stops.push(f.stop); }
    else rows.set(k, { ...f, stops: [f.stop] });
  }
  return [...rows.values()].map(({ stops, ...f }) => ({ ...f, stop: stops.join(", ") }));
}

/* ---- the page's time, held during a film (installed in the page before its own scripts run) ---- */
/** Until a film holds it, the page's clock is its own: every call passes straight to the browser's. While held,
    performance.now, Date.now, requestAnimationFrame and the page's timers stand still and move only when the walk
    steps them (window.__liveWalkTime.step), so a film is the same frames at the same moments of the page's time
    however slowly the machine paints. Released, time carries on from where the steps left it (no jump), and the
    timers and frames still waiting are handed back to the browser. (Playwright's own clock was tried first: once
    installed it drives every frame and timer for the whole walk, and the portfolio's scroll then landed short of
    where its stops are read, 1935 px for 3359 at the middle; this one changes nothing until a film begins.)
    With fromStart (DISC-551), a document starts held at 0 from its first line, so a load runs in the page's time too
    (loadHeld). */
export function installTimeHold({ fromStart = false } = {}) {
  const N = { now: performance.now.bind(performance), date: Date.now, raf: window.requestAnimationFrame.bind(window), caf: window.cancelAnimationFrame.bind(window), st: window.setTimeout.bind(window), ct: window.clearTimeout.bind(window) };
  let held = false, shift = 0, vnow = 0, nextId = 1;
  // Video plays on the machine's clock, not the page's: held, it is paused where it stands (a cut to the next shot
  // mid-film read as a flash on one walk and not the next), and a play() asked for meanwhile waits for the release.
  // Every media element that ever played is known, in the page or not: a canvas draws its film from video elements
  // that are never put in the page, which a search of the document would miss.
  const media = new Set(), known = new Set(), play = HTMLMediaElement.prototype.play;
  const pause = HTMLMediaElement.prototype.pause;
  const all = () => new Set([...known, ...document.querySelectorAll("video,audio")]);
  HTMLMediaElement.prototype.play = function () { known.add(this); if (held) { media.add(this); return Promise.resolve(); } return play.call(this); };
  HTMLMediaElement.prototype.pause = function () { media.delete(this); return pause.call(this); }; // the page's own pause stands
  /* Work the page hands to the browser that finishes on the machine's clock, not the page's (DISC-532): a picture
     decoded off the page, a bitmap made, a font loaded, a response's body read. Each is counted from its start until
     it settles, so the walk's wait before a picture (quiet) lets it land before the page's time moves on. The page
     gets a promise that settles as the browser's did. */
  const work = new Set();
  const counted = (fn) => function (...a) {
    const p = fn.apply(this, a);
    if (!p || typeof p.then !== "function") return p;
    const job = { t0: N.now() };
    work.add(job);
    return p.then((v) => { work.delete(job); return v; }, (e) => { work.delete(job); throw e; });
  };
  for (const [owner, names] of [[window.HTMLImageElement?.prototype, ["decode"]], [window, ["createImageBitmap"]], [window.FontFace?.prototype, ["load"]], [window.FontFaceSet?.prototype, ["load"]], [window.Response?.prototype, ["arrayBuffer", "blob", "json", "text", "formData"]], [window.Request?.prototype, ["arrayBuffer", "blob", "json", "text", "formData"]]]) {
    for (const n of names) if (owner && typeof owner[n] === "function") owner[n] = counted(owner[n]);
  }
  const timers = new Map(); // id -> { cb, args, due (page time), every (ms, interval), native }
  const frames = new Map(); // id -> { cb, native }: every frame goes by our id, so a cancel finds it held or not
  const pageNow = () => (held ? vnow : N.now() - shift);
  performance.now = () => pageNow();
  const epoch = N.date() - N.now(); // the wall clock at performance.now() 0, read once: Date moves exactly as the page's time
  Date.now = () => Math.floor(epoch + pageNow());
  // new Date() reads the same clock; with arguments it is the browser's own.
  const RealDate = Date;
  window.Date = new Proxy(RealDate, { construct: (T, a, nt) => Reflect.construct(T, a.length ? a : [RealDate.now()], nt) });
  // An event's timeStamp is on the same clock (a hover's pace gate compares the two).
  const stamp = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
  if (stamp?.get) Object.defineProperty(Event.prototype, "timeStamp", { ...stamp, get() { return held ? vnow : stamp.get.call(this) - shift; } });
  // A callback that throws is the page's error, reported as the browser would, never the walk's: the rest still run.
  const call = (fn, ...args) => { try { if (typeof fn === "function") fn(...args); else (0, eval)(String(fn)); } catch (e) { N.st(() => { throw e; }, 0); } };
  let depth = 0; // timers set from inside a timer, as the browser counts nesting
  /* A beat (DISC-535): a timer that re-arms itself with the same wait, or a frame that asks for the next, counts
     how many times it has in a row. From STEADY on it is the page's steady pulse (a clock, a poll, a frame loop),
     and the settle before a film does not wait for it (scheduled with beats: false): on a page with one, every
     settle ran its full 8 s. A film still does: a frame loop or a poll can carry a change the input set going
     (review of #397 at 6132d79, red 1: a fade a frame loop starts 500 ms after the pointer came was not filmed). */
  const STEADY = 3;
  let running = null; // the timer or frame whose callback is running
  const arm = (id, t) => { t.native = N.st(() => fire(id), Math.max(0, t.due - pageNow())); };
  const fire = (id) => {
    const t = timers.get(id);
    if (!t) return;
    // An interval does not catch up in a burst after a slow stretch, as the browser's does not.
    if (t.every != null) { t.due = Math.max(t.due + t.every, pageNow() + t.every); if (!held) { t.left = null; arm(id, t); } } else timers.delete(id);
    depth++; const was = running; running = t;
    try { call(t.cb, ...t.args); } finally { depth--; running = was; }
  };
  const add = (cb, ms, args, every) => {
    // The browser's clamp: from the fifth nested level a timer waits at least 4 ms. Held, a timer that re-arms
    // itself at 0 ms would otherwise fall due forever within one step.
    const wait = Math.max(depth >= 4 || held ? 4 : 0, +ms || 0);
    const id = nextId++, t = { cb, args, wait, due: pageNow() + wait, every: every == null ? null : Math.max(4, every) };
    t.beat = every == null && running?.every === null && running.wait === wait ? running.beat + 1 : 0;
    timers.set(id, t);
    if (!held) arm(id, t);
    return id;
  };
  const clear = (id) => { const t = timers.get(id); if (t) { N.ct(t.native); timers.delete(id); } };
  window.setTimeout = (cb, ms, ...args) => add(cb, ms, args, null);
  window.setInterval = (cb, ms, ...args) => add(cb, ms, args, +ms || 0);
  window.clearTimeout = window.clearInterval = clear;
  // Idle callbacks are timers on the page's clock too (a held page is never idle on the machine's).
  if (window.requestIdleCallback) {
    window.requestIdleCallback = (cb, o) => add(() => cb({ didTimeout: false, timeRemaining: () => 10 }), Math.min(50, o?.timeout ?? 50), [], null);
    window.cancelIdleCallback = clear;
  }
  /* A frame the browser runs while time is held (asked for before the hold) waits for the next step instead of
     running at the machine's time; one asked for while held is handed to the browser on release, still by its id. */
  const runFrame = (f, ts) => { const was = running; running = f; try { call(f.cb, ts); } finally { running = was; } };
  const nativeFrame = (id, f) => { f.native = N.raf((ts) => { if (!frames.has(id)) return; if (held) { f.native = null; return; } frames.delete(id); runFrame(f, ts - shift); }); };
  window.requestAnimationFrame = (cb) => {
    const id = nextId++, f = { cb, native: null, frame: true, beat: running?.frame ? running.beat + 1 : 0 };
    frames.set(id, f);
    if (!held) nativeFrame(id, f);
    return id;
  };
  window.cancelAnimationFrame = (id) => { const f = frames.get(id); if (f) { if (f.native != null) N.caf(f.native); frames.delete(id); } };
  /* CSS transitions and animations, held from the page as well: paused where they stand, moved on by the step, and
     finished (their events and promises resolve) once a step reaches their end. The browser's own animation clock
     stands still while time is held (holdTime, DISC-547), so one an input or a handler starts begins at the held
     moment and stays there until it is caught here, however long the input took on the machine's clock. */
  const anims = new Set();
  const catchAnims = () => {
    for (const a of document.getAnimations()) {
      if (a.playState !== "running" || anims.has(a) || !a.playbackRate) continue;
      a.pause(); anims.add(a);
    }
  };
  const moveAnims = (ms) => {
    catchAnims();
    for (const a of anims) {
      const end = a.effect?.getComputedTiming().endTime ?? Infinity, t = (a.currentTime ?? 0) + ms * a.playbackRate;
      const done = a.playbackRate > 0 ? end !== Infinity && t >= end : t <= 0;
      if (done) { anims.delete(a); try { a.finish(); } catch { a.currentTime = a.playbackRate > 0 ? end : 0; } } else a.currentTime = t;
    }
  };
  // The browser's next rendering update (it runs before the frame callbacks it calls), then the tasks its event
  // handlers queued. At most 100 ms: a page the browser does not render (hidden) still goes on.
  const settle = () => new Promise((r) => {
    let done = false;
    const go = () => { if (done) return; done = true; N.st(() => { if (held) catchAnims(); r(); }, 0); };
    N.raf(go); N.st(go, 100);
  });
  Object.defineProperty(window, "__liveWalkTime", { value: {
    /** Catches what an input just started (reading the animations brings style up to date, so a :hover transition
        exists by now) at the held moment, then lets the browser deliver what it started (settle). */
    async catch() { if (held) { catchAnims(); await settle(); } },
    /** After an input or a step, before the picture (DISC-539): the browser hands a page its transition and animation
        events (transitionrun, transitionend, animationend) only at its next rendering update, which comes on the
        machine's clock. An animation a handler starts then (the older portfolio build redraws its card's blurred
        backdrop and fades it in from transitionrun, and clears it on transitionend) ran unheld until the next step
        caught it, so the picture showed it 0, 16 or 32 ms along, a different one each walk, and its start came a
        step late. One rendering update is let through here, its handlers' work run, and anything they started is
        caught at the held moment. */
    settle,
    hold() {
      if (held) return;
      catchAnims();
      vnow = pageNow(); held = true;
      /* The page's steady pulse (an interval, a timer re-armed STEADY times) keeps its phase in held time only
         (DISC-539): its next due otherwise fell wherever the machine's clock had left it, so a 250 ms poll fired 7,
         41 or 241 ms into a film depending on the walk, and one walk in three filmed a card's fade a beat early.
         One that has not beaten since the last hold carries on from where held time left it, so a slow one (a 5 s
         carousel) still turns over a walk of short films (review of #403, amber 1); one that beat on the machine's
         clock meanwhile starts a fresh beat, as a video starts at its first frame. A one-off timer keeps its due:
         an input or a load set it going. */
      for (const t of timers.values()) {
        N.ct(t.native);
        if (t.every == null && t.beat < STEADY) continue;
        t.due = vnow + (t.left ?? t.every ?? t.wait);
        t.left = null;
      }
      for (const v of all()) if (!v.paused) { media.add(v); pause.call(v); }
    },
    /** Moves the page's time on by ms: timers fall due in order, then one frame runs at the new time. */
    step(ms) {
      const until = vnow + ms;
      for (;;) {
        let id = null, best = Infinity;
        for (const [k, t] of timers) if (t.due <= until && t.due < best) { best = t.due; id = k; }
        if (id == null) break;
        vnow = Math.max(vnow, best);
        fire(id);
      }
      vnow = until;
      const run = [...frames.entries()];
      for (const [id, f] of run) { if (f.native != null) N.caf(f.native); frames.delete(id); }
      for (const [, f] of run) runFrame(f, vnow);
      moveAnims(ms);
    },
    release() {
      if (!held) return;
      shift = N.now() - vnow; held = false;
      for (const a of anims) if (a.playState === "paused") a.play();
      anims.clear();
      for (const [id, t] of timers) { t.left = t.due - vnow; arm(id, t); }
      for (const [id, f] of frames) if (f.native == null) nativeFrame(id, f);
      for (const v of media) play.call(v).catch(() => {});
      media.clear();
    },
    /** For a stop's pictures: every video paused at its first frame, so the base and the preview show the same
        picture whenever each was loaded; resume() plays again those that were playing. A video that autoplays
        without play() (the autoplay attribute, in the page) is found in the document. */
    async stillVideos() {
      const vids = [...all()];
      for (const v of vids) if (!v.paused) { media.add(v); pause.call(v); }
      await Promise.all(vids.map((v) => (v.readyState === 0 || v.currentTime === 0 ? null : new Promise((r) => { v.addEventListener("seeked", r, { once: true }); N.st(r, 3000); v.currentTime = 0; }))));
      await new Promise((r) => N.raf(() => N.raf(r)));
    },
    /** Every video the hold paused, put at its first frame (DISC-536). A video plays on the machine's clock between
        films, so each walk met the older portfolio build's yardsale card video at another frame, and under the Profile
        hover's blur it read as a snap on different cells every walk. Held time starts from the same picture. */
    async rewind() {
      // A stream (srcObject) or a video whose start is gone cannot be put back: it is left where it stands.
      const canSeek = (v) => !v.srcObject && [...Array(v.seekable.length).keys()].some((i) => v.seekable.start(i) <= 0);
      const vids = [...media].filter((v) => v.readyState > 0 && v.currentTime !== 0 && canSeek(v));
      await Promise.all(vids.map((v) => new Promise((r) => { v.addEventListener("seeked", r, { once: true }); N.st(r, 3000); v.currentTime = 0; })));
      if (vids.length) await new Promise((r) => N.raf(() => N.raf(r)));
    },
    resume() { if (held) return; for (const v of media) play.call(v).catch(() => {}); media.clear(); },
    /** Lets the tasks already waiting run (a response's body read, a worker's answer handled), on the machine's
        timers: the page's own are held. */
    drain: () => new Promise((r) => N.st(() => N.st(r, 0), 0)),
    /** The page's own work still on the machine's clock (see `counted`), begun within the last maxAge ms. */
    busy: (maxAge = Infinity) => [...work].filter((j) => N.now() - j.t0 < maxAge).length,
    /** What the page has asked to run within the next ms of its time: one-off timers due by then, and, with frames,
        frames it asked for. A film is not over while the page still has something coming (review round 1 of #397,
        amber 2: a hover that answers after 0.4 s ended up in the next film's still pictures and was left out). The
        page's steady beat (a timer re-armed with the same wait, a frame loop: STEADY times in a row) counts unless
        beats is false. */
    scheduled(ms, { frames: f = true, beats = true } = {}) {
      const counts = (x) => beats || x.beat < STEADY;
      let n = 0;
      if (f) for (const fr of frames.values()) if (counts(fr)) n++;
      for (const t of timers.values()) if (t.every == null && counts(t) && t.due <= pageNow() + ms) n++;
      /* A held transition or animation still in its delay (a hover's transition-delay) counts as coming from when it
         would begin, as a timer does (review round 2 of #397, amber 1: a .5 s delayed hover ended its film at 416 ms). */
      for (const a of anims) {
        const at = a.currentTime ?? 0, begins = a.effect?.getComputedTiming().delay ?? 0;
        if (a.playbackRate > 0 && at < begins && begins <= at + ms * a.playbackRate) n++;
      }
      return n;
    },
  } });
  if (fromStart) { shift = N.now(); window.__liveWalkTime.hold(); vnow = 0; }
}

/* ---- the page's workers (installed in each worker the page starts) ---- */
/** How many messages a worker is still working on (DISC-532): each message's handler counts until it returns, and an
    async handler until its promise settles. The portfolio reads its pictures in a worker (fetch, decode, smaller
    copies, then the answer): the walk waited for the download, not the reading, so a hover's picture reached the page
    128 ms into its film on one walk and 750 ms into it on the next. A handler that starts work it does not return or
    await is counted only while it runs; a message it never finishes holds the walk for FILM.netMs at most. It runs
    before the worker's own script (watchWorkers), so a listener the script adds at its top level (as bundled workers
    do: the older portfolio build's geometry and print-sheet workers) and a message posted before the script ran are
    counted too (DISC-534). */
export function installInWorker() {
  if (self.__liveWalkWork) return;
  const busy = new Set(); // when each message still being worked on began
  const wrapped = new WeakMap();
  const track = (fn) => {
    // A listener object's handleEvent counts as a function does, read when the message comes (as the browser does).
    const call = typeof fn === "function" ? (self_, e) => fn.call(self_, e) : fn && typeof fn === "object" ? (self_, e) => fn.handleEvent(e) : null;
    if (!call) return fn;
    if (!wrapped.has(fn)) wrapped.set(fn, function (e) {
      const job = { t0: performance.now() };
      busy.add(job);
      let r;
      try { r = call(this, e); } catch (err) { busy.delete(job); throw err; }
      Promise.resolve(r).finally(() => busy.delete(job)); // a rejection still reaches the worker's own unhandledrejection
      return r;
    });
    return wrapped.get(fn);
  };
  const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(self), "onmessage") ?? Object.getOwnPropertyDescriptor(self, "onmessage");
  if (own?.set) {
    let set = own.get.call(self);
    Object.defineProperty(self, "onmessage", { configurable: true, get: () => set, set(fn) { set = fn; own.set.call(self, track(fn)); } });
    self.onmessage = set;
  }
  const add = EventTarget.prototype.addEventListener, remove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (type, fn, o) { return add.call(this, type, this === self && type === "message" ? track(fn) : fn, o); };
  EventTarget.prototype.removeEventListener = function (type, fn, o) { return remove.call(this, type, this === self && type === "message" ? wrapped.get(fn) ?? fn : fn, o); };
  // Messages begun within the last maxAge ms: one the worker never finishes stops holding the walk after that, as a
  // request left hanging does (review round 1 of #397, amber 1: without it, every picture waited the full 5 s).
  Object.defineProperty(self, "__liveWalkWork", { value: (maxAge = Infinity) => [...busy].filter((j) => performance.now() - j.t0 < maxAge).length });
}

/** The page's side of watchWorkers (an init script, given installInWorker's source): each worker the page starts
    runs installInWorker before its own script. A worker from the network is named in __liveWalkWorkerScripts, and
    the walk adds installInWorker to the top of its script as it arrives (hookWorkerScript); one from a blob is
    started from a blob holding it and then the page's own script (a blob worker's base was a blob already; a module
    one's imports run before it, as they would before any line of its own). */
export function installWorkerHook(src) {
  const Native = window.Worker;
  if (!Native || window.__liveWalkWorkerScripts) return;
  const scripts = new Map(); // script URL: { kind: "module" or "classic", doc }
  /* Workers this document has started: the walk waits until it has been told of each (quiet). Each worker carries
     this document's id, so the walk counts the ones it was told of per document: a hash change or pushState keeps
     the document and its count, a navigation starts both again (review of #397 at ebb9caa, amber 1). */
  let started = 0;
  const doc = Math.random().toString(36).slice(2);
  Object.defineProperty(window, "__liveWalkWorkerScripts", { value: scripts });
  Object.defineProperty(window, "__liveWalkWorkers", { get: () => ({ doc, started }) });
  const hook = `self.__liveWalkDoc = ${JSON.stringify(doc)};\n(${src})();\n`;
  const Worker = function Worker(url, opts) {
    if (!new.target) return Native(url, opts); // throws, as the browser's does
    let at = url;
    try {
      const abs = new URL(String(url), location.href);
      if (abs.protocol === "blob:") {
        // The page's own script, read and started from a blob with the count first: no import or importScripts, which
        // a strict script-src refuses where worker-src allows the blob (review of #397 at 6132d79, amber 1). A read
        // the page's connect-src refuses leaves the worker as it was, asked once it starts.
        const x = new XMLHttpRequest();
        x.open("GET", abs.href, false);
        x.send();
        const lead = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*(["'])use strict\1;?/.exec(x.responseText)?.[0] ?? "";
        at = URL.createObjectURL(new Blob([lead, hook, x.responseText.slice(lead.length)], { type: "text/javascript" }));
      } else scripts.set(abs.href, { kind: opts?.type === "module" ? "module" : "classic", doc });
    } catch { /* the browser's own error, below */ }
    const w = Reflect.construct(Native, [at, opts], new.target);
    started++;
    return w;
  };
  Worker.prototype = Native.prototype;
  Object.setPrototypeOf(Worker, Native);
  window.Worker = Worker;
}
/** Where installInWorker goes in a worker script: after a leading "use strict" (code before it would turn strict
    mode off), else at the top. A module script imports it first, so it runs before the modules the script imports,
    unless the script's own Content-Security-Policy may refuse a data: import (then at the top of its own body). */
export function hookWorkerScript(text, src, { module = false, csp = "", doc = null } = {}) {
  const hook = `${doc == null ? "" : `self.__liveWalkDoc = ${JSON.stringify(doc)};\n`}(${src})();\n`;
  if (module) return !csp || csp.includes("data:") ? `import "data:text/javascript;base64,${Buffer.from(hook).toString("base64")}";\n${text}` : `${hook}${text}`;
  const lead = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*(["'])use strict\1;?/.exec(text);
  return lead ? `${lead[0]}\n${hook}${text.slice(lead[0].length)}` : `${hook}${text}`;
}
/** Each worker the page starts counts the messages it is working on from its first line (DISC-534): the page names
    its workers' scripts (installWorkerHook), and the walk puts installInWorker at the top of each as it arrives.
    Asking the worker once it has started was too late for a listener its script adds at its top level. A worker
    missed both ways (a data: URL) is still asked once it starts. */
export async function watchWorkers(page) {
  await page.addInitScript(installWorkerHook, String(installInWorker));
  // Routed, because a worker fetches its own script: the page's DevTools session never sees that request. Routing
  // turns the browser's HTTP cache off for the page (each side alike; on the portfolio a sweep took 200 s, not 198 s).
  await page.route("**/*", async (route) => {
    const q = route.request();
    try {
      if (q.resourceType() !== "script") return await route.fallback();
      const kinds = await Promise.all(page.frames().map((f) => f.evaluate((u) => window.__liveWalkWorkerScripts?.get(u) ?? null, q.url()).catch(() => null)));
      const named = kinds.find(Boolean);
      if (!named) return await route.fallback();
      const res = await route.fetch();
      if (!res.ok()) return await route.fulfill({ response: res });
      const headers = res.headers();
      const body = hookWorkerScript(await res.text(), String(installInWorker), { module: named.kind === "module", csp: headers["content-security-policy"] ?? "", doc: named.doc });
      delete headers["content-length"]; delete headers["content-encoding"];
      await route.fulfill({ response: res, headers, body });
    } catch { await route.fallback().catch(() => {}); }
  });
  // Counted per document, as the page counts the workers it starts. A worker that carries no document's id (a data:
  // URL, a redirected script) counts for the main frame's document.
  page.__workersSeen = new Map();
  page.on("worker", async (w) => {
    const doc = (await w.evaluate(installInWorker).then(() => w.evaluate(() => self.__liveWalkDoc ?? null)).catch(() => null))
      ?? (await page.mainFrame().evaluate(() => window.__liveWalkWorkers?.doc ?? null).catch(() => null));
    page.__workersSeen.set(doc, (page.__workersSeen.get(doc) ?? 0) + 1);
  });
}

/* ---- what a stop records (installed in the page before its own scripts run) ---- */
/** Runs in the page before its own scripts (also exported, so a test can install it on a page of its own). */
export function installInPage() {
  const clickListeners = new WeakSet(), hoverListeners = new WeakSet(), hoverCursor = new WeakMap();
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (this instanceof Element && /^(click|pointerdown|pointerup|mousedown|mouseup)$/.test(type)) clickListeners.add(this);
    if (this instanceof Element && /^(mouseenter|mouseover|pointerenter|pointerover)$/.test(type)) hoverListeners.add(this);
    return add.call(this, type, ...rest);
  };
  const SIG = "header,nav,main,footer,aside,dialog,[role=banner],[role=navigation],[role=contentinfo],[role=dialog],h1,h2,h3,img,video,canvas,picture,svg[aria-label],button,a[href],[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],summary,select,input,textarea,label,[onclick],[data-name],[data-testid],[id],[aria-label]";
  const CONTROL = "a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],summary,select,label[for],input[type=checkbox],input[type=radio],input[type=submit],input[type=button],[onclick]";
  const LANDMARK = "header,nav,main,footer,aside,dialog,[role=banner],[role=navigation],[role=contentinfo],[role=dialog]";
  const handler = (el) => {
    if (el === document.body || el === document.documentElement) return false;
    if (Object.keys(el).some((k) => k.startsWith("__reactContainer$")) || el._reactRootContainer) return false;
    const k = Object.keys(el).find((x) => x.startsWith("__reactProps$"));
    const p = k && el[k];
    if (p && (p.onClick || p.onPointerDown || p.onPointerUp || p.onMouseDown || p.onMouseUp)) return true;
    return clickListeners.has(el);
  };
  const isControl = (el) => {
    if (el.matches(":disabled,[aria-disabled=true]")) return false;
    if (!(el.matches(CONTROL) || handler(el))) return false;
    const r = el.getBoundingClientRect();
    return r.width * r.height < innerWidth * innerHeight * 0.9; // a full-screen click-to-close layer is not a control
  };
  const candidates = () => {
    const els = [...document.querySelectorAll(SIG)];
    for (const el of document.querySelectorAll("div,span,li,section,article,figure,p,img")) if (handler(el)) els.push(el);
    return [...new Set(els)].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).slice(0, 1500);
  };
  /** Controls on screen now, in reading order: the hover sweep's targets. */
  const controls = () => candidates().filter((el) => { if (!isControl(el)) return false; const r = el.getBoundingClientRect(); return r.width >= 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; });
  const snapshot = () => {
  const vw = innerWidth, vh = innerHeight;
  const uniq = candidates();
  const pinned = (el) => { for (let e = el; e && e !== document.documentElement; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === "fixed" || p === "sticky") return true; } return false; };
  const shownStyle = (el) => {
    let op = 1;
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.contentVisibility === "hidden") return 0;
      op *= +cs.opacity;
    }
    return op;
  };
  const text = (el) => (el.matches("a,button,h1,h2,h3,label,summary,[role=button],[role=link],[role=tab]") ? (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 32) : "");
  const src = (el) => {
    let s = el.currentSrc || el.getAttribute("src") || "";
    try { const u = new URL(s, location.href); if (u.pathname.endsWith("/_next/image")) s = u.searchParams.get("url") || s; } catch {}
    return s ? s.split("?")[0].split("/").pop().slice(0, 40) : "";
  };
  const ownKey = (el) => [el.tagName.toLowerCase(), el.id && "#" + el.id, el.getAttribute("role") && "@" + el.getAttribute("role"), el.getAttribute("aria-label") && "[" + el.getAttribute("aria-label").slice(0, 32) + "]", (el.dataset && (el.dataset.name || el.dataset.testid)) && "{" + (el.dataset.name || el.dataset.testid) + "}", text(el) && '"' + text(el) + '"', src(el) && "<" + src(el) + ">"].filter(Boolean).join("");
  const keys = new Map(), seen = new Map();
  const keyOf = (el) => {
    if (keys.has(el)) return keys.get(el);
    const base = ownKey(el), n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const k = n > 1 ? `${base}~${n}` : base;
    keys.set(el, k);
    return k;
  };
  /** Stacking: a pinned or landmark element on screen that another layer paints over at every sample point
      (its centre and four inset points) is covered. Elements that take no pointer are not judged. */
  const covered = (el, r) => {
    if (getComputedStyle(el).pointerEvents === "none") return false;
    const x0 = Math.max(0, r.left), x1 = Math.min(vw, r.right), y0 = Math.max(0, r.top), y1 = Math.min(vh, r.bottom);
    if (x1 - x0 < 2 || y1 - y0 < 2) return false;
    const pts = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].map(([fx, fy]) => [x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy]);
    return pts.every(([x, y]) => { const hit = document.elementFromPoint(x, y); return hit && !el.contains(hit) && !hit.contains(el); });
  };
  const set = new Set(uniq);
  const rows = [];
  for (const el of uniq) {
    const r = el.getBoundingClientRect();
    const pin = pinned(el);
    const op = shownStyle(el);
    const inView = r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh;
    // A pinned element counts as shown only on screen; one in the flow counts wherever it sits in the page.
    const under = inView && (pin || el.matches(LANDMARK)) && op > 0.05 && covered(el, r);
    const shown = op > 0.05 && r.width >= 1 && r.height >= 1 && (!pin || inView) && !under;
    let parent = null;
    for (let e = el.parentElement; e; e = e.parentElement) if (set.has(e)) { parent = keyOf(e); break; }
    rows.push({
      key: keyOf(el), parent, landmark: el.matches(LANDMARK), canvas: el.tagName === "CANVAS",
      control: isControl(el), cursor: hoverCursor.get(el) ?? getComputedStyle(el).cursor, pinned: pin, shown, inView, covered: under,
      x: Math.round(r.left), y: Math.round(r.top + (pin ? 0 : scrollY)), w: Math.round(r.width), h: Math.round(r.height),
      vx: Math.round(r.left), vy: Math.round(r.top),
    });
  }
  const de = document.documentElement;
  return { scrollY: Math.round(scrollY), scrollHeight: de.scrollHeight, overflowX: de.scrollWidth - de.clientWidth, rows };
  };
  /** One opener per kind of overlay, anywhere in the page, in reading order: the same tag, popup, target and
      class is the same kind (nineteen glossary terms open one Glossary). */
  const openers = () => {
    const kinds = new Set(), out = [];
    for (const el of document.querySelectorAll("[aria-haspopup]:not([aria-haspopup=false]),[aria-expanded=false][aria-controls]")) {
      if (!isControl(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === "hidden") continue;
      const kind = [el.tagName, el.getAttribute("aria-haspopup"), el.getAttribute("aria-controls"), String(el.className)].join("|");
      if (kinds.has(kind)) continue;
      kinds.add(kind); out.push(el);
    }
    return out;
  };
  /* An overlay is what a click on an opener newly shows; its controls are read, its close is found among them. */
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width >= 1 && r.height >= 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  let before = new WeakSet(), opened = new WeakSet();
  const newlyShown = () => candidates().filter((el) => visible(el) && !before.has(el));
  const label = (el) => (el.getAttribute("aria-label") || el.innerText || el.getAttribute("title") || [el.tagName.toLowerCase(), ...el.classList].slice(0, 2).join(".")).replace(/\s+/g, " ").trim().slice(0, 32);
  const overlay = {
    markBefore: () => { before = new WeakSet(candidates().filter(visible)); },
    markOpened: () => {
      const els = newlyShown(); opened = new WeakSet(els);
      document.querySelectorAll("[data-live-walk-open]").forEach((e) => e.removeAttribute("data-live-walk-open"));
      for (const el of els) if (!el.parentElement || !opened.has(el.parentElement)) el.setAttribute("data-live-walk-open", "");
      return els.length;
    },
    stillOpen: () => candidates().filter((el) => opened.has(el) && visible(el)).length,
    controls: () => newlyShown().filter(isControl),
    /** Its close: a control named close that a press at its centre would reach (an off-screen keyboard close
        does not count), else null. */
    closer: () => newlyShown().filter(isControl).find((el) => {
      if (!/\b(close|dismiss|done)\b|[×✕✖]/i.test([el.getAttribute("aria-label"), el.innerText, el.getAttribute("title")].join(" "))) return false;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const hit = document.elementFromPoint(x, y);
      return !!hit && (hit === el || el.contains(hit));
    }) ?? null,
    cursors: () => newlyShown().filter(isControl).map((el) => ({ label: label(el), cursor: hoverCursor.get(el) ?? getComputedStyle(el).cursor })),
    /** Points to rest the pointer on over the open overlay: its centre and four inset points. */
    points: () => {
      const rs = newlyShown().filter((el) => !el.parentElement || !opened.has(el.parentElement)).map((el) => el.getBoundingClientRect());
      if (!rs.length) return [];
      const x0 = Math.max(0, Math.min(...rs.map((r) => r.left))), x1 = Math.min(innerWidth, Math.max(...rs.map((r) => r.right)));
      const y0 = Math.max(0, Math.min(...rs.map((r) => r.top))), y1 = Math.min(innerHeight, Math.max(...rs.map((r) => r.bottom)));
      return [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]].map(([fx, fy]) => [x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy]);
    },
    /** What the pointer shows at a point of the open overlay, and whether pressing there does anything: a whole
        panel that closes on a click is a control as much as a Close button (the Glossary, 11 Dec). */
    surfaceAt: (x, y) => {
      const el = document.elementFromPoint(x, y);
      let inside = false;
      for (let e = el; e && !inside; e = e.parentElement) inside = opened.has(e);
      if (!inside) return null;
      let press = null;
      for (let e = el; e && e !== document.body; e = e.parentElement) if (e.matches(CONTROL) || handler(e)) { press = e; break; }
      return { cursor: getComputedStyle(el).cursor, pressable: !!press, label: press ? label(press) : "" };
    },
    label,
  };
  /* Hover: what changes when the pointer comes over it, by a :hover rule or an enter handler (React's included).
     One per kind, the outermost, biggest first: a grid of gallery cards is one kind, filmed once. */
  const hoverSelectors = () => {
    const out = [];
    // A nested rule (`&:hover` inside `.card { }`) stands for its parent's selector where it says &.
    const read = (rules, parent = "") => {
      for (const r of rules) {
        const sel = r.selectorText ? (parent ? r.selectorText.replaceAll("&", `:is(${parent})`) : r.selectorText) : "";
        if (sel.includes(":hover") && ![...r.style].every((p) => p === "cursor")) {
          for (const s of sel.split(",")) { const i = s.indexOf(":hover"); if (i > 0) out.push(s.slice(0, i).trim()); }
        }
        if (r.cssRules) read(r.cssRules, sel || parent);
      }
    };
    for (const sheet of document.styleSheets) { try { read(sheet.cssRules); } catch {} } // another origin's sheet cannot be read
    return out;
  };
  // A React root listens for every mouseover in the app on React's behalf: that is not a hover of its own.
  const reactRoot = (el) => Object.keys(el).some((k) => k.startsWith("__reactContainer$")) || !!el._reactRootContainer;
  const enterHandler = (el) => {
    if (hoverListeners.has(el) && !reactRoot(el)) return true;
    const k = Object.keys(el).find((x) => x.startsWith("__reactProps$"));
    const p = k && el[k];
    return !!(p && (p.onMouseEnter || p.onMouseOver || p.onPointerEnter || p.onPointerOver));
  };
  const hoverSet = () => {
    const els = new Set();
    for (const s of hoverSelectors()) { try { for (const el of document.querySelectorAll(s)) els.add(el); } catch {} }
    for (const el of document.querySelectorAll("body *")) if (enterHandler(el)) els.add(el);
    els.delete(document.body); els.delete(document.documentElement);
    return els;
  };
  const hover = {
    targets: () => {
      const all = hoverSet(), kinds = new Set(), area = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height; };
      // The outermost among those that can be filmed: a page-sized wrapper with a hover must not hide everything in it.
      const fits = new Set([...all].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width >= 8 && r.height >= 8 && r.width * r.height < innerWidth * innerHeight * 0.5 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      }));
      const fit = [...fits].filter((el) => { for (let e = el.parentElement; e; e = e.parentElement) if (fits.has(e)) return false; return true; }).sort((a, b) => area(b) - area(a));
      return fit.filter((el) => { const kind = el.tagName + "|" + (el.getAttribute("class") ?? ""); if (kinds.has(kind)) return false; kinds.add(kind); return true; });
    },
    /** Where the pointer rests before it comes over the element and after it leaves: just outside it, on
        nothing that has a hover of its own where possible. */
    restAt: (el) => {
      const all = hoverSet(), r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const pts = [[cx, r.top - 28], [cx, r.bottom + 28], [r.left - 28, cy], [r.right + 28, cy]].filter(([x, y]) => x >= 2 && y >= 2 && x < innerWidth - 2 && y < innerHeight - 2);
      const clear = pts.find(([x, y]) => { for (let e = document.elementFromPoint(x, y); e; e = e.parentElement) if (all.has(e)) return false; return true; });
      return clear ?? pts[0] ?? [2, 2];
    },
  };
  Object.defineProperty(window, "__liveWalk", { value: { snapshot, controls, openers, overlay, hover, hovered: (el) => hoverCursor.set(el, getComputedStyle(el).cursor) } });
}

/* ---- judging (pure) ---- */

/** Two reads of a page agree: the same scroll, and every element shown or not as before, in the same place and size
    to the pixel. */
export function sameLayout(a, b) {
  if (a.scrollY !== b.scrollY || a.rows.length !== b.rows.length) return false;
  const m = new Map(b.rows.map((r) => [r.key, r]));
  return a.rows.every((r) => { const q = m.get(r.key); return q && q.shown === r.shown && Math.abs(q.x - r.x) <= 1 && Math.abs(q.y - r.y) <= 1 && Math.abs(q.w - r.w) <= 1 && Math.abs(q.h - r.h) <= 1; });
}

/** Findings that need no base: a control without a pointer cursor, a page that scrolls sideways. */
export function invariantFindings(snap, ctx) {
  const out = [];
  if (!ctx.touch) {
    for (const r of snap.rows) {
      if (r.control && r.shown && !POINTERS.test(r.cursor)) out.push({ ...ctx, kind: "cursor", key: r.key, detail: `a control shows the "${r.cursor}" cursor, not a pointer` });
    }
  }
  if (snap.overflowX > 1) out.push({ ...ctx, kind: "overflow", key: "page", detail: `the page scrolls sideways by ${snap.overflowX}px` });
  return out;
}

/** Base against preview at one stop: vanished, appeared, moved. A child of an element already reported is
    folded into it, and elements that shifted together are one finding. */
/** Which way and roughly how far, in power-of-two bands (4-8, 8-16, 16-32 px ...): a re-walk that measures the same
    shift a pixel differently keeps the finding's id; a move the other way or of another size gets a new one. */
export const band = (d, pos, neg) => (Math.abs(d) <= MOVE_PX ? "" : `${d > 0 ? pos : neg}~${2 ** Math.floor(Math.log2(Math.abs(d)))}`);

export function diffFindings(base, prev, ctx) {
  const b = new Map(base.rows.map((r) => [r.key, r])), p = new Map(prev.rows.map((r) => [r.key, r]));
  const out = [];
  const gone = new Set(); // vanished or appeared: their children fold into them. A resized element folds nothing.
  const underReported = (r, map) => { for (let k = r.parent; k; k = map.get(k)?.parent) if (gone.has(k)) return true; return false; };
  for (const r of base.rows) {
    const q = p.get(r.key);
    if (r.shown && !q?.shown && !underReported(r, b)) { gone.add(r.key); out.push({ ...ctx, kind: "vanished", key: r.key, detail: !q ? "missing from the page" : q.covered ? "covered by another layer" : "on the page but not shown" }); }
  }
  for (const r of prev.rows) {
    const q = b.get(r.key);
    if (r.shown && !q?.shown && !underReported(r, p)) { gone.add(r.key); out.push({ ...ctx, kind: "appeared", key: r.key, detail: q ? "shown here, hidden on the base" : "not on the base" }); }
  }
  const shifts = new Map();
  for (const r of base.rows) {
    const q = p.get(r.key);
    if (!r.shown || !q?.shown || underReported(r, b)) continue;
    const dx = q.x - r.x, dy = q.y - r.y, dw = q.w - r.w, dh = q.h - r.h;
    if (Math.abs(dw) > MOVE_PX || Math.abs(dh) > MOVE_PX) { out.push({ ...ctx, kind: "resized", key: r.key, detail: `size ${r.w}×${r.h} → ${q.w}×${q.h}` }); continue; }
    if (Math.abs(dx) <= MOVE_PX && Math.abs(dy) <= MOVE_PX) continue;
    const sk = `${Math.round(dx / 2) * 2},${Math.round(dy / 2) * 2}`;
    if (!shifts.has(sk)) shifts.set(sk, { dx, dy, keys: [] });
    shifts.get(sk).keys.push(r.key);
  }
  for (const { dx, dy, keys } of shifts.values()) {
    const top = keys.filter((k) => !keys.includes(b.get(k)?.parent));
    out.push({ ...ctx, kind: "moved", key: `${top[0]} ${band(dx, "right", "left")} ${band(dy, "down", "up")}`.trim(), detail: `${keys.length === 1 ? top[0] : `${keys.length} elements, first ${top[0]},`} moved ${dx}px across and ${dy}px down` });
  }
  return out;
}

/** Per-cell mean channel delta of two equal-size RGBA images on a cols×rows grid → Set of "c,r" that differ. */
export function differingCells(a, b, rect = { x: 0, y: 0, w: a.width, h: a.height }, grid = GRID, threshold = CELL_DIFF) {
  const cells = new Set();
  if (a.width !== b.width || a.height !== b.height) return cells;
  const cw = rect.w / grid.cols, ch = rect.h / grid.rows;
  for (let cy = 0; cy < grid.rows; cy++) for (let cx = 0; cx < grid.cols; cx++) {
    let sum = 0, n = 0;
    const x0 = Math.floor(rect.x + cx * cw), x1 = Math.floor(rect.x + (cx + 1) * cw), y0 = Math.floor(rect.y + cy * ch), y1 = Math.floor(rect.y + (cy + 1) * ch);
    for (let y = Math.max(0, y0); y < Math.min(a.height, y1); y += 2) for (let x = Math.max(0, x0); x < Math.min(a.width, x1); x += 2) {
      const i = (y * a.width + x) * 4;
      sum += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
      n += 3;
    }
    if (n && sum / n > threshold) cells.add(`${cx},${cy}`);
  }
  return cells;
}

/** Drawn content: for each canvas shown on both sides at the same place, the cells that differ from the base,
    minus cells that change on their own between two frames on either side (idle motion). */
export function drawnFindings(base, prev, ctx) {
  const out = [];
  if (!base.frames || !prev.frames || base.scrollY !== prev.scrollY) return out;
  const pm = new Map(prev.rows.map((r) => [r.key, r]));
  for (const r of base.rows) {
    const q = pm.get(r.key);
    if (!r.canvas || !r.shown || !q?.shown || !r.inView) continue;
    const rect = { x: Math.max(0, r.vx), y: Math.max(0, r.vy), w: Math.min(r.w, base.frames[0].width - Math.max(0, r.vx)), h: Math.min(r.h, base.frames[0].height - Math.max(0, r.vy)) };
    if (rect.w < 8 || rect.h < 8) continue;
    const live = new Set([...differingCells(base.frames[0], base.frames[1], rect), ...differingCells(prev.frames[0], prev.frames[1], rect)]);
    const diff = [...differingCells(base.frames[1], prev.frames[1], rect)].filter((c) => !live.has(c)).sort();
    if (!diff.length) continue;
    out.push({ ...ctx, kind: "drawn", key: r.key, detail: `${diff.length} of ${GRID.cols * GRID.rows} cells of the canvas paint differently from the base (cells ${diff.join(" ")}) (${live.size} cells that move on their own were left out)` });
  }
  return out;
}

/* ---- overlay films (pure) ---- */

/** A frame as cells: for each, mean red, green, blue and its contrast, 0-255. Contrast is the spread of brightness
    across 4 px blocks, not pixels: a blur deep enough to see moves it, while the sub-pixel softening any blur
    (or none) gives at its first or last frame does not. Read from the frame's own size. */
export function cellFeatures(img, grid = FILM, block = 4) {
  const out = new Float32Array(grid.cols * grid.rows * 4);
  const cw = img.width / grid.cols, ch = img.height / grid.rows;
  for (let cy = 0; cy < grid.rows; cy++) for (let cx = 0; cx < grid.cols; cx++) {
    let r = 0, g = 0, b = 0, n = 0, l = 0, l2 = 0, m = 0;
    const x0 = Math.floor(cx * cw), x1 = Math.floor((cx + 1) * cw), y0 = Math.floor(cy * ch), y1 = Math.floor((cy + 1) * ch);
    for (let by = y0; by + block <= y1; by += block) for (let bx = x0; bx + block <= x1; bx += block) {
      let L = 0;
      for (let y = by; y < by + block; y++) for (let x = bx; x < bx + block; x++) {
        const i = (y * img.width + x) * 4;
        r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; n++;
        L += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
      }
      L /= block * block; l += L; l2 += L * L; m++;
    }
    const o = (cy * grid.cols + cx) * 4;
    if (!n) continue;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = Math.sqrt(Math.max(0, l2 / m - (l / m) ** 2));
  }
  return out;
}
const cellOf = (i, grid = FILM) => `${i % grid.cols},${Math.floor(i / grid.cols)}`;

/** Cells that change on their own: any channel moving more than FILM.live across frames filmed with no input. */
export function liveCells(idle, grid = FILM) {
  const live = new Set();
  if (idle.length < 2) return live;
  for (let i = 0; i < grid.cols * grid.rows; i++) for (let c = 0; c < 4; c++) {
    let lo = Infinity, hi = -Infinity;
    for (const f of idle) { lo = Math.min(lo, f[i * 4 + c]); hi = Math.max(hi, f[i * 4 + c]); }
    if (hi - lo > grid.live) { live.add(i); break; }
  }
  return live;
}

/** One opening or closing, filmed: `start` the cells before the input, `frames` [{t, cells}] as painted, `end`
    the cells once it rests, `live` the cells that move on their own (left out).
    flash  a frame in which FILM.flashCells or more cells sit more than FILM.flash outside the range between
           where they started and where they land (a fade only ever moves between the two), and come back
           within FILM.flashMs.
    snap   a cell that had been easing (two or more moving steps, all toward where it lands) then covered the rest in one step at least
           FILM.snapRatio times the pace of the frames before it, and 1.5 times that pace carried forward at the
           speed it was gathering (so a smooth ease-in is not one), and stayed there: in FILM.snapCells cells or more.
           Speed is change per millisecond, so a dropped frame (twice the time, twice the change) is not a snap. */
export function filmFindings({ start, frames, end, live = new Set() }, ctx, grid = FILM) {
  const out = [];
  if (!frames.length) return out;
  const n = grid.cols * grid.rows;
  // Films are stepped in the page's own time (filmInput), so the pace is the step, whatever the machine.
  const pace = frames.length > 1 ? ` (stepped every ${Math.round(frames[1].t - frames[0].t)} ms of the page's time)` : "";
  // Per frame, the cells outside the range between where they started and where they land.
  const out0 = frames.map((f) => {
    const cells = new Set();
    for (let i = 0; i < n; i++) {
      if (live.has(i)) continue;
      for (let c = 0; c < 3; c++) {
        const s = start[i * 4 + c], e = end[i * 4 + c], v = f.cells[i * 4 + c];
        if (v > Math.max(s, e) + grid.flash || v < Math.min(s, e) - grid.flash) { cells.add(i); break; }
      }
    }
    return cells;
  });
  // A flash is brief: out of range for at most FILM.flashMs, then back. A blur spreading a dark picture's colour
  // over the copy beside it stays out of range for as long as the overlay is open: that is the look, not a flash.
  const outside = out0.map(() => new Set());
  for (let i = 0; i < n; i++) for (let k = 0; k < frames.length; ) {
    if (!out0[k].has(i)) { k++; continue; }
    let e = k;
    while (e + 1 < frames.length && out0[e + 1].has(i)) e++;
    if (e + 1 < frames.length && frames[e + 1].t - frames[k].t <= grid.flashMs) for (let q = k; q <= e; q++) outside[q].add(i);
    k = e + 1;
  }
  const k = outside.reduce((best, c, j) => (c.size > (outside[best]?.size ?? 0) ? j : best), 0);
  if (outside[k].size >= grid.flashCells) out.push({ ...ctx, kind: "flash", key: ctx.key, at: frames[k].t, cells: outside[k].size, detail: `${outside[k].size} of ${n} cells flashed outside where they started and landed, ${Math.round(frames[k].t - frames[0].t)} ms into the film (cells ${[...outside[k]].slice(0, 8).map((i) => cellOf(i, grid)).join(" ")})${pace}` });
  const snapped = [], jumps = [];
  for (let i = 0; i < n; i++) {
    if (live.has(i)) continue;
    // A flashed frame is the flash's finding; the cell's easing is read from the frames around it.
    const series = [{ t: frames[0].t - 1, cells: start }, ...frames.filter((_, j) => !outside[j].has(i)), { t: frames.at(-1).t + 1, cells: end }];
    for (let c = 0; c < 4; c++) {
      const s = start[i * 4 + c], e = end[i * 4 + c], D = Math.abs(e - s);
      if (D < grid.snapMin) continue;
      // steps between filmed frames only (the edges have no real time); speeds of the moving ones
      const steps = [];
      for (let k = 2; k < series.length - 1; k++) {
        const d = series[k].cells[i * 4 + c] - series[k - 1].cells[i * 4 + c], dt = Math.max(1, series[k].t - series[k - 1].t);
        steps.push({ k, d, dt, v: Math.abs(d) / dt });
      }
      const moving = steps.filter((x) => Math.abs(x.d) > D * 0.02);
      const hit = moving.find((x, j) => {
        // easing: two or more steps before it, every one toward where it lands (a reversal is a flicker, not easing)
        if (j < 2 || moving.slice(0, j + 1).some((y) => Math.sign(y.d) !== Math.sign(e - s)) || Math.abs(x.d) < D * 0.25) return false;
        // Against the steps just before it, at the pace they were going and gathering: a curve that speeds up
        // smoothly to the end (ease-in, an expo, the house's circ in-out) keeps to that pace; a snap leaves it. Paced
        // over pairs of steps, as a browser often paints in an uneven long-short rhythm. The jump must beat both
        // FILM.snapRatio times that pace and 1.5 times the pace carried forward at its gathering (review round 2:
        // multiplying the two missed real snaps cut part way through a curve that was speeding up).
        const pace = (a, b) => (Math.abs(a.d) + Math.abs(b.d)) / (a.dt + b.dt);
        const recent = pace(moving[j - 2], moving[j - 1]);
        const gathering = Math.max(1, j >= 4 ? recent / Math.max(pace(moving[j - 4], moving[j - 3]), 1e-9) : moving[j - 1].v / Math.max(moving[j - 2].v, 1e-9));
        const expected = Math.max(grid.snapRatio * recent, 1.5 * recent * gathering);
        const after = series.slice(x.k).every((f) => Math.abs(f.cells[i * 4 + c] - e) <= D * 0.2);
        return x.v >= expected && after;
      });
      if (hit) { snapped.push(i); jumps.push(series[hit.k].t); break; }
    }
  }
  // the frame most of the snapped cells jumped on, for the picture saved beside the report
  const at = jumps.sort((a, b) => jumps.filter((t) => t === b).length - jumps.filter((t) => t === a).length)[0];
  if (snapped.length >= grid.snapCells) out.push({ ...ctx, kind: "snap", key: ctx.key, at, cells: snapped.length, detail: `${snapped.length} cells eased part of the way, then jumped to where they land in one frame (cells ${snapped.slice(0, 8).map((i) => cellOf(i, grid)).join(" ")})${pace}` });
  return out;
}

/** Closed again, the page must paint as it did before the overlay opened: cells that differ (live ones left out). */
export function lingerFindings(before, after, live, ctx, grid = FILM, [done, since] = ["closed", "before it opened"]) {
  const cells = [];
  for (let i = 0; i < grid.cols * grid.rows; i++) {
    if (live.has(i)) continue;
    for (let c = 0; c < 3; c++) if (Math.abs(before[i * 4 + c] - after[i * 4 + c]) > grid.linger) { cells.push(i); break; }
  }
  return cells.length ? [{ ...ctx, kind: "lingers", key: ctx.key, cells: cells.length, detail: `${done}, ${cells.length} cells still paint differently from ${since} (cells ${cells.slice(0, 8).map((i) => cellOf(i, grid)).join(" ")})` }] : [];
}

/** A film finding (flash, snap, lingers, stuck, dead) of a hover or an overlay that the base shows too, the same
    one in the same viewport and state and no worse (over at most FILM.baseSlack times its cells), came with the
    base, not with this change: it is listed as on the base too and does not hold the link. A cursor finding is never excused this way: a press without a pointer is a defect wherever
    it is (Jarrad, 11 Dec: "close should always be with a pointer cursor"). */
export const FILM_KINDS = new Set(["flash", "snap", "lingers", "stuck", "dead"]);
/** Kinds the base can excuse: the films, and an inset the base has too (the walk holds what this change does; the
    inset gate for the whole page is inset-check.mjs, run by design-craft before a build is called done). */
export const BASE_KINDS = new Set([...FILM_KINDS, "inset"]);
export function markOnBase(preview, base, slack = FILM.baseSlack) {
  const id = (f) => [f.kind, f.viewport, f.state, f.key].join("|");
  const seen = new Map(base.filter((f) => BASE_KINDS.has(f.kind)).map((f) => [id(f), f]));
  return preview.map((f) => {
    const b = BASE_KINDS.has(f.kind) && seen.get(id(f));
    if (!b) return f;
    // An inset the change made tighter (3px to 0px) is this change's, whatever the base had.
    if (f.kind === "inset" && f.measured && b.measured && f.measured.gap < b.measured.gap - 0.5) return { ...f, detail: `${f.detail}; the base has it too, at ${b.measured.gap}px: this one is tighter` };
    // Only as bad as the base's, give or take frame timing: a flash over far more of the page is this change's.
    if (f.cells != null && b.cells != null && f.cells > Math.ceil(b.cells * slack)) return { ...f, detail: `${f.detail}; the base shows it too, but over ${b.cells} cells: this one is worse` };
    return { ...f, onBase: true };
  });
}

/** Ids marked intended, and film findings the base shows too, are accounted for; everything else must be fixed before the link goes out. */
export function judge(findings, intended = []) {
  const want = new Set(intended);
  const all = findings.map((f) => ({ ...f, id: findingId(f) }));
  // A kind the walk never filmed has nothing to intend: --intended does not clear it (DISC-552).
  const unaccounted = all.filter((f) => f.notFilmed || (!want.has(f.id) && !f.onBase));
  return { findings: all, unaccounted, unknownIntended: [...want].filter((id) => !all.some((f) => f.id === id)) };
}

/* ---- the record the send gate reads ---- */

/** Shared by every session of a cloud project (/mnt/project-files); a laptop keeps its own. */
export function recordDir(env = process.env, exists = existsSync) {
  if (env.LIVE_WALK_DIR) return env.LIVE_WALK_DIR;
  if (exists("/mnt/project-files/")) return "/mnt/project-files/live-walk";
  return join(homedir(), ".claude", "live-walk");
}
export const recordPath = (url, dir = recordDir()) => join(dir, `${new URL(url).hostname}.json`);

/** What the walk tells the agent about what is left (DISC-561): a kind it never filmed is cleared by raising the walk's
    limit, never by --intended, so it is said apart and never marked intended in the report. */
export function leftText(res, intended = []) {
  const unfilmed = res.unaccounted.filter((f) => f.notFilmed), rest = res.unaccounted.filter((f) => !f.notFilmed);
  const out = [];
  for (const f of res.findings) if (f.notFilmed && intended.includes(f.id)) out.push(`live-walk: --intended ${f.id} names a kind the walk did not film: it stays held until the walk's limit covers it`);
  if (rest.length) out.push(`live-walk: ${rest.length} finding(s) to fix, or to pass to --intended when they are the change this link is for (and name them in its Check list):`, ...rest.map((f) => "  " + line(f)));
  if (unfilmed.length) out.push(`live-walk: ${unfilmed.length} hover or overlay kind(s) past the most the walk films a page: raise MAX_HOVER_FILMS or MAX_OVERLAYS in live-walk.mjs so they are filmed (--intended does not clear them):`, ...unfilmed.map((f) => "  " + line(f)));
  return out;
}
/** The report's mark for a finding: intended only where --intended can clear it. */
export const reportMark = (f, intended = []) => (f.notFilmed ? "not filmed " : intended.includes(f.id) ? "intended " : "");

/** The gate's question for a served commit: was it walked, and is nothing left unaccounted? */
export function verifyRecord(record, served) {
  if (!served?.commit) return { ok: false, reason: "the preview has no build stamp, so its walk cannot be matched to what it serves" };
  if (!record) return { ok: false, reason: "this preview has not been walked" };
  if (!record.base || host(record.base) === host(record.url)) return { ok: false, reason: "the last walk compared the preview with itself, so it shows nothing: walk it against the link he last approved, or main's preview" };
  if (record.commit !== served.commit) return { ok: false, reason: `the last walk was of ${String(record.commit).slice(0, 7)}, but the preview now serves ${served.commit.slice(0, 7)}: walk it again` };
  if (record.unaccounted > 0) {
    const unfilmed = record.notFilmed || 0, rest = record.unaccounted - unfilmed;
    const parts = [];
    if (rest > 0) parts.push(`${rest} finding(s) neither fixed nor marked intended`);
    if (unfilmed > 0) parts.push(`${unfilmed} hover or overlay kind(s) it did not film, held until MAX_HOVER_FILMS or MAX_OVERLAYS in live-walk.mjs is raised to cover them (--intended does not clear one)`);
    return { ok: false, reason: `the walk of ${served.commit.slice(0, 7)} left ${parts.join(" and ")} (${record.report})` };
  }
  return { ok: true, reason: `walked at ${served.commit.slice(0, 7)}: ${record.findings} finding(s), all marked intended or on the base too` };
}

const writeWhole = (path, text) => { const tmp = `${path}.${process.pid}.tmp`; writeFileSync(tmp, text); renameSync(tmp, path); };

async function servedBuild(url) {
  try {
    const res = await fetch(`${new URL(url).origin}/api/build`, { cache: "no-store" });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/* ---- driving the browser ---- */

const settleInPage = () => new Promise((resolve) => {
  const t0 = performance.now();
  const tick = () => {
    const running = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getTiming?.().iterations !== Infinity);
    if (!running.length || performance.now() - t0 > 4000) requestAnimationFrame(() => requestAnimationFrame(resolve));
    else setTimeout(tick, 100);
  };
  tick();
});

/* Gestures run in the page's own time too (14 Dec 2026): the waits between wheel events, and the budget a long page
   gets before the rest is one jump, are steps of the held clock, not the machine's. On a slow machine a gesture
   otherwise reached a different point of the page, or a header's hide-on-scroll a different state, on each walk.
   Chromium's own wheel smoothing is off (walk()), so each event scrolls by its delta at once, as a trackpad does. */
async function gesture(page, body) {
  await holdTime(page);
  const budget = { ms: GESTURE_MS };
  const wait = async (ms) => { budget.ms -= ms; await advance(page, ms); };
  try { return await body(wait, budget); } finally { await releaseTime(page); }
}
async function trackpad(page, dir, total, wait, budget) {
  let sent = 0;
  for (const d of [1, 2, 4, 6, 9, 12, 15]) { await page.mouse.wheel(0, dir * d); sent += d; await wait(8); }
  while (sent < total * 0.6 && budget.ms > 0) { await page.mouse.wheel(0, dir * 24); sent += 24; await wait(8); }
  let v = 24;
  while (v > 0.5 && budget.ms > 0) { v *= 0.94; const d = Math.max(1, Math.round(v)); await page.mouse.wheel(0, dir * d); sent += d; await wait(16); }
}
const position = (page) => page.evaluate(() => ({ y: scrollY, max: document.documentElement.scrollHeight - innerHeight }));
/** Lets the page's own scroll glide come to rest, in its held time (at most SETTLE_MS of it). A page that scrolls
    itself (the portfolio does) re-applies its own position on every frame while it glides, so a jump made mid-glide
    was undone: the walk's "back at the top" was read at scroll 117, then 2200 once the jump went in mid-flight. */
async function glide(page) {
  let y = (await position(page)).y;
  for (let t = 0; t < SETTLE_MS; t += FILM.quietMs) {
    for (let s = 0; s < FILM.quietMs; s += FILM.stepMs) await advance(page, FILM.stepMs);
    const now = (await position(page)).y;
    if (Math.abs(now - y) < 1) return;
    y = now;
  }
}
/** Real trackpad flicks toward a fraction of the page for up to GESTURE_MS of the page's time, then the rest in one
    jump, so a long page costs seconds, not minutes; the gestures have already run every scroll handler on the way. */
const scrollTo = (page, frac) => gesture(page, async (wait, budget) => {
  let { y, max } = await position(page);
  while (max > 0 && y < max * frac - 2 && budget.ms > 0) {
    await trackpad(page, 1, Math.min(2500, max * frac - y), wait, budget);
    ({ y, max } = await position(page));
  }
  if (max > 0 && y < max * frac - 2) { await glide(page); await page.evaluate((t) => scrollTo(0, t), Math.round(max * frac)); await wait(32); }
});
/** Mouse notches back up (the way a header comes back), a jump for the rest of a long page, then notches at the top. */
const notchesToTop = (page) => gesture(page, async (wait, budget) => {
  const notch = async () => { await page.mouse.wheel(0, -100); await wait(140); };
  while ((await position(page)).y > 0 && budget.ms > 0) await notch();
  await glide(page);
  if ((await position(page)).y > 600) { await page.evaluate(() => scrollTo(0, 600)); await wait(32); }
  for (let i = 0; i < 8 && (await position(page)).y > 0; i++) await notch();
  await glide(page);
  if ((await position(page)).y > 0) { await page.evaluate(() => scrollTo(0, 0)); await wait(32); }
});

/* Films are stepped, not recorded (14 Dec 2026). A browser with no GPU paints the portfolio's desktop at about one
   frame a second, so a recorder caught a 300 ms fade in one or two frames, at whatever moment the machine happened to
   paint: the same build walked twice gave a different flash or snap each time, and a base filmed at another pace
   could not cancel it. Instead the page's own time is held while a film runs (installTimeHold: timers,
   requestAnimationFrame, performance.now, CSS transitions and animations, and video) and
   moved on FILM.stepMs at a time, one picture per step. However slowly the machine paints, each film is the same
   frames at the same moments of the page's time, so a walk gives the same verdict every run, and the base, stepped
   the same way, is compared under the same conditions. Video is held too, and the network is instant in the page's
   time: before each picture the walk waits for every request in flight and every picture still decoding, so content
   that arrives arrives at the same step on every walk (a phone overlay's pictures read 8 cells on one walk, 3 on
   the next). */
/* Holds nest: a hover's three films (coming over, leaving, still) run in one hold, so no machine time passes
   between them. Released between films, the page ran for however long the machine took to get to the next one, and
   the tail of a fade crossed the lingers threshold on one walk and not the next (one cell, a different one each
   walk, at a quarter of the speed). */
/** The browser's own animation clock (DevTools' animation playback rate), for the page and every frame in it. */
const animationClock = async (page, rate) => {
  page.__cdp ??= page.context().newCDPSession(page);
  await (await page.__cdp).send("Animation.setPlaybackRate", { playbackRate: rate });
};
/** Runs fn in the page and in each frame inside it that has the held clock (installTimeHold is installed in every
    frame): the browser's animation clock reaches every frame, so each frame's time is held, stepped and released
    with the page's (review of #407, amber 1: a same-origin iframe's animations stood still for the whole hold).
    The page's answer is returned and its error thrown; a frame that has gone or never had the clock is left out. */
const everyFrame = async (page, fn, arg) => {
  const main = page.mainFrame();
  const others = page.frames().filter((f) => f !== main).map(async (f) => { if (await f.evaluate(() => !!window.__liveWalkTime)) await f.evaluate(fn, arg); }).map((p) => p.catch(() => {}));
  const [out] = await Promise.all([main.evaluate(fn, arg), ...others]);
  return out;
};
/** Holds the page's time (installTimeHold) and the browser's animation clock with it (DISC-547). The page's held
    clock covers its timers and frames; CSS transitions and animations run on the browser's clock, and an input is
    delivered on the machine's (a pointer's move took 180 to 240 ms on the older portfolio build), so a transition the
    input started ran unheld until the walk caught it afterwards. Winding it back to its start then came too late on
    some walks: it had ended and its transitionend handler had changed the page. With the browser's clock at rate 0 a
    transition starts held and stays at its start until a step moves it. The clock runs again on release, so nothing
    between films (scrolls, a load) is held by it. */
export const holdTime = async (page) => {
  // Counted before the page is held, so a document that commits meanwhile stays held (releaseStray).
  page.__holds = (page.__holds ?? 0) + 1;
  if (page.__holds > 1) return;
  try {
    await animationClock(page, 0);
    // A page that cannot be held leaves the browser's clock running, as it was (review of #407, note 1).
    await everyFrame(page, () => { window.__liveWalkTime.hold(); return window.__liveWalkTime.rewind(); });
  } catch (e) { page.__holds -= 1; await animationClock(page, 1).catch(() => {}); throw e; }
};
/** Every document starts held (installTimeHold with fromStart), and only the walk's own holds keep one held: one that
    commits while nothing holds the page (a hover in the pass over every control that goes to another page, a page
    that reloads itself, an iframe added as the page scrolls) gets its time back at once, as before DISC-551. Review
    round 1 of #408, red 1: held with nobody stepping it, the next wait on the page's own timers never ended. */
const releaseStray = (page) => page.on("framenavigated", (f) => {
  if (!page.__holds) f.evaluate(() => window.__liveWalkTime?.release()).catch(() => {});
});
export const releaseTime = async (page) => {
  page.__holds = Math.max(0, (page.__holds ?? 1) - 1);
  if (page.__holds) return;
  await everyFrame(page, () => window.__liveWalkTime.release()).catch(() => {});
  await animationClock(page, 1).catch(() => {});
};
/** Loads url with the page's time held from the document's first line (installTimeHold with fromStart) and leaves
    it held: the caller reads what it needs, then releases (releaseTime). The page's time moves only when nothing it
    asked for is still on its way (quiet) and it has not loaded yet, so a timer that starts a load (a lazy module)
    falls due as it would. DISC-551: loaded on the machine's clock, the older portfolio build had run 4 to 18 s of its
    own time by the load stop, depending on how busy the machine was, and its hoverboard canvas was missing, unsized
    or fading in, a different one on each walk; held, every load reaches the stop at the same moment of its time. */
export async function loadHeld(page, url, { timeout = 45000 } = {}) {
  page.__holds = (page.__holds ?? 0) + 1;
  try {
    await animationClock(page, 0);
    const res = await page.goto(url, { waitUntil: "commit", timeout });
    for (const until = Date.now() + timeout; ; ) {
      if (Date.now() > until) throw new Error(`${url} did not finish loading within ${timeout / 1000} s`);
      try {
        await quiet(page);
        if (await page.evaluate(() => document.readyState === "complete")) return res;
        await advance(page, FILM.stepMs);
      } catch (e) { if (!/context was destroyed/.test(e.message)) throw e; } // the page sent itself on: that one loads now
    }
  } catch (e) { await releaseTime(page); throw e; }
}
/** Back to where the films start, loaded as the first time (loadHeld), the page's time then running again. */
const goHome = async (page, home) => { await loadHeld(page, home); await releaseTime(page); };
/** Is any of the page's workers still working on a message (installInWorker)? A worker in the middle of a long
    piece of work answers once it is done, so the question waits for it (at most until `until`). */
async function workersBusy(page, until) {
  // A worker the page has started but the walk has not been told of yet (it is still loading its script) is busy.
  const docs = (await Promise.all(page.frames().map((f) => f.evaluate(() => window.__liveWalkWorkers ?? null).catch(() => null)))).filter(Boolean);
  page.__workersUnseen = page.__workersSeen ? docs.filter((d) => d.started > (page.__workersSeen.get(d.doc) ?? 0)) : [];
  if (page.__workersUnseen.length) return true;
  const ask = page.workers().map((w) => w.evaluate((age) => self.__liveWalkWork?.(age) ?? 0, FILM.netMs).catch(() => 0));
  let timer;
  const late = new Promise((r) => { timer = setTimeout(() => r([]), Math.max(0, until - Date.now())); });
  try { return (await Promise.race([Promise.all(ask), late])).some((n) => n > 0); } finally { clearTimeout(timer); }
}
/** Waits (on the machine's clock, at most FILM.netMs) until nothing the page started is still on its way: no request
    in flight, no worker still working on a message, none of the page's own off-clock work (decodes, fonts, response
    reads: installTimeHold's `counted`) still going, the tasks their answers queued run, and no picture on screen
    still decoding. Each finished piece can start the next (a hover's page fetched, then its picture asked of a
    worker, downloaded, read, answered), so the page counts as quiet only when two checks in a row find nothing.
    Streaming media is left out: it never finishes, and video is held. */
export async function quiet(page) {
  const until = Date.now() + FILM.netMs;
  // A request older than FILM.netMs (a beacon left hanging) no longer holds a step: it would hold every one.
  const waiting = () => [...(page.__inflight?.values() ?? [])].some((t0) => Date.now() - t0 < FILM.netMs);
  for (let calm = 0; calm < 2 && Date.now() < until; ) {
    if (waiting() || (await workersBusy(page, until))) { calm = 0; await new Promise((r) => setTimeout(r, 25)); continue; }
    // Let what finished run its next part, then ask whether the page's own off-clock work is still going.
    const own = await page.evaluate(async (age) => { await window.__liveWalkTime.drain(); return window.__liveWalkTime.busy(age); }, FILM.netMs).catch(() => 0);
    if (own) { calm = 0; await new Promise((r) => setTimeout(r, 25)); continue; }
    calm++;
  }
  // A worker never reported within FILM.netMs (its script failed to load) stops holding the walk, as a hanging request does.
  if (Date.now() >= until) for (const d of page.__workersUnseen ?? []) page.__workersSeen.set(d.doc, d.started);
  // Pictures on screen still loading. Raced here, on the walk's own clock: in the page every timer is held.
  const decoded = page.evaluate(() => Promise.all([...document.images].filter((i) => { if (i.complete || !i.currentSrc) return false; const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }).map((i) => i.decode().catch(() => {})))).catch(() => {});
  await Promise.race([decoded, new Promise((r) => setTimeout(r, Math.max(0, until - Date.now())))]);
}
/** Moves the held time on by ms: timers fall due, a frame runs, transitions and animations advance, and the events
    that delivers reach the page before the picture (settle). */
const advance = (page, ms) => everyFrame(page, async (n) => { window.__liveWalkTime.step(n); await window.__liveWalkTime.settle(); }, ms);
async function step(page, ms) {
  if (ms > 0) await advance(page, ms);
  await quiet(page);
  const png = await page.screenshot();
  return { png: png.toString("base64"), cells: cellFeatures(decodePng(png)) };
}
/** Is the film at rest: no cell (live ones left out) has moved more than FILM.live over the last FILM.quietMs? Read
    from the last frame at least FILM.quietMs old (the quiet stretch need not be a whole number of steps: asked for
    frames exactly FILM.quietMs apart, 300 ms in 32 ms steps never matched, and every film ran its full 2.5 s). */
export function atRest(frames, live, grid = FILM) {
  const end = frames.at(-1).t, from = frames.findLastIndex((f) => f.t <= end - grid.quietMs);
  if (from < 0) return false;
  return [...liveCells(frames.slice(from).map((f) => f.cells), grid)].every((i) => live.has(i));
}

/** Lets the page come to rest in its held time before a film starts (DISC-532): steps it on until two pictures
    FILM.quietMs of its time apart agree (within SETTLE_SLACK, at most SETTLE_MS of it). Between films the page runs on the machine's
    clock (a scroll into view, the hand's approach), and whatever that set going (pictures revealing as they come
    into view, a glide) was caught at a different point on every walk: the Profile hover's film opened on the
    thumbnails part way through their reveal, and its "leaving" lingers read 54 cells on one walk and 43 on the next.
    Brought to rest first, every film starts from the same picture. Returns whether it came to rest. */
export async function settleHeld(page) {
  let prev = (await step(page, 0)).cells;
  for (let t = 0; t < SETTLE_MS; t += FILM.quietMs) {
    for (let s = 0; s < FILM.quietMs; s += FILM.stepMs) await advance(page, FILM.stepMs);
    const next = (await step(page, 0)).cells;
    // Agree means no cell moved by more than SETTLE_SLACK, not FILM.live: a slow fade moves a cell a few levels per
    // FILM.quietMs, under what marks a cell live, and still adds up to a leftover over a film.
    // At rest, and no timer of the page's due within what is left of the settle (a frame loop that paints nothing
    // new does not hold it: frames are left out here, so a page that always asks for one settles all the same).
    if (!liveCells([prev, next], { ...FILM, live: SETTLE_SLACK }).size && !(await page.evaluate((ms) => window.__liveWalkTime.scheduled(ms, { frames: false, beats: false }), SETTLE_MS - t))) return true;
    prev = next;
  }
  return false;
}

/** Films one input: the page brought to rest in its held time (settleHeld), then FILM.idleFrames pictures over IDLE_MS of the page's time with no input first (the last is the
    page as it stands; cells that change among them are live), then the input, then a picture every FILM.stepMs of
    the page's time until it has rested for FILM.quietMs with nothing of the page's due before FILM_MAX_MS (at least
    FILM.minMs, at most FILM_MAX_MS). */
export async function filmInput(page, input) {
  // Machine time passed since the last film unless an outer hold (a hover's) already brought the page to rest.
  const settle = !page.__holds;
  await holdTime(page);
  try {
    if (settle) await settleHeld(page);
    let t = 0;
    const idle = [{ t, ...(await step(page, 0)) }];
    for (let k = 1; k < FILM.idleFrames; k++) { t += IDLE_MS / (FILM.idleFrames - 1); idle.push({ t, ...(await step(page, IDLE_MS / (FILM.idleFrames - 1))) }); }
    const live = liveCells(idle.map((f) => f.cells));
    if (input) await input();
    await everyFrame(page, () => window.__liveWalkTime.catch());
    const t0 = t, film = [];
    while (t - t0 < FILM_MAX_MS) {
      t += FILM.stepMs;
      film.push({ t, ...(await step(page, FILM.stepMs)) });
      if (t - t0 >= FILM.minMs && atRest([idle.at(-1), ...film], live) && !(await page.evaluate((ms) => window.__liveWalkTime.scheduled(ms), FILM_MAX_MS - (t - t0)))) break;
    }
    const first = idle.at(-1), final = film.at(-1) ?? first;
    return { idle, frames: film, start: first.cells, end: final.cells, live, png: { start: first.png, end: final.png } };
  } finally {
    await releaseTime(page);
  }
}

/** A hand's approach: a site may ignore a press from a pointer still in flight (the portfolio's hover pace gate
    does), so the pointer travels at about 0.4 px/ms and rests before it presses, as a person's does. */
function hand(page, vp) {
  let at = [vp.width / 2, vp.height / 2];
  /* Inside a film the page's time is held, so the rest is not waited out here: the film's steps are the page's
     time passing with the pointer still, and a transition the move starts is caught at once (filmInput). */
  return async (x, y, { rest = true } = {}) => {
    const steps = Math.max(4, Math.ceil(Math.hypot(x - at[0], y - at[1]) / 6));
    await page.mouse.move(x, y, { steps });
    at = [x, y];
    if (rest) await page.waitForTimeout(250);
  };
}
const centre = (b) => [b.x + b.width / 2, b.y + b.height / 2];
/** Each flash or snap carries its pictures: where it started, the frame before, the frame itself, where it landed. */
const shots = (film) => (f) => {
  const k = film.frames.findIndex((x) => x.t === f.at);
  return k < 0 ? f : { ...f, shots: { "1-start": film.png.start, "2-before": (film.frames[k - 1] ?? { png: film.png.start }).png, "3-frame": film.frames[k].png, "4-end": film.png.end } };
};

/** How many of a page's hover or overlay kinds are filmed (at most max), with each one past that named in out as
    unwalked, keyed by its label so the same one left out on two walks is one finding. */
async function leftOut(page, out, ctxBase, what, max) {
  const labels = await page.evaluate((w) => (w === "hover" ? window.__liveWalk.hover.targets() : window.__liveWalk.openers()).map((el) => window.__liveWalk.overlay.label(el)), what);
  for (const name of labels.slice(max)) out.push({ ...ctxBase, stop: `${what} ${name}`, key: `${name} ${what}`, kind: "unwalked", notFilmed: true, detail: `not filmed: the walk films at most ${max} ${what} kinds a page, ${what === "hover" ? "biggest first" : "in reading order"}` });
  return Math.min(max, labels.length);
}

/** On a desktop, comes over one element of each kind that has a hover (a :hover rule or an enter handler) from
    just outside it, films the pointer coming over it and leaving, and checks the page paints as it did before.
    Judged like an overlay's films: flash, snap, lingers, with the cells that move on their own left out. A hover
    is a desktop thing: a phone has none. */
export async function walkHovers(page, vp, ctxBase, home = page.url()) {
  const out = [];
  if (vp.hasTouch) return out;
  const approach = hand(page, vp), away = () => page.url().split("#")[0] !== home.split("#")[0];
  const count = await leftOut(page, out, ctxBase, "hover", MAX_HOVER_FILMS);
  const one = async (j) => {
    if (away()) await goHome(page, home);
    const h = (await page.evaluateHandle((n) => window.__liveWalk.hover.targets()[n] ?? null, j)).asElement();
    if (!h) return;
    await h.scrollIntoViewIfNeeded().catch(() => {});
    // From here to the last film the page's time is held: it is brought to rest, measured, approached and brought
    // to rest again, so the first film starts from the same picture on every walk (settleHeld).
    await holdTime(page);
    let into, leave, still, name, ctx;
    try {
      await settleHeld(page);
      const box = await h.boundingBox().catch(() => null);
      if (!box) return;
      name = await h.evaluate((el) => window.__liveWalk.overlay.label(el));
      const rest = await h.evaluate((el) => window.__liveWalk.hover.restAt(el));
      ctx = (phase) => ({ ...ctxBase, stop: `${phase} ${name}`, key: `${name} ${phase}` });
      log(`hover ${name}: filming`);
      await approach(...rest, { rest: false });
      await settleHeld(page);
      into = await filmInput(page, () => approach(...centre(box), { rest: false }));
      leave = await filmInput(page, () => approach(...rest, { rest: false }));
      still = await filmInput(page, null);
    } finally { await releaseTime(page); }
    if (away()) throw new Error(`the pointer over ${name} took the page to ${page.url()}`);
    const live = new Set([...into.live, ...leave.live, ...still.live]);
    out.push(...filmFindings({ ...into, live }, ctx("hovering")).map(shots(into)), ...filmFindings({ ...leave, live }, ctx("leaving")).map(shots(leave)));
    out.push(...lingerFindings(into.start, still.start, live, ctx("leaving"), FILM, ["the pointer gone", "before it came"]));
  };
  for (let j = 0; j < count; j++) {
    // One that cannot be walked (it throws, the page navigates away) is said, never passed over, and the walk goes on.
    try { await one(j); } catch (e) {
      // Gone elsewhere is said as that, whichever step the navigation broke (a film's step meets a page that has gone).
      const why = away() ? `the pointer over it took the page to ${page.url()}` : String(e.message).split("\n")[0].slice(0, 160);
      out.push({ ...ctxBase, stop: `hover ${j + 1}`, key: `hover ${j + 1}`, kind: "unwalked", detail: `could not be walked: ${why}` });
      if (away()) await goHome(page, home).catch(() => {});
      await page.mouse.move(2, 2).catch(() => {});
    }
  }
  return out;
}

/** Opens one overlay of each kind with a real click (a tap on a phone), films it opening, reads the cursor of every
    control in it and of the panel itself while hovered, closes it with its close (else the opener, else Escape),
    films that, and checks the page paints as it did before it opened. Films are judged once every film of the
    overlay is in, with the cells that moved on their own in any of them left out. */
async function walkOverlays(page, vp, ctxBase, home = page.url()) {
  const out = [], touch = !!vp.hasTouch;
  if (page.url().split("#")[0] !== home.split("#")[0]) await goHome(page, home);
  const count = await leftOut(page, out, ctxBase, "overlay", MAX_OVERLAYS);
  const press = async (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const approach = hand(page, vp);
  const one = async (j) => {
    const h = (await page.evaluateHandle((n) => window.__liveWalk.openers()[n] ?? null, j)).asElement();
    if (!h) return;
    await h.scrollIntoViewIfNeeded().catch(() => {});
    await page.evaluate(settleInPage);
    const box = await h.boundingBox().catch(() => null);
    if (!box) return;
    const name = await h.evaluate((el) => window.__liveWalk.overlay.label(el));
    const ctx = (phase) => ({ ...ctxBase, stop: `${phase} ${name}`, key: `${name} ${phase}` });
    const [x, y] = centre(box);
    if (!touch) await approach(x, y);
    await page.evaluate(() => window.__liveWalk.overlay.markBefore());
    log(`overlay ${name}: opening`);
    // Pressed twice at most: a press a page drops while it is still settling from the scroll is not a dead
    // opener; one that opens nothing either time is. An overlay that loads its content on first use can take a
    // moment more than the film.
    let opening = null, shown = 0;
    for (let attempt = 0; attempt < 2 && !shown; attempt++) {
      if (attempt) { await page.waitForTimeout(800); if (!touch) await approach(x + 1, y); }
      opening = await filmInput(page, () => press(x, y));
      if (page.url().split("#")[0] !== home.split("#")[0]) break;
      for (const t0 = Date.now(); !shown && Date.now() - t0 < OPEN_WAIT_MS; ) {
        shown = await page.evaluate(() => window.__liveWalk.overlay.markOpened());
        if (!shown) await page.waitForTimeout(200);
      }
    }
    if (page.url().split("#")[0] !== home.split("#")[0]) { await goHome(page, home); return; } // a link, not an overlay
    if (!shown) { out.push({ ...ctx("opening"), kind: "dead", detail: `${touch ? "tapped" : "clicked"} twice, and nothing opened within ${(FILM_MAX_MS + OPEN_WAIT_MS) / 1000} s of either` }); return; }
    await page.evaluate(settleInPage);
    // What only the open state shows: options against the listbox's edge.
    for (const f of insetFindings(await measureNativeArrows(page, await page.evaluate(readInsetsInPage, { within: "[data-live-walk-open]" })))) out.push({ ...ctxBase, stop: `opened ${name}`, ...f, key: `${f.key} in ${name}` });
    if (!touch) {
      const list = await page.evaluateHandle(() => window.__liveWalk.overlay.controls());
      const handles = [...(await list.getProperties()).values()].map((p) => p.asElement()).filter(Boolean);
      for (const c of handles.slice(0, MAX_OVERLAY_HOVERS)) {
        const b = await c.boundingBox().catch(() => null);
        if (!b) continue;
        await approach(...centre(b));
        await c.evaluate((el) => window.__liveWalk.hovered(el)).catch(() => {});
      }
      for (const c of await page.evaluate(() => window.__liveWalk.overlay.cursors())) {
        if (!POINTERS.test(c.cursor)) out.push({ ...ctxBase, stop: `opened ${name}`, kind: "cursor", key: `${c.label} in ${name}`, detail: `a control in the open overlay shows the "${c.cursor}" cursor, not a pointer` });
      }
      // The panel itself: where a press does something (closes it), the pointer must say so.
      for (const [px, py] of await page.evaluate(() => window.__liveWalk.overlay.points())) {
        await approach(px, py);
        const here = await page.evaluate(([a, b]) => window.__liveWalk.overlay.surfaceAt(a, b), [px, py]);
        if (here?.pressable && !POINTERS.test(here.cursor)) { out.push({ ...ctxBase, stop: `opened ${name}`, kind: "cursor", key: `${here.label || "the panel"} in ${name}`, detail: `pressing the open overlay here does something, but the pointer shows the "${here.cursor}" cursor` }); break; }
      }
    }
    // Close it the way a person would: its close, else a press on the panel where a press does something (the
    // Glossary closes on a click anywhere), else the opener, else Escape.
    const closer = (await page.evaluateHandle(() => window.__liveWalk.overlay.closer())).asElement();
    const closerBox = closer && (await closer.boundingBox().catch(() => null));
    let target = closerBox && [centre(closerBox), "its close"];
    if (!target) {
      for (const [px, py] of await page.evaluate(() => window.__liveWalk.overlay.points())) {
        const here = await page.evaluate(([a, b]) => window.__liveWalk.overlay.surfaceAt(a, b), [px, py]);
        if (here?.pressable) { target = [[px, py], "a press on the panel"]; break; }
      }
    }
    const openerBox = !target && (await h.boundingBox().catch(() => null));
    if (openerBox) target = [centre(openerBox), "the opener"];
    let how = "Escape", act = () => page.keyboard.press("Escape");
    if (target) {
      const [[cx, cy], said] = target;
      how = said;
      if (!touch) await approach(cx, cy);
      act = () => press(cx, cy);
    }
    log(`overlay ${name}: closing with ${how}`);
    const closing = await filmInput(page, act);
    await page.evaluate(settleInPage);
    if (await page.evaluate(() => window.__liveWalk.overlay.stillOpen())) {
      await page.keyboard.press("Escape");
      await page.evaluate(settleInPage);
      out.push({ ...ctx("closing"), kind: "stuck", detail: `still open after ${how}${(await page.evaluate(() => window.__liveWalk.overlay.stillOpen())) ? " and Escape" : " (Escape closed it)"}` });
      await goHome(page, home);
      return;
    }
    if (!touch) await approach(x, y);
    const still = await filmInput(page, null);
    const live = new Set([...opening.live, ...closing.live, ...still.live]);
    out.push(...filmFindings({ ...opening, live }, ctx("opening")).map(shots(opening)), ...filmFindings({ ...closing, live }, ctx("closing")).map(shots(closing)));
    out.push(...lingerFindings(opening.start, still.start, live, ctx("closing")));
  };
  for (let j = 0; j < count; j++) {
    // One that cannot be walked (it throws, the page navigates away) is said, never passed over, and the walk goes on.
    try { await one(j); } catch (e) {
      out.push({ ...ctxBase, stop: `overlay ${j + 1}`, key: `overlay ${j + 1}`, kind: "unwalked", detail: `could not be walked: ${String(e.message).split("\n")[0].slice(0, 160)}` });
      await goHome(page, home).catch(() => {});
    }
  }
  return out;
}

/** One side (base or preview) in one viewport and state: the stops, each with its snapshot and two frames. */
async function walkSide(browser, url, vp, { films = false, ctx = {}, throttle = 0 } = {}) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
  await context.addInitScript(installTimeHold, { fromStart: true });
  await context.addInitScript(installInPage);
  const page = await context.newPage();
  releaseStray(page);
  // Requests in flight, for quiet(): the network is instant in the page's held time.
  page.__inflight = new Map();
  page.on("request", (r) => { if (!["media", "websocket", "eventsource"].includes(r.resourceType())) page.__inflight.set(r, Date.now()); });
  for (const ev of ["requestfinished", "requestfailed"]) page.on(ev, (r) => page.__inflight.delete(r));
  // Each worker the page starts says how much it is still working on, for quiet(), from its first line.
  await watchWorkers(page);
  if (throttle > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: throttle });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
  // Files the host itself failed to serve (a preview's static-file 500s, DISC-563): said apart from the page's defects.
  const serverErrors = [];
  page.on("response", (r) => { if (r.status() >= 500) serverErrors.push(`${r.status()} ${new URL(r.url()).pathname}`.slice(0, 160)); });
  log(`${url} ${vp.name}: loading`);
  // Loaded in the page's own time, and held until the load stop is read (loadHeld): loaded means the pictures have
  // arrived too (quiet), as a phone page swaps its placeholders for pictures as they come.
  const res = await loadHeld(page, url).catch(async (e) => { await context.close(); throw e; });
  if (!res || res.status() >= 400) { await context.close(); throw new Error(`${url} answered ${res ? res.status() : "nothing"}`); }
  const home = page.url(); // where the films start from and come back to, whatever a hover or press does
  await page.mouse.move(vp.width / 2, vp.height / 2);
  const stops = [];
  const stop = async (name) => {
    log(`${name}: settling`);
    // The load stop's page is held already (loadHeld): its animations stand still until the steps below move them.
    if (!page.__holds) await page.evaluate(settleInPage);
    log(`${name}: snapshot`);
    // Settled means nothing still moves, not only that no CSS animation runs: the portfolio moves its page with
    // its own frame loop (a scroll's glide, a rise), which document.getAnimations() never lists, so a snapshot
    // could land mid-glide and a link read 8 px up on one walk and 11 px down on the next. Read until two reads
    // FILM.quietMs apart agree (at most SETTLE_MS), in the page's held time like the films: on a busy machine the
    // page painted a frame every few seconds, so two reads 300 ms apart on the machine's clock agreed with nothing
    // having run between them, and the stop was read part way back to the top (scroll 117 of 7617).
    await holdTime(page);
    let snap, f0, f1;
    try {
      const read = async () => { await quiet(page); return page.evaluate(() => window.__liveWalk.snapshot()); };
      snap = await read();
      for (let t = 0; t < SETTLE_MS; ) {
        for (let s = 0; s < FILM.quietMs; s += FILM.stepMs) await advance(page, FILM.stepMs);
        t += FILM.quietMs;
        const again = await read();
        const same = sameLayout(snap, again);
        snap = again;
        // At rest as a film's start is (settleHeld): the same layout, and no timer of the page's due within what is
        // left of the settle. DISC-551: the older portfolio build's hoverboard starts from a timer after the load,
        // and a stop read on the layout alone read it before its canvas was there.
        if (same && !(await page.evaluate((ms) => window.__liveWalkTime.scheduled(ms, { frames: false, beats: false }), SETTLE_MS - t))) break;
      }
      if (name === "load") snap.inset = await measureNativeArrows(page, await page.evaluate(readInsetsInPage, {}));
      log(`${name}: frames`);
      // Two pictures 400 ms of the page's time apart: what moves on its own between them is left out of the compare.
      await page.evaluate(() => window.__liveWalkTime.stillVideos());
      f0 = decodePng(await page.screenshot());
      for (let s = 0; s < 400; s += FILM.stepMs) await advance(page, FILM.stepMs);
      f1 = decodePng(await page.screenshot());
      await page.evaluate(() => window.__liveWalkTime.resume());
    } finally { await releaseTime(page); }
    stops.push({ name, ...snap, frames: [f0, f1] });
    log(`${url} ${vp.name}: ${name} (${snap.rows.length} elements, scroll ${snap.scrollY} of ${snap.scrollHeight})`);
  };
  try { await stop("load"); } finally { await releaseTime(page); }
  if (!vp.hasTouch) {
    // Pointer over every control on screen, in reading order; each one's cursor is read while it is hovered.
    const list = await page.evaluateHandle(() => window.__liveWalk.controls());
    const handles = [...(await list.getProperties()).values()].map((h) => h.asElement()).filter(Boolean);
    for (const h of handles.slice(0, MAX_HOVERS)) {
      const box = await h.boundingBox().catch(() => null);
      if (!box || box.y + box.height < 0 || box.y > vp.height || box.width < 1) continue;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
      await page.waitForTimeout(60);
      await h.evaluate((el) => window.__liveWalk.hovered(el)).catch(() => {});
    }
    await page.mouse.move(vp.width / 2, vp.height / 2, { steps: 6 });
    await stop("after hovering every control");
  }
  await scrollTo(page, 0.5); await stop("scrolled to the middle");
  await scrollTo(page, 1); await stop("scrolled to the bottom");
  await notchesToTop(page); await stop("back at the top");
  // After every stop, so its scrolling and clicks change nothing the stops compare. Both sides: a hover's or an
  // overlay's flash the base shows too came with the base (markOnBase).
  const filmed = films ? [...(await walkHovers(page, vp, ctx, home)), ...(await walkOverlays(page, vp, ctx, home))] : [];
  await context.close();
  return { stops, errors, filmed, serverErrors };
}

/* ---- CLI ---- */

export function parseArgs(argv) {
  const o = { states: [], intended: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === "--url") o.url = v();
    else if (a === "--base") o.base = v();
    else if (a === "--state") o.states.push(v());
    else if (a === "--intended") o.intended.push(...v().split(",").map((s) => s.trim()).filter(Boolean));
    else if (a === "--out") o.out = v();
    else if (a === "--verify") o.verify = true;
    else if (a === "--viewport") o.only = v();
    else if (a === "--help") o.help = true;
  }
  return o;
}

/** A preview now and then answers a static file with a 5xx the page did not cause (DISC-563: the platform's static-file
    path under bursts, PF-1919). A side that saw any is walked once more; its second walk stands, and files that still
    fail then are the side's `serverErrors`, which the caller reports as a finding of their own. */
export async function walkAgainOnServerErrors(walkOnce, say = log) {
  const first = await walkOnce();
  if (!first.serverErrors?.length) return first;
  say(`the host answered ${first.serverErrors.length} file(s) with a 5xx (${first.serverErrors.slice(0, 3).join(", ")}); walking this side once more`);
  return { ...(await walkOnce()), retried: first.serverErrors.length };
}

export async function walk({ url, base, states = [], only, throttle = 0, require: req = createRequire(join(process.cwd(), "x")) }) {
  const { chromium } = req("playwright");
  /* Each side gets a browser of its own (DISC-533): a page drawn second in a browser another page had used drew a
     flash the first never did (an older portfolio build, two walks at once in one browser: the second walk's every
     time, never the first's, and never in separate browsers), and the preview is always walked second. Each picture
     is a finished frame: run-all-compositor-stages-before-draw makes the browser finish drawing (the 80 px backdrop
     blurs of that build's header and footer, drawn without a GPU here) before it shows a frame, where a busy machine
     had shown one a step behind (a gallery hover's flash 17 cells at 544 ms on one walk, 8 at 608 ms on the next). */
  const walkOwn = async (u, vp, o) => {
    const browser = await chromium.launch(chromiumLaunchOptions({ args: ["--disable-smooth-scrolling", "--run-all-compositor-stages-before-draw"] }));
    try { return await walkSide(browser, u, vp, o); } finally { await browser.close(); }
  };
  const walkSideOnce = (u, vp, o) => walkAgainOnServerErrors(() => walkOwn(u, vp, o));
  const findings = [];
  for (const vp of VIEWPORTS.filter((v) => !only || v.name === only)) {
    for (const state of stateCombos(states)) {
      const ctx = { viewport: vp.name, state: stateLabel(state) };
      const [b, p] = [await walkSideOnce(sideUrl(url, base, state), vp, { films: true, ctx, throttle }), await walkSideOnce(sideUrl(url, url, state), vp, { films: true, ctx, throttle })];
      const insets = (side) => insetFindings(side.stops[0].inset, { viewport: vp.name, state: stateLabel(state), stop: "load" });
      findings.push(...markOnBase([...p.filmed, ...insets(p)], [...b.filmed, ...insets(b)]));
      for (const e of p.errors.filter((e) => !b.errors.includes(e))) findings.push({ kind: "error", viewport: vp.name, state: stateLabel(state), stop: "any", key: e, detail: "uncaught page error" });
      for (const e of p.serverErrors.filter((e) => !b.serverErrors.includes(e))) findings.push({ kind: "error", viewport: vp.name, state: stateLabel(state), stop: "any", key: e, detail: `the host answered this file with a 5xx twice (walked again once${p.retried ? `; the first walk saw ${p.retried}` : ""})` });
      p.stops.forEach((ps, i) => {
        const ctx = { viewport: vp.name, state: stateLabel(state), stop: ps.name, touch: !!vp.hasTouch };
        findings.push(...invariantFindings(ps, ctx), ...diffFindings(b.stops[i], ps, ctx), ...drawnFindings(b.stops[i], ps, ctx));
      });
    }
  }
  return foldStops(findings);
}

const line = (f) => `${f.id}  ${f.kind.padEnd(8)} ${f.viewport}, ${f.state}, ${f.stop}: ${f.key} — ${f.detail}${f.onBase ? " (on the base too: came with it, not with this change)" : ""}`;

async function main(argv) {
  const o = parseArgs(argv);
  if (o.help || !o.url) {
    console.error("Usage: node live-walk.mjs --url <preview link> [--base <url>] [--state name=a,b]... [--intended id,id] [--out dir] [--viewport desktop|mobile]\n       node live-walk.mjs --verify --url <preview link>\nExit 0 nothing unaccounted · 1 findings to fix or mark intended, or hover or overlay kinds past the walk's limit to raise it for · 3 could not load or read.");
    process.exit(o.help ? 0 : EXIT.UNREADABLE);
  }
  const served = await servedBuild(o.url);
  const path = recordPath(o.url);
  if (o.verify) {
    let record = null;
    try { record = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null; }
    catch (e) { console.error(`live-walk: ${new URL(o.url).origin}: the walk record ${path} is unreadable (${e.message}): walk again`); process.exit(EXIT.UNREADABLE); }
    const v = verifyRecord(record, served);
    (v.ok ? console.log : console.error)(`live-walk: ${new URL(o.url).origin}: ${v.reason}`);
    process.exit(v.ok ? EXIT.OK : record ? EXIT.FINDINGS : EXIT.UNREADABLE);
  }
  const routes = loadRoutes();
  const base = o.base ?? defaultBase(o.url, routes);
  if (base && host(base) === host(o.url)) { console.error("live-walk: the base is the preview itself, which shows nothing: name the link he last approved, or main's preview"); process.exit(EXIT.UNREADABLE); }
  if (!base) { console.error("live-walk: name the base with --base: the link he last approved for this work, else the main branch's preview"); process.exit(EXIT.UNREADABLE); }
  let raw;
  try { raw = await walk({ url: o.url, base, states: o.states, only: o.only }); }
  catch (e) { console.error(`live-walk: could not walk: ${e.message}`); process.exit(EXIT.UNREADABLE); }
  const res = judge(raw, o.intended);
  const out = o.out ?? join(recordDir(), "reports");
  mkdirSync(out, { recursive: true });
  const report = join(out, `${new URL(o.url).hostname}-${served?.commit?.slice(0, 7) ?? "unstamped"}.md`);
  const shotDir = report.replace(/\.md$/, "-frames");
  for (const f of res.findings.filter((x) => x.shots)) {
    mkdirSync(shotDir, { recursive: true });
    for (const [name, png] of Object.entries(f.shots)) if (png) writeFileSync(join(shotDir, `${f.id}-${name}.png`), Buffer.from(png, "base64"));
    delete f.shots;
    f.detail += `; frames: ${join(shotDir, `${f.id}-*.png`)}`;
  }
  writeFileSync(report, [`# Live walk: ${o.url}`, `Base: ${base} · states: ${stateCombos(o.states).map(stateLabel).join(" | ")} · served: ${served?.commit ?? "no stamp"}`, "", ...res.findings.map((f) => `- ${reportMark(f, o.intended)}${line(f)}`), ""].join("\n"));
  mkdirSync(recordDir(), { recursive: true });
  if (!o.only) writeWhole(path, JSON.stringify({ url: o.url, base, states: o.states, commit: served?.commit ?? null, at: new Date().toISOString(), findings: res.findings.length, intended: o.intended, unaccounted: res.unaccounted.length, notFilmed: res.unaccounted.filter((f) => f.notFilmed).length, report }, null, 2));
  for (const id of res.unknownIntended) console.error(`live-walk: --intended ${id} matches no finding of this walk`);
  if (!res.unaccounted.length) { console.log(`live-walk: nothing unaccounted (${res.findings.length} finding(s) marked intended or on the base too). Report: ${report}`); process.exit(EXIT.OK); }
  for (const l of leftText(res, o.intended)) console.error(l);
  console.error(`Report: ${report}`);
  process.exit(EXIT.FINDINGS);
}

const invoked = process.argv[1] && realpathSync(process.argv[1]);
if (invoked && invoked === realpathSync(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
