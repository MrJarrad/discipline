// row-add / row-alloc — the tool picks the number; a duplicate cannot land (DISC-167).
// Run: node --test hooks/scripts/row-add.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, utimesSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { rowAdd } from "./row-add.mjs";
import { crossFileDupIds } from "./list-drift-check.mjs";
import { acquireVaultLock, highestUsed, lockPath, STALE_MS, WAIT_MS } from "./lib/row-alloc.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const QUEUE = `---\nname: zz-queue\nkind: queue\nprefix: ZZ\n---\n\n**Next free number: 601** (highest used 600).\n\n| # | Needed | Where | Why | Recommended |\n|---|---|---|---|---|\n| ZZ-600 | ~~old~~ done | | | |\n`;
const BACKLOG = `---\nname: zz-backlog\nkind: backlog\nprefix: ZZ\n---\n\n**Next free number: 193.**\n\n## Open\n\n| # | Item | Raised | Status | Notes |\n| - | --- | --- | --- | --- |\n| ZZ-192 | thing | 2026-10-01 | open | |\n`;
const SEARCHED = "grep queue + decisions + references for the topic: nothing found";
const mkVault = () => {
  const v = mkdtempSync(join(tmpdir(), "rowadd-"));
  mkdirSync(join(v, "projects/zz"), { recursive: true });
  writeFileSync(join(v, "projects/zz/zz-queue.md"), QUEUE);
  writeFileSync(join(v, "projects/zz/zz-backlog.md"), BACKLOG);
  return v;
};
const ids = (v, f) => [...readFileSync(join(v, `projects/zz/zz-${f}.md`), "utf8").matchAll(/^\| (ZZ-\d+)/gm)].map((m) => m[1]);

test("a backlog add gets a number above the QUEUE's range too (one sequence per prefix)", () => {
  const v = mkVault();
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "new thing", offline: true });
  assert.equal(r.ok, true);
  assert.equal(r.id, "ZZ-601");
  assert.ok(ids(v, "backlog").includes("ZZ-601"));
  assert.deepEqual(crossFileDupIds(v), []);
});

test("a queue add is numbered from the backlog's range as well, and bumps the marker", () => {
  const v = mkVault();
  writeFileSync(join(v, "projects/zz/zz-backlog.md"), BACKLOG.replace("ZZ-192", "ZZ-900").replace("193.", "901."));
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "need X", where: "w", why: "y", recommended: "r", offline: true });
  assert.equal(r.id, "ZZ-901");
  assert.match(readFileSync(join(v, "projects/zz/zz-queue.md"), "utf8"), /Next free number: 902/);
});

test("a number typed by hand that collides across queue and backlog is reported", () => {
  const v = mkVault();
  writeFileSync(join(v, "projects/zz/zz-backlog.md"), BACKLOG + "| ZZ-600 | clash | d | open | |\n");
  const d = crossFileDupIds(v);
  assert.equal(d.length, 1);
  assert.equal(d[0].kind, "dup-id");
  assert.match(d[0].msg, /ZZ-600 is in both/);
});

test("refusals: unknown prefix, bad target, pipe in text, no text", () => {
  const v = mkVault();
  assert.match(rowAdd({ vault: v, prefix: "QQ", to: "backlog", owner: "Agent", text: "x", offline: true }).reason, /no project queue declares prefix QQ/);
  assert.match(rowAdd({ vault: v, prefix: "ZZ", to: "nope", text: "x", offline: true }).reason, /queue or backlog/);
  assert.match(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "a|b", offline: true }).reason, /must not contain \|/);
  assert.match(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: " ", offline: true }).reason, /--text is required/);
});

test("highestUsed counts struck rows and the marker reservation", () => {
  assert.equal(highestUsed(["| ZZ-5 | ~~x~~ |\n", "**Next free number: 40.**"]), 39);
});

test("origin/main is part of the floor: a row another session already took is not reused", () => {
  const origin = mkdtempSync(join(tmpdir(), "rowadd-origin-"));
  execFileSync("git", ["init", "-q", "-b", "main", origin]);
  const v = mkVault();
  // the other session's copy of origin/main carries ZZ-650
  mkdirSync(join(origin, "projects/zz"), { recursive: true });
  writeFileSync(join(origin, "projects/zz/zz-queue.md"), QUEUE.replace("| ZZ-600 |", "| ZZ-650 | n | | | |\n| ZZ-600 |"));
  writeFileSync(join(origin, "projects/zz/zz-backlog.md"), BACKLOG);
  const g = (cwd, ...a) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd });
  g(origin, "add", "-A"); g(origin, "commit", "-qm", "o");
  g(v, "init", "-q", "-b", "main"); g(v, "remote", "add", "origin", origin);
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "n" });
  assert.equal(r.id, "ZZ-651");
  assert.deepEqual(r.warnings, []);
});

