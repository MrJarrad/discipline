#!/usr/bin/env node
/* a11y-check — the measured half of markup-standard's accessibility pass (WCAG 2.2 AA), run on a
   served page in Chromium at a phone and a desktop width (`skills/markup-standard/references/VERIFICATION.md`).

     node a11y-check.mjs <url | file.html> [--widths 320,1440]

   Measures, each finding named by its success criterion (sc) or "house" for a house rule:
     axe        axe-core with the wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa tags: contrast (1.4.3),
                names, roles and values (4.1.2), alt text (1.1.1), labels, target size (2.5.8) and the rest
                axe can decide. Text axe cannot measure (over an image or gradient) is listed as unmeasured.
     reflow     1.4.10: at a width under 400px nothing scrolls sideways
     keyboard   2.1.1 every visible control is reached with Tab (a tabindex container that hands focus to a control inside it, such as a Radix roving-focus root, is reached when that control is); 2.1.2 focus never sticks;
                2.4.7 every stop shows focus; 2.4.11 no stop is hidden whole under something else.
                The walk reads the focused element from the browser's accessibility tree, so focus inside
                custom elements, date fields and frames (of another origin too, where the browser lets
                the page read them) is followed. A frame it cannot read, or a page that navigates while
                focus moves, is listed as unmeasured. A criterion the run could not measure reads "unmeasured".
     targets    house: at a phone width every control that is not a link inside running text is at
                least 44 by 44px (`design-craft` references/jhd-web/components.md, touch-primary)
     motion     house: with reduced motion asked for, nothing is still animating after the page settles

   What a script cannot decide (non-text contrast, text resize and spacing, dragging alternatives,
   captions, form errors) is the by-hand half of the pass in VERIFICATION.md.

   Prints one JSON line {"a11yCheck":{"target","ok","criteria":{sc:"pass"|"finding"|"unmeasured"},"findings":[{sc,check,width,what}],
   "unmeasured":[…],"numbers":{…}}}; exit 0 clean, 1 on a finding, 2 when the page, the browser or axe-core could not be run. */
import { existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { chromiumLaunchOptions } from "./lib/browser-launch.mjs";
import { loadPlaywright, tabWalk } from "./open-check.mjs";

export { loadPlaywright };
export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
export const MEASURED = ["1.1.1", "1.3.1", "1.4.3", "1.4.10", "2.1.1", "2.1.2", "2.4.7", "2.4.11", "2.5.8", "4.1.2"];
export const LIMITS = { tabStops: 200, touch: 44, phone: 600, reflow: 400 };
export const AXE_VERSION = "4.14.1";

/* axe-core as the machine has it: the project's own, this plugin's, or a cached copy of the pinned version installed once. */
export function axeSource({ cache = join(homedir(), ".cache", "discipline-a11y", AXE_VERSION) } = {}) {
  const tries = [join(process.cwd(), "package.json"), import.meta.url, join(cache, "package.json")];
  for (const from of tries) { try { return createRequire(from).resolve("axe-core/axe.min.js"); } catch { /* next */ } }
  mkdirSync(cache, { recursive: true });
  execFileSync("npm", ["install", "--prefix", cache, "--no-save", "--no-audit", "--no-fund", "--silent", `axe-core@${AXE_VERSION}`], { stdio: "ignore" });
  return createRequire(join(cache, "package.json")).resolve("axe-core/axe.min.js");
}

/* "wcag143" → "1.4.3"; "wcag2411" → "2.4.11". */
export const scFromTags = (tags) => tags.map((t) => /^wcag(\d)(\d)(\d+)$/.exec(t)).filter(Boolean).map((m) => `${m[1]}.${m[2]}.${m[3]}`);

/* Runs in the page: visible controls Tab should reach, and controls too small to touch at a phone width. */
function controls([min]) {
  const visible = (el) => el.checkVisibility?.({ visibilityProperty: true, opacityProperty: false }) ?? el.getClientRects().length > 0;
  const name = (el) => `<${el.tagName.toLowerCase()}> "${(el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || el.labels?.[0]?.textContent || "").trim().slice(0, 30)}"`;
  const modal = document.querySelector("dialog:modal"); // an open modal dialog makes the rest of the page inert
  const tabbable = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex='-1'])")]
    .filter((el) => visible(el) && !el.disabled && !el.closest("[inert]") && (!modal || modal.contains(el)) && el.tabIndex >= 0 && !(el.type === "radio"));
  /* A container that is tabbable only through its own tabindex (a Radix roving-focus root) hands focus to a descendant the moment it
     takes it, so Tab reports the descendant and never the container: it is reached when any control inside it was. */
  const delegated = (el) => !el.matches("a[href], button, input, select, textarea, summary") && [...(window.__ids?.keys() ?? [])].some((r) => r !== el && el.contains(r));
  const unreached = tabbable.filter((el) => !window.__ids?.has(el) && !delegated(el)).map(name);
  const small = [];
  for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=switch], [role=checkbox]")) {
    if (!visible(el) || getComputedStyle(el).display === "inline") continue;
    const box = ["checkbox", "radio"].includes(el.type) && el.labels?.[0] ? el.labels[0] : el;
    const r = box.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue; // visually hidden until focused, such as a skip link
    if (r.width < min || r.height < min) small.push(`${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return { unreached, small, overflow: document.documentElement.scrollWidth - window.innerWidth };
}

export async function check(target, { widths = [320, 1440], chromium, axe = axeSource() } = {}) {
  const url = /^https?:\/\//.test(target) ? target : pathToFileURL(resolve(target)).href;
  if (url.startsWith("file:") && !existsSync(resolve(target))) throw new Error(`no file at ${target}`);
  const findings = [], unmeasured = [], numbers = {}, notMeasured = new Set();
  const add = (sc, check, width, what) => { if (!findings.some((f) => f.sc === sc && f.what === what)) findings.push({ sc, check, width, what }); };
  const browser = await chromium.launch(chromiumLaunchOptions());
  try {
    for (const width of widths) {
      const page = await browser.newPage({ viewport: { width, height: width < LIMITS.phone ? 844 : 900 } });
      await page.goto(url, { waitUntil: "load", timeout: 30000 });
      await page.waitForTimeout(1000);

      await page.addScriptTag({ path: axe });
      const a = await page.evaluate((tags) => window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations", "incomplete"] }), AXE_TAGS);
      for (const v of a.violations) {
        const where = v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ");
        for (const sc of scFromTags(v.tags).length ? scFromTags(v.tags) : ["axe"]) add(sc, "axe", width, `${v.id}: ${v.help} (${v.nodes.length}: ${where})`);
      }
      for (const v of a.incomplete.filter((i) => i.id === "color-contrast")) for (const n of v.nodes) unmeasured.push(`${width}px ${n.target.join(" ")}: contrast not measurable (${(n.any[0]?.data?.messageKey || "background unknown")})`);

      const walk = await tabWalk(page, LIMITS.tabStops);
      const c = await page.evaluate(controls, [LIMITS.touch]);
      if (!walk.finished || walk.trapped) for (const sc of ["2.1.1", "2.4.7", "2.4.11"]) notMeasured.add(sc);
      if (walk.navigated) unmeasured.push(`${width}px: the page navigated or reloaded while Tab moved focus after ${walk.stops.length} stops, so keyboard reach, focus shown and focus hidden are partly measured; if Tab alone caused it, that fails 3.2.1 On Focus`);
      else if (!walk.finished && !walk.trapped) unmeasured.push(`${width}px: the Tab walk stopped after ${walk.stops.length} stops without coming back round, so keyboard reach, focus shown and focus hidden are partly measured`);
      if (walk.opaque) unmeasured.push(`${width}px: ${walk.opaque} Tab press(es) landed where the check cannot read (a frame the browser will not let the page into, or an element it would not describe); check those by hand`);
      if (width < LIMITS.reflow && c.overflow > 1) add("1.4.10", "reflow", width, `the page scrolls sideways by ${c.overflow}px at ${width}px`);
      if (walk.trapped) add("2.1.2", "keyboard", width, `focus cannot leave by Tab or Escape: it stays at or circles back from ${walk.stops.at(-1).name}`);
      if (walk.finished && !walk.trapped && c.unreached.length) add("2.1.1", "keyboard", width, `${c.unreached.length} visible control(s) never reached with Tab: ${c.unreached.slice(0, 5).join(", ")}`);
      const bare = [...new Set(walk.stops.filter((s) => !s.shown).map((s) => s.name))];
      if (bare.length) add("2.4.7", "keyboard", width, `${bare.length} stop(s) show no focus indicator: ${bare.slice(0, 5).join(", ")}`);
      const hidden = [...new Set(walk.stops.filter((s) => s.obscured).map((s) => s.name))];
      if (hidden.length) add("2.4.11", "keyboard", width, `${hidden.length} stop(s) hidden whole when focused: ${hidden.slice(0, 5).join(", ")}`);
      if (width < LIMITS.phone && c.small.length) add("house", "targets", width, `${c.small.length} control(s) under ${LIMITS.touch}px at a phone width: ${c.small.slice(0, 5).join(", ")}`);
      numbers[width] = { axeViolations: a.violations.length, tabStops: walk.stops.length, focusable: walk.focusable, walkFinished: walk.finished };
      await page.close();
    }
    if (!widths.some((w) => w < LIMITS.reflow)) { notMeasured.add("1.4.10"); unmeasured.push(`reflow (1.4.10) runs only at a width under ${LIMITS.reflow}px; none was given`); }
    const page = await browser.newPage({ viewport: { width: widths[0], height: 844 }, reducedMotion: "reduce" });
    await page.goto(url, { waitUntil: "load", timeout: 30000 });
    await page.waitForTimeout(2500);
    const moving = await page.evaluate(() => document.getAnimations().filter((x) => x.playState === "running" && (x.effect?.getComputedTiming().activeDuration || 0) > 500).length);
    if (moving) add("house", "motion", widths[0], `${moving} animation(s) still running with reduced motion asked for`);
    await page.close();
  } finally { await browser.close(); }
  const criteria = Object.fromEntries([...new Set([...MEASURED, ...findings.map((f) => f.sc)])].sort().map((sc) => [sc, findings.some((f) => f.sc === sc) ? "finding" : notMeasured.has(sc) ? "unmeasured" : "pass"]));
  return { target, ok: findings.length === 0, criteria, findings, unmeasured, numbers };
}

if (process.argv[1] && process.argv[1].endsWith("a11y-check.mjs")) {
  const w = process.argv.indexOf("--widths");
  const target = process.argv.slice(2).find((x, i) => !x.startsWith("--") && i + 2 !== w + 1);
  if (!target) { console.error("usage: node a11y-check.mjs <url | file.html> [--widths 320,1440]"); process.exit(2); }
  try {
    const { chromium } = loadPlaywright();
    const r = await check(target, { chromium, ...(w > 0 ? { widths: process.argv[w + 1].split(",").map(Number) } : {}) });
    console.log(JSON.stringify({ a11yCheck: r }));
    for (const f of r.findings) console.error(`a11y-check: ${f.sc} ${f.check} (${f.width}px): ${f.what}`);
    process.exit(r.ok ? 0 : 1);
  } catch (e) { console.error(`a11y-check: could not run — ${String(e.message).split("\n")[0]}`); process.exit(2); }
}
