import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, loadPlaywright, axeSource, scFromTags } from "./a11y-check.mjs";
import { chromiumLaunchOptions } from "./lib/browser-launch.mjs";

let chromium = null, axe = null;
try { ({ chromium } = loadPlaywright()); axe = axeSource(); } catch { /* no browser or no axe-core on this machine: the browser tests skip */ }
const skip = chromium && axe ? false : "playwright or axe-core is not available here";

const page = (html) => { const f = join(mkdtempSync(join(tmpdir(), "a11y-check-")), "p.html"); writeFileSync(f, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title>${html}</html>`); return f; };
const run = (html, widths = [320]) => check(page(html), { chromium, axe, widths });
const scs = (r) => [...new Set(r.findings.map((f) => f.sc))].sort();

const BASE = `<style>body{color:#111;background:#fff;font:16px/1.5 sans-serif;margin:0}a,button{color:#1a3fbf;display:inline-block;min-height:44px;min-width:44px;padding:10px}:focus-visible{outline:2px solid #1a3fbf}</style>`;
const GOOD = `${BASE}<body><a href="#main">Skip to content</a><main id="main"><h1>Studio</h1><p>Hello.</p><button>Say hello</button></main></body>`;

test("success criteria are read from axe tags", () => {
  assert.deepEqual(scFromTags(["cat.color", "wcag2aa", "wcag143", "wcag2411", "wcag258"]), ["1.4.3", "2.4.11", "2.5.8"]);
});

test("a page with readable contrast, visible focus, big targets and no sideways scroll is clean, criterion by criterion", { skip }, async () => {
  const r = await run(GOOD);
  assert.deepEqual(r.findings, []);
  assert.equal(r.criteria["1.4.3"], "pass");
  assert.equal(r.criteria["2.4.7"], "pass");
});

test("pale grey text on white is a 1.4.3 contrast finding", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>Studio</h1><p style="color:#bbb">Faint words.</p></main></body>`);
  assert.deepEqual(scs(r), ["1.4.3"]);
  assert.equal(r.criteria["1.4.3"], "finding");
});

test("a button with its outline removed is a 2.4.7 focus finding", { skip }, async () => {
  const r = await run(`${BASE}<style>button{outline:none!important}</style><body><main><h1>A</h1><button>Buy now</button></main></body>`);
  assert.deepEqual(scs(r), ["2.4.7"]);
  assert.match(r.findings[0].what, /Buy now/);
});

test("a control a fixed bar covers whole when focused is a 2.4.11 finding", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button style="position:fixed;bottom:0;left:0">Hidden</button><div style="position:fixed;bottom:0;left:0;width:100%;height:80px;background:#fff"></div></main></body>`);
  assert.ok(scs(r).includes("2.4.11"), JSON.stringify(r.findings));
});

test("a page wider than 320px is a 1.4.10 reflow finding", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><div style="width:700px">wide</div></main></body>`);
  assert.ok(scs(r).includes("1.4.10"));
});

test("a 24px icon button at a phone width is a house target finding, and not at desktop", { skip }, async () => {
  const html = `${BASE}<style>.i{min-width:0;min-height:0;width:24px;height:24px;padding:0}</style><body><main><h1>A</h1><button class="i" aria-label="Close">x</button></main></body>`;
  const phone = await run(html);
  assert.deepEqual(scs(phone), ["house"]);
  assert.match(phone.findings[0].what, /Close/);
  const desk = await run(html, [1440]);
  assert.deepEqual(desk.findings, []);
});

test("focus that stops moving is a 2.1.2 trap; a control taken out of the Tab order on purpose is not a finding", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button>One</button><div role="button" tabindex="0" style="display:none">x</div><a href="/x" tabindex="-1">Out of reach</a><button>Two</button></main></body>`);
  assert.deepEqual(r.findings, [], "tabindex -1 is a deliberate choice, not checked as unreachable");
  const s = await run(`${BASE}<body><main><h1>A</h1><button>One</button><span id="s"></span><button>Two</button></main><script>document.querySelector('button').addEventListener('keydown',e=>{if(e.key==='Tab')e.preventDefault()})</script></body>`);
  assert.deepEqual(scs(s), ["2.1.2"]);
});