test("offline / no origin: falls back to local with a warning, still adds", () => {
  const v = mkVault();
  execFileSync("git", ["init", "-q", "-b", "main", v]);
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "n" });
  assert.equal(r.ok, true);
  assert.match(r.warnings[0], /could not reach origin\/main/);
});

test("race: 8 parallel CLI adds get 8 distinct IDs and no duplicate lands", async () => {
  const v = mkVault();
  const run = (to) => new Promise((res) => {
    const c = spawn("node", [join(here, "row-add.mjs"), "--vault", v, "--prefix", "ZZ", ...(to === "queue" ? ["--to", to, "--kind", "decision", "--searched", SEARCHED] : ["--to", to, "--owner", "Agent"]), "--text", "r", "--offline"]);
    let out = ""; c.stdout.on("data", (d) => (out += d)); c.on("close", (code) => res({ code, id: out.trim() }));
  });
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => run(i % 2 ? "queue" : "backlog")));
  assert.ok(results.every((r) => r.code === 0), JSON.stringify(results));
  assert.equal(new Set(results.map((r) => r.id)).size, 8);
  const all = [...ids(v, "queue"), ...ids(v, "backlog")];
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(crossFileDupIds(v), []);
  assert.equal(existsSync(lockPath(v)), false);
});

test("a stale lock (older than 30 s) is broken, not waited on", () => {
  const v = mkVault();
  writeFileSync(lockPath(v), "999999");
  const old = new Date(Date.now() - 120_000);
  utimesSync(lockPath(v), old, old);
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "n", offline: true }).ok, true);
});

test("WAIT_MS outlasts STALE_MS, so a waiter reaches a dead holder's stale break", () => {
  assert.ok(WAIT_MS > STALE_MS);
});

test("release() removes only a lock it still owns", () => {
  const v = mkVault();
  const releaseA = acquireVaultLock(v);
  unlinkSync(lockPath(v)); // A's lock is broken out from under it (e.g. judged stale)
  const releaseB = acquireVaultLock(v);
  releaseA(); // must not remove B's lock
  assert.equal(existsSync(lockPath(v)), true);
  releaseB();
  assert.equal(existsSync(lockPath(v)), false);
});

test("stale break is atomic: six waiters on one stale lock never hold it together", async () => {
  const v = mkVault();
  writeFileSync(lockPath(v), "dead");
  const old = new Date(Date.now() - 120_000);
  utimesSync(lockPath(v), old, old);
  const marker = join(v, "holders");
  const worker = `import { acquireVaultLock } from ${JSON.stringify(join(here, "lib/row-alloc.mjs"))};
    import { openSync, closeSync, unlinkSync } from "node:fs";
    const go = Date.now() + 300; while (Date.now() < go) {}
    const rel = acquireVaultLock(${JSON.stringify(v)});
    let bad = 0; try { closeSync(openSync(${JSON.stringify(marker)}, "wx")); } catch { bad = 1; }
    const t = Date.now() + 80; while (Date.now() < t) {}
    if (!bad) unlinkSync(${JSON.stringify(marker)});
    rel(); process.exit(bad);`;
  const codes = await Promise.all(Array.from({ length: 6 }, () => new Promise((res) => {
    spawn("node", ["--input-type=module", "-e", worker]).on("close", res);
  })));
  assert.deepEqual(codes, [0, 0, 0, 0, 0, 0]);
  assert.equal(existsSync(lockPath(v)), false);
});

