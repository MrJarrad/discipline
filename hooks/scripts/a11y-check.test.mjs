import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, loadPlaywright, axeSource, scFromTags } from "./a11y-check.mjs";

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