const SHADOW = `${BASE}<body><main><h1>A</h1><button>Before</button><x-card></x-card><button style="outline:none!important">After</button></main>
<script>customElements.define("x-card",class extends HTMLElement{constructor(){super();this.attachShadow({mode:"open"}).innerHTML='<style>button{min-height:44px;min-width:44px}:focus-visible{outline:2px solid #1a3fbf}</style><button>One</button><button>Two</button>'}})</script></body>`;
const FRAME = `${BASE}<body><main><h1>A</h1><button>Before</button><iframe title="Embed" srcdoc="<style>button{min-height:44px;min-width:44px}:focus-visible{outline:2px solid #1a3fbf}</style><button>In one</button><button>In two</button>"></iframe><button style="outline:none!important">After</button></main></body>`;

test("focus moving through a custom element's own controls is followed, not read as a trap, and the walk reaches what comes after", { skip }, async () => {
  const r = await run(SHADOW, [1440]);
  assert.deepEqual(scs(r), ["2.4.7"], JSON.stringify(r.findings));
  assert.match(r.findings[0].what, /After/);
});

test("focus moving through a same-page frame's controls is followed, not read as a trap", { skip }, async () => {
  const r = await run(FRAME, [1440]);
  assert.ok(!scs(r).includes("2.1.2"), JSON.stringify(r.findings));
  assert.ok(r.findings.some((f) => f.sc === "2.4.7" && /After/.test(f.what)), JSON.stringify(r.findings));
});

test("a visually hidden skip link is not a target finding", { skip }, async () => {
  const r = await run(`${BASE}<style>.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);min-width:0;min-height:0;padding:0}.sr:focus{position:static;width:auto;height:auto;clip:auto;min-height:44px;padding:10px}</style><body><a class="sr" href="#main">Skip to content</a><main id="main"><h1>A</h1><button>Go</button></main></body>`);
  assert.deepEqual(r.findings, []);
});

test("a criterion the run could not measure reads unmeasured, never pass", { skip }, async () => {
  const r = await run(GOOD, [1440]);
  assert.equal(r.criteria["1.4.10"], "unmeasured");
  assert.ok(r.unmeasured.some((u) => /1\.4\.10/.test(u)));
});

test("focus inside a closed shadow root is followed, not read as a trap", { skip }, async () => {
  const r = await run(SHADOW.replace('mode:"open"', 'mode:"closed"'), [1440]);
  assert.ok(!scs(r).includes("2.1.2"), JSON.stringify(r.findings));
  assert.ok(!r.unmeasured.some((u) => /Tab press/.test(u)), JSON.stringify(r.unmeasured));
});

test("Tab through a native date field's parts is not a trap, and the bare control after it is named", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><label>When <input type="date"></label><button style="outline:none!important">After</button></main></body>`, [1440]);
  assert.deepEqual(scs(r), ["2.4.7"], JSON.stringify(r.findings));
  assert.match(r.findings[0].what, /After/);
});

test("focus inside a closed shadow root on a plain div is followed, not a trap", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><div id="h"></div><button>After</button></main><script>document.getElementById("h").attachShadow({mode:"closed"}).innerHTML='<button>In one</button><button>In two</button>'</script></body>`, [1440]);
  assert.ok(!scs(r).includes("2.1.2"), JSON.stringify(r.findings));
  assert.ok(!r.unmeasured.some((u) => /Tab press/.test(u)), JSON.stringify(r.unmeasured));
});

test("a scrollable box Tab can reach is judged on its own focus indicator", { skip }, async () => {
  const r = await run(`${BASE}<style>.box{height:60px;overflow:auto;outline:none!important}</style><body><main><h1>A</h1><div class="box"><p>Long text no controls</p><p style="height:400px">more</p></div><button>After</button></main></body>`, [1440]);
  assert.ok(r.findings.some((f) => f.sc === "2.4.7" && /Long text/.test(f.what)), JSON.stringify(r.findings));
});