test("row-add rolls the write back when the new ID would appear twice (seen !== 1)", () => {
  // A concurrent writer (one that ignores the lock) lands the same number in the queue while
  // origin is being fetched; the fetch's ext transport is the in-lock hook that does it.
  const v = mkVault();
  const inject = join(v, "inject.sh");
  writeFileSync(inject, `printf '| ZZ-601 | racer | | | |\\n' >> ${join(v, "projects/zz/zz-queue.md")}\nexit 1\n`);
  execFileSync("git", ["init", "-q", "-b", "main", v]);
  execFileSync("git", ["-C", v, "remote", "add", "origin", `ext::sh ${inject}`]);
  const env = process.env;
  const saved = [env.GIT_CONFIG_COUNT, env.GIT_CONFIG_KEY_0, env.GIT_CONFIG_VALUE_0];
  env.GIT_CONFIG_COUNT = "1"; env.GIT_CONFIG_KEY_0 = "protocol.ext.allow"; env.GIT_CONFIG_VALUE_0 = "always";
  let r;
  try { r = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "n" }); } finally {
    [env.GIT_CONFIG_COUNT, env.GIT_CONFIG_KEY_0, env.GIT_CONFIG_VALUE_0] = saved;
    for (const k of ["GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"]) if (env[k] === undefined) delete env[k];
  }
  assert.equal(r.ok, false);
  assert.match(r.reason, /ZZ-601 would appear 2 times.*rolled back/);
  assert.equal(readFileSync(join(v, "projects/zz/zz-backlog.md"), "utf8"), BACKLOG);
  assert.equal(existsSync(lockPath(v)), false);
});

test("an idea row is added as `idea` and stays off Needed from you until 30 days old (idea lifecycle)", async () => {
  const v = mkVault();
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "idea: a lightning strike", status: "idea", offline: true });
  assert.equal(r.ok, true);
  const file = join(v, "projects/zz/zz-backlog.md");
  assert.match(readFileSync(file, "utf8"), new RegExp(`\\| ${r.id} \\| idea: a lightning strike \\| [^|]+\\| idea \\|`));
  const { openRows, render } = await import("./open-rows.mjs");
  assert.doesNotMatch(render(openRows(v, ["ZZ"])), /idea: a lightning strike/);
  // the same row raised 40 days ago is offered once, tagged keep or drop
  const old = new Date(Date.now() - 40 * 864e5).toISOString().slice(0, 10);
  writeFileSync(file, readFileSync(file, "utf8").replace(/\| \d{4}-\d{2}-\d{2} \| idea \|/, `| ${old} | idea |`));
  assert.match(render(openRows(v, ["ZZ"])), /idea: a lightning strike[\s\S]*keep or drop/);
});

test("row-add refuses a status outside open / waiting on operator, and --status on a queue row", () => {
  const v = mkVault();
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "x", status: "done (#1 abc1234)", offline: true }).ok, false);
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "x", status: "waiting on operator", offline: true }).ok, false);
});

test("DISC-178: a go for a release is refused through both doors with the rule's reason, whatever the row says; the gos the rule leaves with him pass", () => {
  // "Ship 1.233.0?" and "OK to cut 1.233.0?" slipped the wording check; "Release 1.233.0?" was its only catch (findings D-04).
  for (const text of ["Release again for the underline and design system?", "Ship 1.233.0?", "OK to cut 1.233.0?"]) for (const to of ["queue", "backlog"]) {
    const r = rowAdd({ vault: mkVault(), prefix: "ZZ", to, kind: "go", goFor: "release", searched: SEARCHED, text, status: to === "backlog" ? "waiting on operator" : undefined, offline: true });
    assert.equal(r.ok, false, `${to}: ${text}`);
    assert.match(r.reason, /release-follows-merge/);
    assert.match(r.reason, /--go-for visitor-change/);
    assert.match(r.reason, /--go-for second-rollback/);
  }
  for (const goFor of ["visitor-change", "second-rollback", "mac", "destructive"])
    assert.equal(rowAdd({ vault: mkVault(), prefix: "ZZ", to: "queue", kind: "go", goFor, searched: SEARCHED, text: "Release with SITE_MODE holding -> live?", offline: true }).ok, true, goFor);
  assert.equal(rowAdd({ vault: mkVault(), prefix: "ZZ", to: "backlog", status: "waiting on operator", kind: "go", goFor: "mac", text: "Is now a good time to take over your Mac (about 10 minutes)?", offline: true }).ok, true);
  assert.equal(rowAdd({ vault: mkVault(), prefix: "ZZ", to: "backlog", owner: "Agent", text: "Release?", offline: true }).ok, true, "a plain open backlog row is not an operator ask");
});

test("DISC-525: a go for a merge is refused, naming what stays his", () => {
  const r = rowAdd({ vault: mkVault(), prefix: "ZZ", to: "queue", kind: "go", goFor: "merge", searched: SEARCHED, text: "Merge the reviewed PR?", offline: true });
  assert.equal(r.ok, false);
  assert.match(r.reason, /What needs Jarrad/);
  assert.match(r.reason, /--go-for visitor-change/);
});

