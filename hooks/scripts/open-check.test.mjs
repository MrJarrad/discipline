import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, loadPlaywright } from "./open-check.mjs";

let chromium = null;
try { ({ chromium } = loadPlaywright()); } catch { /* no browser on this machine: the tests skip */ }
const skip = chromium ? false : "playwright is not installed here";

const page = (name, html) => { const f = join(mkdtempSync(join(tmpdir(), "open-check-")), `${name}.html`); writeFileSync(f, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title>${html}</html>`); return f; };
const kinds = (r) => [...new Set(r.findings.map((f) => f.check))].sort();
const run = (html) => check(page("p", html), { chromium, widths: [390] });

const GOOD = `<style>:root{--ink:#111;--paper:#fff;--accent:#2f5bea}body{color:var(--ink);background:var(--paper)}a,button{color:var(--accent)}:focus-visible{outline:2px solid var(--accent)}
@keyframes spin{to{transform:rotate(1turn)}}.dot{animation:spin 2s linear infinite}@media (prefers-reduced-motion:reduce){.dot{animation:none}}</style>
<body><a href="#main">Skip to content</a><nav><a href="#work">Work</a></nav><main id="main"><h1>Studio</h1><h2 id="work">Work</h2><p class="dot">.</p><button>Say hello</button></main></body>`;

test("a page with one main, ordered headings, a skip link, visible focus and calm reduced motion is clean", { skip }, async () => {
  const r = await run(GOOD);
  assert.deepEqual(r.findings, []);
  assert.equal(r.ok, true);
});

test("no main, two h1s and a skipped heading level are landmark findings", { skip }, async () => {
  const r = await run(`<body><h1>A</h1><h1>B</h1><h3>C</h3></body>`);
  assert.deepEqual(kinds(r), ["landmarks"]);
  assert.equal(r.findings.length, 3);
});

test("links before main with no skip link is a finding", { skip }, async () => {
  const r = await run(`<body><nav><a href="/x">X</a></nav><main><h1>A</h1></main></body>`);
  assert.deepEqual(kinds(r), ["landmarks"]);
});

test("a control with its focus outline removed and nothing in its place is named", { skip }, async () => {
  const r = await run(`<style>button{outline:none}</style><body><main><h1>A</h1><button>Buy now</button></main></body>`);
  assert.deepEqual(kinds(r), ["focus"]);
  assert.match(r.findings[0].what, /Buy now/);
});

test("an animation that keeps running under reduced motion is a finding", { skip }, async () => {
  const r = await run(`<style>@keyframes spin{to{transform:rotate(1turn)}}.dot{animation:spin 2s linear infinite}</style><body><main><h1>A</h1><p class="dot">.</p></main></body>`);
  assert.deepEqual(kinds(r), ["motion"]);
});

test("colours written raw across many rules are a finding; the same colours named once are not", { skip }, async () => {
  const rules = (v) => Array.from({ length: 12 }, (_, i) => `.c${i}{color:${v(i)}}`).join("");
  const raw = await run(`<style>${rules((i) => `#1${i % 10}2233`)}</style><body><main><h1>A</h1></main></body>`);
  assert.deepEqual(kinds(raw), ["values"]);
  const named = await run(`<style>:root{--ink:#112233}${rules(() => "var(--ink)")}</style><body><main><h1>A</h1></main></body>`);
  assert.deepEqual(named.findings, []);
});

test("a page wider than the phone and a script error are load findings", { skip }, async () => {
  const r = await run(`<body><main><h1>A</h1><div style="width:900px">wide</div></main><script>nope()</script></body>`);
  assert.deepEqual(kinds(r), ["loads"]);
  assert.equal(r.findings.length, 2);
});

test("a bare control after a custom element with its own controls is still named, and the walk is not cut short", { skip }, async () => {
  const r = await run(`<style>:focus-visible{outline:2px solid blue}.bare{outline:none!important}</style><body><main><h1>A</h1><x-card></x-card><button class="bare">After</button></main>
<script>customElements.define("x-card",class extends HTMLElement{constructor(){super();this.attachShadow({mode:"open"}).innerHTML='<style>:focus-visible{outline:2px solid blue}</style><button>One</button><button>Two</button>'}})</script></body>`);
  assert.deepEqual(kinds(r), ["focus"]);
  assert.match(r.findings[0].what, /After/);
});