test("a focusable host with many controls in a closed shadow root is followed to the end, not a trap", { skip }, async () => {
  const inner = Array.from({ length: 15 }, (_, i) => `<button>In ${i + 1}</button>`).join("");
  const r = await run(`${BASE}<body><main><h1>A</h1><x-many tabindex="0"></x-many><button style="outline:none!important">After</button></main><script>customElements.define("x-many",class extends HTMLElement{constructor(){super();this.attachShadow({mode:"closed"}).innerHTML='<style>:focus-visible{outline:2px solid #1a3fbf}</style>${inner}'}})</script></body>`, [1440]);
  assert.ok(!scs(r).includes("2.1.2"), JSON.stringify(r.findings));
  assert.ok(r.findings.some((f) => f.sc === "2.4.7" && /After/.test(f.what)), JSON.stringify(r.findings));
});

test("a date field that keeps focus in its own part is still caught as a trap", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><input type="date" aria-label="When"><button>After</button></main><script>document.querySelector("input").addEventListener("keydown",e=>{if(e.key==="Tab")e.preventDefault()})</script></body>`, [1440]);
  assert.ok(scs(r).includes("2.1.2"), JSON.stringify(r.findings));
});

test("a control removed when it takes focus does not end the walk: the bare control after it is named, nothing reads unreached", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button>Before</button><button id="g">Gone on focus</button><button style="outline:none!important">After</button></main><script>document.getElementById("g").addEventListener("focus",e=>setTimeout(()=>e.target.remove(),0))</script></body>`, [1440]);
  assert.deepEqual(scs(r), ["2.4.7"], JSON.stringify(r.findings));
  assert.match(r.findings[0].what, /After/);
  assert.doesNotMatch(r.findings[0].what, /Gone/);
});

test("a page that navigates when a control takes focus marks the walk unmeasured, not a missed control", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button>Before</button><button id="n">Leaves on focus</button><button>After</button></main><script>if(!location.search)document.getElementById("n").addEventListener("focus",()=>{location.search="?gone"})</script></body>`, [1440]);
  assert.ok(!scs(r).includes("2.1.1"), JSON.stringify(r.findings));
  assert.equal(r.criteria["2.1.1"], "unmeasured");
  assert.ok(r.unmeasured.some((u) => /navigated/.test(u)), JSON.stringify(r.unmeasured));
});

test("each Tab press costs the same on a long page as on a short one", { skip }, async () => {
  const { tabWalk } = await import("./open-check.mjs");
  const browser = await chromium.launch(chromiumLaunchOptions()), time = async (n) => {
    const p = await browser.newPage();
    await p.setContent(`${BASE}<main><h1>A</h1>${"<p>Line of text <span>with</span> <em>parts</em></p>".repeat(n)}${"<button>B</button>".repeat(10)}</main>`);
    const t = Date.now(); const w = await tabWalk(p, 50); await p.close();
    assert.equal(w.finished, true); assert.equal(w.stops.length, 10);
    return Date.now() - t;
  };
  try {
    const short = await time(10), long = await time(4000);
    assert.ok(long < short * 4 + 1500, `walk took ${long} ms on a long page, ${short} ms on a short one`);
  } finally { await browser.close(); }
});

test("focus inside an <object>'s document is judged there, not on the <object>", { skip }, async () => {
  const f = page(`${BASE}<body><main><h1>A</h1><button>Before</button><object data="inner.html" type="text/html" aria-label="Embed" width="300" height="120"></object><button style="outline:none!important">After</button></main></body>`);
  writeFileSync(join(f, "..", "inner.html"), `<!doctype html><title>i</title><style>:focus-visible{outline:2px solid #1a3fbf}</style><button>Inside</button>`);
  const r = await check(f, { chromium, axe, widths: [1440] });
  const bare = r.findings.filter((x) => x.sc === "2.4.7").map((x) => x.what).join(" ");
  assert.doesNotMatch(bare, /object/, JSON.stringify(r.findings));
  assert.match(bare, /After/, JSON.stringify(r.findings));
});