test("a go names what it is for from the list; anything else is refused with the list", () => {
  for (const goFor of [undefined, "", "ship", "Release"]) {
    const r = rowAdd({ vault: mkVault(), prefix: "ZZ", to: "queue", kind: "go", goFor, searched: SEARCHED, text: "Start it?", offline: true });
    assert.equal(r.ok, false, String(goFor));
    assert.match(r.reason, /--go-for merge\|release\|visitor-change\|second-rollback\|mac\|destructive/);
  }
});

test("sentences the wording checks refused are added once their kind is declared", () => {
  // Each was refused by a phrase list while asking something else (findings D-04).
  for (const text of [
    "Promote Dana to reviewer on the repo?", // read as a release
    "Deploy the staging worker so I can test webhooks?", // read as a release
    "Decide: drop the media grid from the home page?", // read as a link ask
    "Approve: share buttons on case study pages?", // read as a link ask
    "Approve moving the cards table to Postgres?", // read as a look ask
    "Which circle of clients do we email first?", // read as a look ask
    "Renew the font licence padding the budget by 10%?", // read as a look ask
  ]) assert.equal(rowAdd({ vault: mkVault(), prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text, offline: true }).ok, true, text);
});

test("DISC-179(1): the CLI leaves a marker naming the prefix, for the Stop hook", async () => {
  const v = mkVault();
  const dir = mkdtempSync(join(tmpdir(), "marker-"));
  execFileSync("node", [join(here, "row-add.mjs"), "--vault", v, "--prefix", "ZZ", "--to", "queue", "--kind", "decision", "--text", "pick one", "--searched", SEARCHED, "--offline"], { env: { ...process.env, DISCIPLINE_MARKER_DIR: dir } });
  process.env.DISCIPLINE_MARKER_DIR = dir;
  const { readMarkers } = await import("./lib/row-marker.mjs");
  const m = readMarkers(v);
  delete process.env.DISCIPLINE_MARKER_DIR;
  assert.equal(m.length, 1);
  assert.equal(m[0].prefix, "ZZ");
  assert.match(m[0].id, /^ZZ-\d+$/);
});

// DISC-221 L1 (s43): a queue row that cites other rows of its project is an ask built on
// list state, so it needs that state fresh (ruling lists-never-stale).
import { writeDriftStamp, DRIFT_STAMP_MINUTES } from "./lib/row-marker.mjs";

test("DISC-221 L1: a queue row citing a struck or done row is refused, naming it", () => {
  const v = mkVault();
  writeDriftStamp(v);
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "which next: ZZ-600 or ZZ-192?", offline: true });
  assert.equal(r.ok, false);
  assert.match(r.reason, /ZZ-600/);
  assert.match(r.reason, /not an open row/);
});

test("DISC-221 L1: a queue row citing open rows is refused with no recent list-drift-check run", () => {
  const v = mkVault();
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "pick the look for ZZ-192", offline: true });
  assert.equal(r.ok, false);
  assert.match(r.reason, /list-drift-check\.mjs --vault/);
});

test("DISC-221 L1: a fresh list-drift-check stamp lets the citing row in; a stale one does not", () => {
  const v = mkVault();
  writeDriftStamp(v, new Date(Date.now() - (DRIFT_STAMP_MINUTES + 1) * 60e3).toISOString());
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "pick the look for ZZ-192", offline: true }).ok, false);
  writeDriftStamp(v);
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "pick the look for ZZ-192", offline: true });
  assert.equal(r.ok, true, r.reason);
});

test("DISC-221 L1: a queue row citing no rows needs no stamp; another project's ID is not checked", () => {
  const v = mkVault();
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "approve the hero copy", offline: true }).ok, true);
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "same call as PF-938 elsewhere", offline: true }).ok, true);
});

test("DISC-221 L1: the list-drift-check CLI leaves the stamp row-add reads", () => {
  const v = mkVault();
  try { execFileSync(process.execPath, [join(here, "list-drift-check.mjs"), "--vault", v], { stdio: "ignore" }); } catch { /* findings exit 1; the stamp is written either way */ }
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "pick the look for ZZ-192", offline: true });
  assert.equal(r.ok, true, r.reason);
});

// DISC-259: the project's other file's "Next free number" marker rose in the same write, so list-drift-check
// has no next-free-stale finding after a row-add.
const marker = (v, f) => parseInt(/Next free number:\s*(\d+)/.exec(readFileSync(join(v, `projects/zz/zz-${f}.md`), "utf8"))[1], 10);
test("a backlog add raises the QUEUE's marker too (DISC-259)", () => {
  const v = mkVault();
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "new thing", offline: true });
  assert.equal(r.id, "ZZ-601");
  assert.equal(marker(v, "queue"), 602);
  assert.equal(marker(v, "backlog"), 602);
  assert.match(readFileSync(join(v, "projects/zz/zz-queue.md"), "utf8"), /\(highest used 601\)/);
});
test("a queue add raises the BACKLOG's marker too (DISC-259)", () => {
  const v = mkVault();
  rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "need X", where: "w", why: "y", recommended: "r", offline: true });
  assert.equal(marker(v, "backlog"), 602);
  assert.equal(marker(v, "queue"), 602);
});

// DISC-272 (operator 2026-11-08: "we can't be loosing track of these things"): a queue row that asks
// for a link, file or node is refused until the vault has been searched.
test("DISC-272: an info ask (a link, file or fact only he has) is refused without --searched through both doors, and added with it", () => {
  // "I need the Figma link…" and "Where is the Figma file for Wild?" slipped the wording check (findings D-04).
  for (const text of ["Send the Figma link for the Yardsale case study", "I need the Figma link for the Wild case study", "Where is the Figma file for Wild?"]) {
    for (const over of [{ to: "queue" }, { to: "backlog", status: "waiting on operator" }]) {
      const row = { vault: mkVault(), prefix: "ZZ", kind: "info", text, offline: true, ...over };
      const no = rowAdd(row);
      assert.equal(no.ok, false, text);
      assert.match(no.reason, /--searched/);
      assert.match(no.reason, /--kind info/);
      for (const searched of ["x", "none", "grep done"]) assert.equal(rowAdd({ ...row, searched }).ok, false, `thin: ${searched}`);
      assert.equal(rowAdd({ ...row, searched: "grep references/ + projects/zz/ for yardsale figma: nothing" }).ok, true, text);
    }
  }
});

test("DISC-360: a queue ask of any kind needs --searched, and the row prints it", () => {
  const v = mkVault();
  const ask = { vault: v, prefix: "ZZ", to: "queue", kind: "decision", text: "Pick the footer blur strength", where: "preview", why: "call", recommended: "medium", offline: true };
  const no = rowAdd(ask);
  assert.equal(no.ok, false);
  assert.match(no.reason, /--searched/);
  assert.equal(rowAdd({ ...ask, searched: "x" }).ok, false, "a thin --searched does not count");
  const yes = rowAdd({ ...ask, searched: "grep blur in projects/zz decisions + queue + references: nothing" });
  assert.equal(yes.ok, true);
  assert.match(readFileSync(join(v, "projects/zz/zz-queue.md"), "utf8"), /Searched: grep blur in projects\/zz decisions/);
});

test("DISC-360: a plain backlog row and a queue fold-in need no --kind and no --searched", () => {
  const v = mkVault();
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "Fix the footer blur strength", offline: true }).ok, true);
  const q = rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "Choose a headline for the launch page", offline: true });
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "queue", mergeInto: q.id, text: "also at 375", offline: true }).ok, true);
});

// s76 lesson 3: row-add raises the next-free marker in BOTH of the project's list files, so a commit that
// stages only the file it added to fails the vault `lists` check. The CLI names both files to stage.
test("s76 L3: the CLI names both of the project's list files to stage, on stderr; stdout stays the row id", () => {
  const v = mkVault();
  const r = spawnSync("node", [join(here, "row-add.mjs"), "--vault", v, "--prefix", "ZZ", "--to", "queue", "--kind", "decision", "--text", "pick one", "--searched", SEARCHED, "--offline"], { encoding: "utf8", env: { ...process.env, DISCIPLINE_MARKER_DIR: mkdtempSync(join(tmpdir(), "marker-")) } });
  assert.match(r.stdout.trim(), /^ZZ-\d+$/);
  assert.match(r.stderr, /row-add: stage projects\/zz\/zz-queue\.md projects\/zz\/zz-backlog\.md/);
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Agent", text: "another distinct idea about colour", offline: true }).files.length, 2);
});