test("two controls that pass Tab only to each other are a trap", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button id="a">One</button><button id="b">Two</button><button>After</button></main><script>const a=document.getElementById("a"),b=document.getElementById("b");b.addEventListener("keydown",e=>{if(e.key==="Tab"&&!e.shiftKey){e.preventDefault();a.focus()}})</script></body>`, [1440]);
  assert.ok(scs(r).includes("2.1.2"), JSON.stringify(r.findings));
});

test("an open modal dialog that keeps Tab inside is not a trap, and the inert page behind it is not unreached", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button>Behind</button><dialog><button>Close</button><button>Save</button></dialog></main><script>document.querySelector("dialog").showModal()</script></body>`, [1440]);
  assert.ok(!scs(r).includes("2.1.2"), JSON.stringify(r.findings));
  assert.ok(!scs(r).includes("2.1.1"), JSON.stringify(r.findings));
});

test("a page with no controls has nothing to reach: the keyboard criteria pass, not unmeasured", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><p>Text only.</p></main></body>`, [1440]);
  assert.equal(r.criteria["2.1.1"], "pass", JSON.stringify(r.unmeasured));
});

test("a dialog that holds focus among its own controls is not a trap, even without aria-modal", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button>Behind</button><div role="dialog" aria-label="Consent"><button>M1</button><button id="m2">M2</button></div></main><script>m2.addEventListener("keydown",e=>{if(e.key==="Tab"&&!e.shiftKey){e.preventDefault();document.querySelector("[role=dialog] button").focus()}})</script></body>`, [1440]);
  assert.ok(!scs(r).includes("2.1.2"), JSON.stringify(r.findings));
});

test("a loop that Escape lets focus out of is not a trap", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button id="a">One</button><button id="b">Two</button><button>After</button></main><script>let held=true;b.addEventListener("keydown",e=>{if(e.key==="Escape")held=false;if(held&&e.key==="Tab"&&!e.shiftKey){e.preventDefault();a.focus()}});a.addEventListener("keydown",e=>{if(e.key==="Escape"){held=false;b.focus()}})</script></body>`, [1440]);
  assert.ok(!scs(r).includes("2.1.2"), JSON.stringify(r.findings));
});

test("a frame that fails to load, placed last, does not stop the walk coming round", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button>Before</button><iframe title="Broken" src="file:///nonexistent/inner.html"></iframe></main></body>`, [1440]);
  assert.ok(!r.unmeasured.some((u) => /without coming back round/.test(u)), JSON.stringify(r.unmeasured));
});

test("a loop of several stops that Escape switches off, without moving focus, is not a trap", { skip }, async () => {
  const r = await run(`${BASE}<body><main><h1>A</h1><button>Before</button><button id="w1">W1</button><button id="w2">W2</button><button>After</button></main><script>let held=true;document.addEventListener("keydown",e=>{if(e.key==="Escape")held=false});w2.addEventListener("keydown",e=>{if(held&&e.key==="Tab"&&!e.shiftKey){e.preventDefault();w1.focus()}})</script></body>`, [1440]);
  assert.ok(!scs(r).includes("2.1.2"), JSON.stringify(r.findings));
});

/* Radix's roving-focus group, as it renders: the root is tabindex 0, its items tabindex -1, and focusing the root hands focus on
   to the selected item (or the first) before the browser paints. Tab therefore only ever reports the item. */
const roving = (role, label, items, selected) => `<div role="${role}" aria-label="${label}" tabindex="0" style="outline:none;display:flex">${items.map((t, i) => `<button type="button" role="radio" aria-checked="${i === selected}" tabindex="-1">${t}</button>`).join("")}</div>`;
const ROVING_JS = `<script>for (const g of document.querySelectorAll("[role=radiogroup]")) g.addEventListener("focus", (e) => { if (e.target === g) (g.querySelector("[aria-checked=true]") || g.querySelector("button")).focus(); });</script>`;

test("a roving-focus group root that hands focus to its selected item is reached, at a phone and a desktop width", { skip }, async () => {
  for (const [role, label] of [["radiogroup", "Date range"], ["radiogroup", "Plan"]]) {
    const r = await run(`${BASE}<body><main><h1>A</h1>${roving(role, label, ["7d", "30d", "90d"], 1)}<button>After</button></main>${ROVING_JS}</body>`, [320, 1440]);
    assert.ok(!scs(r).includes("2.1.1"), JSON.stringify(r.findings));
    assert.equal(r.criteria["2.1.1"], "pass");
  }
});