test("DISC-336: an open backlog row without an owner label is refused, with the way out named", () => {
  const v = mkVault();
  const r = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", text: "an unlabelled thing", offline: true });
  assert.equal(r.ok, false);
  assert.match(r.reason, /unlabelled backlog row refused.*Agent\.`, `Mac\.` or `Operator\.`.*--owner/);
});

test("DISC-336: --owner writes the trailing label; a text that already ends in one is kept; a bad owner is refused", () => {
  const v = mkVault();
  const a = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Mac", text: "check it in WebKit", offline: true });
  assert.match(readFileSync(join(v, "projects/zz/zz-backlog.md"), "utf8"), new RegExp(`\\| ${a.id} \\| check it in WebKit\\. Mac\\. \\|`));
  const b = rowAdd({ vault: v, prefix: "ZZ", to: "backlog", text: "build the footer test now. Agent.", offline: true });
  assert.match(readFileSync(join(v, "projects/zz/zz-backlog.md"), "utf8"), new RegExp(`\\| ${b.id} \\| build the footer test now\\. Agent\\. \\|`));
  assert.match(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", owner: "Robot", text: "x thing", offline: true }).reason, /--owner is Agent, Mac or Operator/);
});

test("DISC-336: a waiting-on-operator idea, a queue row and a merge need no owner label", () => {
  const v = mkVault();
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", text: "idea: a lightning strike", status: "waiting on operator", kind: "decision", offline: true }).ok, true);
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "pick the release day", where: "w", why: "y", recommended: "r", offline: true }).ok, true);
});

// DISC-367: a look ask quotes the rulings it was checked against (lesson 2026-11-24-s110) and carries the link he looks at.
const RULING = '"you shouldn\'t see an actual circle" — fleet/rulings/pf-1553.md';
const LINK = "https://preview.example.test/footer";
const LOOK = { prefix: "ZZ", to: "queue", kind: "look", text: "Pick the tone for the footer on phones", where: "phone width", why: "y", recommended: "r", offline: true };
const look = (over) => rowAdd({ ...LOOK, vault: mkVault(), ...over });

test("DISC-367: a look ask with no --rulings is refused, naming the flag and the none-found form, whatever its wording", () => {
  // "Pick the tone…" and "Is the hero too tall on phones?" slipped the wording check (findings D-04).
  for (const text of ["How should the footer buttons turn yellow at the circle edge?", "Pick the tone for the footer on phones", "Is the hero too tall on phones?"]) {
    const r = look({ text, link: LINK });
    assert.equal(r.ok, false, text);
    assert.match(r.reason, /--rulings/);
    assert.match(r.reason, /none-found/);
  }
});

test("DISC-367: a look ask with rulings and a link is added; the row prints the ruling in Needed and the link in Where", () => {
  const v = mkVault();
  const r = look({ vault: v, rulings: [RULING], link: LINK });
  assert.equal(r.ok, true, r.reason);
  const row = readFileSync(join(v, "projects/zz/zz-queue.md"), "utf8").split("\n").find((l) => l.startsWith(`| ${r.id} `)).split("|").map((c) => c.trim());
  assert.equal(row[2], `Pick the tone for the footer on phones Rulings: ${RULING}`);
  assert.equal(row[3], `phone width ${LINK}`);
});

test("a look ask with no --link, or one that is not an https URL, is refused; a link already in --where is not printed twice", () => {
  for (const link of [undefined, "", "the preview", "http://preview.example.test", "https://a.test and more"]) {
    const r = look({ rulings: [RULING], link });
    assert.equal(r.ok, false, String(link));
    assert.match(r.reason, /--link/);
  }
  const v = mkVault();
  const r = look({ vault: v, rulings: [RULING], link: LINK, where: `footer at ${LINK}` });
  assert.equal(readFileSync(join(v, "projects/zz/zz-queue.md"), "utf8").split(LINK).length, 2);
  assert.equal(r.ok, true);
});

test("DISC-367: --rulings none-found needs a --searched that says what was searched, and then the row says it", () => {
  for (const searched of [undefined, "x", "none", "grep done"]) {
    const r = look({ rulings: ["none-found"], link: LINK, searched });
    assert.equal(r.ok, false, String(searched));
    assert.match(r.reason, /searched/);
  }
  const v = mkVault();
  const r = look({ vault: v, rulings: ["none-found"], link: LINK, searched: "docs/site card badge; grep badge in decisions + queue" });
  assert.equal(r.ok, true, r.reason);
  assert.match(readFileSync(join(v, "projects/zz/zz-queue.md"), "utf8"), /Rulings: none found — searched: docs\/site card badge/);
});

test("DISC-367: a ruling without a quote or a path is refused", () => {
  for (const bad of ["it was approved", '"short" — fleet/rulings/x.md', '"you shouldn\'t see an actual circle"'])
    assert.equal(look({ rulings: [bad], link: LINK }).ok, false, bad);
});

test("DISC-367: the backlog waiting-on-operator door checks a look ask by the same flags, and prints the link in the row", () => {
  const base = { ...LOOK, to: "backlog", status: "waiting on operator", where: undefined, why: undefined, recommended: undefined };
  assert.equal(rowAdd({ ...base, vault: mkVault(), link: LINK }).ok, false);
  assert.equal(rowAdd({ ...base, vault: mkVault(), rulings: [RULING] }).ok, false);
  const v = mkVault();
  assert.equal(rowAdd({ ...base, vault: v, rulings: [RULING], link: LINK }).ok, true);
  assert.ok(readFileSync(join(v, "projects/zz/zz-backlog.md"), "utf8").includes(`Rulings: ${RULING} Link: ${LINK}`));
});

test("an ask of the operator through the backlog door needs --kind too; a decision there needs no --searched", () => {
  const base = { prefix: "ZZ", to: "backlog", status: "waiting on operator", text: "An idea about blur", offline: true };
  assert.match(rowAdd({ ...base, vault: mkVault() }).reason, /--kind look\|decision\|go\|info/);
  assert.equal(rowAdd({ ...base, vault: mkVault(), kind: "decision" }).ok, true);
});

test("a flag that belongs to another kind, or to no ask at all, is refused by name", () => {
  const q = { prefix: "ZZ", to: "queue", kind: "decision", searched: SEARCHED, text: "Pick one", offline: true };
  assert.match(rowAdd({ ...q, vault: mkVault(), kind: "decision", link: LINK }).reason, /belong to --kind look/);
  assert.match(rowAdd({ ...q, vault: mkVault(), kind: "info", rulings: [RULING] }).reason, /belong to --kind look/);
  assert.match(rowAdd({ ...q, vault: mkVault(), kind: "decision", goFor: "merge" }).reason, /belongs to --kind go/);
  assert.match(rowAdd({ vault: mkVault(), prefix: "ZZ", to: "backlog", owner: "Agent", text: "Fix it", kind: "decision", offline: true }).reason, /apply to an ask of the operator/);
});

test("the CLI reads --kind, --link, --go-for and repeated --rulings", () => {
  const cli = (...args) => spawnSync("node", [join(here, "row-add.mjs"), "--vault", mkVault(), "--prefix", "ZZ", "--to", "queue", "--text", "Pick the tone", "--offline", ...args],
    { encoding: "utf8", env: { ...process.env, DISCIPLINE_MARKER_DIR: mkdtempSync(join(tmpdir(), "mk-")) } });
  assert.equal(cli().status, 1);
  assert.match(cli().stderr, /--kind look\|decision\|go\|info/);
  assert.equal(cli("--kind", "look", "--rulings", RULING, "--rulings", RULING.replace("pf-1553", "pf-9"), "--link", LINK).status, 0);
  assert.equal(cli("--kind", "go", "--go-for", "release", "--searched", SEARCHED).status, 1);
  assert.equal(cli("--kind", "go", "--go-for", "merge", "--searched", SEARCHED).status, 1);
  assert.equal(cli("--kind", "go", "--go-for", "mac", "--searched", SEARCHED).status, 0);
});

test("an `idea` row needs no owner label (idea lifecycle)", () => {
  const v = mkVault();
  assert.equal(rowAdd({ vault: v, prefix: "ZZ", to: "backlog", text: "idea: a lightning strike", status: "idea", offline: true }).ok, true);
});

// D-04: what a queue row asks is declared with --kind and checked by flag, never read from its wording.
test("a queue row with no --kind is refused with the list of kinds; an unknown kind too", () => {
  for (const kind of [undefined, "", "question", "LOOK"]) {
    const r = rowAdd({ vault: mkVault(), prefix: "ZZ", to: "queue", kind, text: "Pick the footer blur strength", searched: SEARCHED, offline: true });
    assert.equal(r.ok, false, String(kind));
    assert.match(r.reason, /--kind look\|decision\|go\|info/);
  }
});
