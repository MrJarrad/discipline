// merge-review-gate: a merge, in any shell form a thread can run it, lands only with a reviewer's `merge: yes` on the
// head it pins. The gate reads the PR from GitHub with gh; here gh is a stub on PATH that serves a fixture.
// Run: node --test hooks/bin/merge-review-gate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mergeForms, NOT_MERGES, UNREADABLE_MERGES } from "../scripts/lib/fixtures/merge-command-forms.mjs";

const gate = join(dirname(fileURLToPath(import.meta.url)), "merge-review-gate.mjs");
const HEAD = "2dcda8d0000000000000000000000000000000aa";
const heading = (sha = HEAD) => `## Review — round 1 of 2, tier LIGHT, head ${sha}`;
const YES = `${heading()}\n\n0 red, 1 amber.\n\nmerge: yes`;

/* A stub gh: `gh api <path>[?page=n]` prints the fixture's JSON for that path, 404s on any other, and logs each call. */
const STUB = `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const dir = path.dirname(process.argv[1]);
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, "calls.log"), args.join(" ") + "\\n");
const fx = JSON.parse(fs.readFileSync(path.join(dir, "fixture.json"), "utf8"));
const [p, q = ""] = (args.slice(1).find((a) => !a.startsWith("-")) || "").split("?");
if (args[0] !== "api" || !(p in fx)) { console.error("gh: Not Found (HTTP 404)"); process.exit(1); }
const page = Number(new URLSearchParams(q).get("page") || 1);
const v = fx[p];
console.log(JSON.stringify(v && v.pages ? v.pages[page - 1] || [] : Array.isArray(v) && page > 1 ? [] : v));
`;
function stubGh(fixture) {
  const dir = mkdtempSync(join(tmpdir(), "mrg-gh-"));
  writeFileSync(join(dir, "gh"), STUB);
  chmodSync(join(dir, "gh"), 0o755);
  writeFileSync(join(dir, "fixture.json"), JSON.stringify(fixture));
  return dir;
}
const calls = (dir) => (existsSync(join(dir, "calls.log")) ? readFileSync(join(dir, "calls.log"), "utf8").trim().split("\n") : []);

/* What GitHub holds for one PR. comments/reviews are [login, body, at?]; files are names or { pages: [[...], ...] }. */
function github({ owner = "MrJarrad", repo = "jhd-portfolio", n = 711, head = HEAD, me = "MrJarrad", comments = [], reviews = [], files = repo === "jhd-vault" ? undefined : ["src/app/page.tsx"], checks = [], allow, title = "A change", body = "", commits = [], issues = {} } = {}) {
  const base = `repos/${owner}/${repo}`;
  const post = (k) => ([login, body, at = "2026-11-09T08:00:00Z"]) => ({ body, user: { login }, [k]: at });
  const named = (list) => list.map((filename) => ({ filename, status: "added", additions: 1 }));
  return {
    ...(me ? { user: { login: me } } : {}),
    [`${base}/pulls/${n}`]: { number: n, state: "open", head: { sha: head }, title, body },
    [`${base}/pulls/${n}/commits`]: commits.map((message) => ({ commit: { message } })),
    ...Object.fromEntries(Object.entries(issues).map(([ref, v]) => [`repos/${ref.replace("#", "/issues/")}`, v])),
    [`${base}/issues/${n}/comments`]: comments.map(post("created_at")),
    [`${base}/pulls/${n}/reviews`]: reviews.map(post("submitted_at")),
    ...(allow ? { [`${base}/contents/.repo-clean.json`]: { content: Buffer.from(JSON.stringify({ allow })).toString("base64") } } : {}),
    ...(files ? { [`${base}/pulls/${n}/files`]: files.pages ? { pages: files.pages.map(named) } : named(files) } : {}),
    [`${base}/commits/${head}/check-runs`]: { total_count: checks.length, check_runs: checks.map(([name, conclusion, status = "completed", head_sha = head]) => ({ name, status, conclusion, head_sha })) },
  };
}

let n = 0;
const scratch = mkdtempSync(join(tmpdir(), "mrg-"));
/* Run the gate on one tool call. Returns { decision, reason, gh } (gh: the stub's directory, for its call log). */
function gateOn(input, fixture = {}, transcript = [], env = {}) {
  const gh = stubGh(fixture);
  const transcript_path = join(scratch, `t${n++}.jsonl`);
  writeFileSync(transcript_path, transcript.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const r = spawnSync(process.execPath, [gate], {
    input: typeof input === "string" ? input : JSON.stringify({ cwd: tmpdir(), transcript_path, ...input }),
    encoding: "utf8", env: { ...process.env, PATH: `${gh}:${process.env.PATH}`, GH_REPO: "", DISCIPLINE_VAULT_ROOT: "none", ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput : { permissionDecision: "allow", permissionDecisionReason: "" };
  return { decision: out.permissionDecision, reason: out.permissionDecisionReason, gh };
}
const bash = (command, fixture, transcript, env) => gateOn({ tool_name: "Bash", tool_input: { command } }, fixture, transcript, env);
const PUT = (repo = "jhd-portfolio", num = 711, sha = HEAD) => `gh api -X PUT repos/MrJarrad/${repo}/pulls/${num}/merge -f merge_method=squash -f sha=${sha}`;

/* ---- every command form: refused without the verdict, allowed with it ---- */

for (const form of mergeForms({ owner: "MrJarrad", repo: "jhd-portfolio", n: 711, sha: HEAD })) {
  test(`${form.name}: refused with no reviewer verdict, allowed with merge: yes on the head`, () => {
    const none = bash(form.command, github());
    assert.equal(none.decision, "deny");
    assert.match(none.reason, /MrJarrad\/jhd-portfolio#711/);
    assert.match(none.reason, /no reviewer verdict with merge: yes on head 2dcda8d/);
    assert.equal(bash(form.command, github({ comments: [["MrJarrad", YES]] })).decision, "allow");
  });
}

for (const [name, command, reason] of UNREADABLE_MERGES) {
  test(`${name}: refused with its reason and the form to use, never passed as unparsed`, () => {
    const r = bash(command, github({ comments: [["MrJarrad", YES]] }));
    assert.equal(r.decision, "deny");
    assert.match(r.reason, reason);
    assert.match(r.reason, /gh api -X PUT repos\/<owner>\/<repo>\/pulls\/<number>\/merge/);
  });
}

test("a command that merges nothing passes without a single gh call", () => {
  for (const command of NOT_MERGES) {
    const r = bash(command);
    assert.equal(r.decision, "allow", command);
    assert.deepEqual(calls(r.gh), [], command);
  }
});

test("a tool call that is neither Bash nor a merge passes", () => {
  assert.equal(gateOn({ tool_name: "Read", tool_input: { file_path: "/x" } }).decision, "allow");
});

/* ---- the pin ---- */

test("a merge that pins no head is refused, saying how to pin it, even with a verdict on the PR", () => {
  for (const command of ["gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/711/merge -f merge_method=squash", `gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/711/merge -f sha=${HEAD.slice(0, 7)}`, "gh pr merge 711 --squash -R MrJarrad/jhd-portfolio"]) {
    const r = bash(command, github({ comments: [["MrJarrad", YES]] }));
    assert.equal(r.decision, "deny", command);
    assert.match(r.reason, /sha=<40-hex head>/);
  }
});

test("a verdict on another head does not clear the pinned one", () => {
  const other = `${heading("1".repeat(40))}\n\nmerge: yes`;
  assert.equal(bash(PUT(), github({ comments: [["MrJarrad", other]] })).decision, "deny");
});

test("merge-after-review.mjs pins nothing: the verdict must be on the PR's live head", () => {
  const cmd = "node /plugin/hooks/scripts/merge-after-review.mjs --pr MrJarrad/jhd-portfolio#711 --repo /tmp";
  const moved = "f".repeat(40);
  assert.equal(bash(cmd, github({ head: moved, comments: [["MrJarrad", YES]] })).decision, "deny", "the verdict is on an older head");
  assert.equal(bash(cmd, github({ head: moved, comments: [["MrJarrad", `${heading(moved)}\n\nmerge: yes`]] })).decision, "allow");
});

/* ---- the verdict ---- */

test("a verdict posted as a PR review counts like a comment", () => {
  assert.equal(bash(PUT(), github({ reviews: [["MrJarrad", YES]] })).decision, "allow");
});

test("the latest review on the head decides: a later merge: no refuses, and the reason says so", () => {
  const no = `${heading()}\n\n1 red.\n\nmerge: no`;
  const r = bash(PUT(), github({ comments: [["MrJarrad", YES, "2026-11-09T08:00:00Z"]], reviews: [["MrJarrad", no, "2026-11-09T09:00:00Z"]] }));
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /says merge: no/);
});

test("a review that does not end with the literal verdict line refuses, and the reason gives the shape", () => {
  const r = bash(PUT(), github({ comments: [["MrJarrad", `${heading()}\n\n**merge: yes — 0 red, 1 amber.**`]] }));
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /does not end with the verdict line/);
  assert.match(r.reason, /last line exactly `merge: yes` or `merge: no`/);
});

test("a verdict past the first page of comments is still read", () => {
  const filler = Array.from({ length: 100 }, (_, i) => ["MrJarrad", `note ${i}`]);
  const fx = github();
  fx["repos/MrJarrad/jhd-portfolio/issues/711/comments"] = { pages: [filler, [["MrJarrad", YES]]].map((p) => p.map(([login, body]) => ({ body, user: { login }, created_at: "2026-11-09T08:00:00Z" }))) };
  assert.equal(bash(PUT(), fx).decision, "allow");
});

/* ---- who may post it ---- */

const ORG = { owner: "Jarrad-Harvey-Design", repo: "figma-agent-handoff-toolkit" };
const ORG_PUT = `gh api -X PUT repos/${ORG.owner}/${ORG.repo}/pulls/711/merge -f sha=${HEAD}`;
test("a verdict counts from the repo owner or the authenticated gh user, in any letter case, and from nobody else", () => {
  assert.equal(bash(PUT(), github({ comments: [["drive-by", YES]] })).decision, "deny");
  assert.equal(bash(PUT(), github({ me: null, comments: [["mrjarrad", YES]] })).decision, "allow", "the owner alone, gh user unreadable");
  assert.equal(bash(ORG_PUT, github({ ...ORG, comments: [["MrJarrad", YES]] })).decision, "allow", "org repo: the gh user");
  assert.equal(bash(ORG_PUT, github({ ...ORG, comments: [["drive-by", YES]] })).decision, "deny");
  const claim = `gh user: drive-by\n${YES}`;
  assert.equal(bash(ORG_PUT, github({ ...ORG, comments: [["drive-by", claim]] })).decision, "deny", "a comment cannot name itself trusted");
});

test("org repo with no readable gh user: refused, and the reason says whose verdict counts", () => {
  const r = bash(ORG_PUT, github({ ...ORG, me: null, comments: [["MrJarrad", YES]] }));
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /gh api user/);
});

/* ---- fails closed ---- */

test("a PR gh cannot read is refused, naming the failure", () => {
  const r = bash(PUT(), {});
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /could not be read from GitHub/);
  assert.match(r.reason, /404/);
});

test("unreadable hook input is refused", () => {
  const r = gateOn("{not json");
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /failed closed/);
});

test("two merges in one command: each needs its own verdict", () => {
  const fx = { ...github({ comments: [["MrJarrad", YES]] }), ...github({ repo: "handoff-css", n: 6 }) };
  const r = bash(`${PUT()} && ${PUT("handoff-css", 6)}`, fx);
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /MrJarrad\/handoff-css#6/);
  const both = { ...github({ comments: [["MrJarrad", YES]] }), ...github({ repo: "handoff-css", n: 6, comments: [["MrJarrad", YES]] }) };
  assert.equal(bash(`${PUT()} && ${PUT("handoff-css", 6)}`, both).decision, "allow");
});

/* ---- a GitHub MCP merge call is the same merge ---- */

const mcp = (tool_input, fixture) => gateOn({ tool_name: "mcp__github__merge_pull_request", tool_input }, fixture);
test("an MCP merge_pull_request call is held to the same verdict and pin", () => {
  const call = { owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 711, expectedHeadSha: HEAD };
  assert.equal(mcp(call, github()).decision, "deny");
  assert.equal(mcp(call, github({ comments: [["MrJarrad", YES]] })).decision, "allow");
  assert.equal(mcp({ ...call, expectedHeadSha: undefined }, github({ comments: [["MrJarrad", YES]] })).decision, "deny");
  assert.equal(mcp({ repo: "jhd-portfolio" }, github({ comments: [["MrJarrad", YES]] })).decision, "deny", "no PR named");
});

/* ---- the vault: records merge themselves, text agents follow needs the verdict, both need the drift stamp ---- */

const VAULT = { repo: "jhd-vault", n: 10 };
const VPUT = PUT("jhd-vault", 10);
const LIST_CHECK = join(dirname(gate), "..", "scripts", "list-drift-check.mjs");
const ORIGIN = "https://github.com/MrJarrad/jhd-vault";
const use = (name, id, input, cwd) => ({ type: "assistant", ...(cwd ? { cwd } : {}), message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
const res = (id, text) => ({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] } });
const stamp = (over = {}, cmd = `node ${LIST_CHECK} --vault /home/user/wt/vault-pr --new-vs /home/user/wt/vault-main`, { cwd, background } = {}) => [
  use("Bash", "d", { command: cmd, ...(background ? { run_in_background: true } : {}) }, cwd),
  res("d", `list-drift-check: 0 failing finding(s) added over base.\n` + JSON.stringify({ listDriftCheck: { head: HEAD, base: "b".repeat(40), added: 0, clean: true, origin: ORIGIN, ...over } })),
];
const RECORDS = ["projects/p/handovers/h.md", "projects/p/p-queue.md", "references/r.md"];

test("a records-only vault PR merges with no verdict once the drift stamp is in the session", () => {
  assert.equal(bash(VPUT, github({ ...VAULT, files: RECORDS }), stamp()).decision, "allow");
  const r = bash(VPUT, github({ ...VAULT, files: RECORDS }));
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /list-drift-check\.mjs/);
  assert.match(r.reason, /--new-vs/);
});

for (const path of ["CLAUDE.md", "fleet/rulings/2026-11-29-x.md", "projects/portfolio/portfolio-brief.md", "coordinator/CONTRACT.md", "scripts/cloud-start.sh", ".claude/settings.json", "queue/mac/pending/j.md"]) {
  test(`a vault PR touching ${path} is refused without a verdict and clears with one on the pinned head`, () => {
    const files = ["projects/p/p-queue.md", path];
    const r = bash(VPUT, github({ ...VAULT, files }), stamp());
    assert.equal(r.decision, "deny");
    assert.match(r.reason, /no reviewer verdict/);
    assert.equal(bash(VPUT, github({ ...VAULT, files, comments: [["MrJarrad", YES]] }), stamp()).decision, "allow");
    assert.equal(bash(VPUT, github({ ...VAULT, files, comments: [["MrJarrad", YES]] })).decision, "deny", "the verdict does not stand in for the drift stamp");
  });
}

test("a vault PR whose second page of files holds rule text is not records-only", () => {
  const pages = [Array.from({ length: 100 }, (_, i) => `references/r${i}.md`), ["CLAUDE.md"]];
  assert.equal(bash(VPUT, github({ ...VAULT, files: { pages } }), stamp()).decision, "deny");
});

test("a vault PR whose files cannot be listed is refused", () => {
  assert.equal(bash(VPUT, github(VAULT), stamp()).decision, "deny");
  assert.equal(bash(VPUT, github({ ...VAULT, files: [] }), stamp()).decision, "deny", "no files listed proves nothing");
});

test("a drift stamp that does not clear is refused (other head, findings added, dirty tree, other origin, a copy, a piped or --fix run, typed by hand)", () => {
  const fx = github({ ...VAULT, files: RECORDS });
  for (const over of [{ head: "1".repeat(40) }, { added: 2 }, { clean: false }, { origin: "https://github.com/someone/jhd-vault" }]) {
    assert.equal(bash(VPUT, fx, stamp(over)).decision, "deny", JSON.stringify(over));
  }
  assert.equal(bash(VPUT, fx, stamp({}, "node /tmp/list-drift-check.mjs --vault /v --new-vs /b")).decision, "deny", "a copy of the script is not proof");
  assert.equal(bash(VPUT, fx, stamp({}, `node ${LIST_CHECK} --vault /v --new-vs /b | tail -1`)).decision, "deny", "a piped run is not proof");
  assert.equal(bash(VPUT, fx, stamp({}, `node ${LIST_CHECK} --vault /v --new-vs /b --fix`)).decision, "deny", "a --fix run is not proof");
  const typed = [use("Bash", "d", { command: "echo ok" }), res("d", JSON.stringify({ listDriftCheck: { head: HEAD, base: "b".repeat(40), added: 0, clean: true, origin: ORIGIN } }))];
  assert.equal(bash(VPUT, fx, typed).decision, "deny", "a typed stamp is not a run");
  for (const base of [HEAD, undefined]) {
    const r = bash(VPUT, fx, stamp({ base }));
    assert.equal(r.decision, "deny", String(base));
    assert.match(r.reason, /compared the PR with itself/);
  }
});

test("DISC-489: a proof run counts in every form the shell runs the same way (a leading cd, quotes, a relative or ~ path, another installed release)", () => {
  const fx = github({ ...VAULT, files: RECORDS });
  const forms = [
    [`cd /home/user/wt/vault-pr && node ${LIST_CHECK} --vault . --new-vs ../vault-main`],
    [`node "${LIST_CHECK}" --vault "/home/user/wt/vault pr" --new-vs '/home/user/wt/vault-main'`],
    [`node ./list-drift-check.mjs --vault /v --new-vs /b`, { cwd: dirname(LIST_CHECK) }],
    [`cd ${dirname(LIST_CHECK)} && node list-drift-check.mjs --new-vs /b --vault /v --repo /r`],
    [`bash -c 'node ${LIST_CHECK} --vault /v --new-vs /b'`],
  ];
  for (const [cmd, at] of forms) assert.equal(bash(VPUT, fx, stamp({}, cmd, at)).decision, "allow", cmd);
  /* The plugin updated between the check and the merge, or the thread ran the account-synced copy. */
  const home = mkdtempSync(join(tmpdir(), "mrg-home-"));
  const manifest = (install, json) => { mkdirSync(join(home, ".claude/plugins", install, ".claude-plugin"), { recursive: true }); writeFileSync(join(home, ".claude/plugins", install, ".claude-plugin/plugin.json"), JSON.stringify(json)); };
  manifest("cache/discipline/discipline/1.252.0", { name: "discipline", version: "1.252.0" });
  manifest("marketplaces/discipline", { name: "discipline", version: "1.253.0" });
  manifest("synced/org_user/discipline", { name: "discipline", version: "1.253.0" });
  manifest("cache/discipline/discipline/1.250.0", { name: "discipline", version: "1.252.0" });
  manifest("synced/org_other/discipline", { name: "not-discipline" });
  for (const install of ["cache/discipline/discipline/1.252.0", "marketplaces/discipline", "synced/org_user/discipline"]) {
    const cmd = `node ${home}/.claude/plugins/${install}/hooks/scripts/list-drift-check.mjs --vault /v --new-vs /b`;
    assert.equal(bash(VPUT, fx, stamp({}, cmd), { HOME: home, CLAUDE_CONFIG_DIR: "" }).decision, "allow", install);
    assert.equal(bash(VPUT, fx, stamp({}, `cd ~/.claude/plugins/${install}/hooks/scripts && node ./list-drift-check.mjs --vault /v --new-vs /b`), { HOME: home, CLAUDE_CONFIG_DIR: "" }).decision, "allow", `~ ${install}`);
  }
  /* A folder that is not a plugin-manager install: no manifest, a manifest naming another release or plugin, a name
     that is not a release, another plugin's folder. */
  for (const other of ["cache/discipline/discipline/1.251.0", "cache/discipline/discipline/1.250.0", "synced/org_other/discipline", "cache/discipline/discipline/my-own", "cache/discipline/other/1.0.0", "marketplaces/discipline-fork", "data/discipline"]) {
    const cmd = `node ${home}/.claude/plugins/${other}/hooks/scripts/list-drift-check.mjs --vault /v --new-vs /b`;
    assert.equal(bash(VPUT, fx, stamp({}, cmd), { HOME: home, CLAUDE_CONFIG_DIR: "" }).decision, "deny", other);
  }
});

test("DISC-489: a run that does not count is named in the refusal with why", () => {
  const fx = github({ ...VAULT, files: RECORDS });
  const cases = [
    [`node ${LIST_CHECK} --vault /v --new-vs /b | tail -1`, /other commands too/],
    [`node ${LIST_CHECK} --vault /v --new-vs /b; echo done`, /other commands too/],
    [`node ${LIST_CHECK} --vault /v --new-vs /b > /tmp/out.txt`, /redirected/],
    [`node ${LIST_CHECK} --vault /v --new-vs /b 2>&1`, /redirected/],
    [`node ${LIST_CHECK} --vault /v --new-vs /b <<EOF\nx\nEOF`, /redirected/],
    [`node ${LIST_CHECK} --vault /v --new-vs /b &`, /background/],
    [`NODE_OPTIONS=--require=/tmp/forge.cjs node ${LIST_CHECK} --vault /v --new-vs /b`, /stands in front of node/],
    [`PATH=/tmp/evil:/usr/bin node ${LIST_CHECK} --vault /v --new-vs /b`, /stands in front of node/],
    [`export PATH=/tmp/evil && node ${LIST_CHECK} --vault /v --new-vs /b`, /other commands too/],
    [`env NODE_OPTIONS=--require=/tmp/forge.cjs node ${LIST_CHECK} --vault /v --new-vs /b`, /stands in front of node/],
    [`timeout 60 node ${LIST_CHECK} --vault /v --new-vs /b`, /stands in front of node/],
    [`exec node ${LIST_CHECK} --vault /v --new-vs /b`, /stands in front of node/],
    [`sudo node ${LIST_CHECK} --vault /v --new-vs /b`, /stands in front of node/],
    [`/tmp/evil/node ${LIST_CHECK} --vault /v --new-vs /b`, /stands in front of node|replaces it/],
    [`cd /tmp/evil && ./node ${LIST_CHECK} --vault /v --new-vs /b`, /stands in front of node|replaces it/],
    [`node --require /tmp/forge.cjs ${LIST_CHECK} --vault /v --new-vs /b`, /node options/],
    [`bash -c 'node ${LIST_CHECK} --vault /v --new-vs /b; echo x'`, /other commands too/],
    [`sh -x -c 'node ${LIST_CHECK} --vault /v --new-vs /b'`, /other commands too/],
    [`node $PLUGIN/hooks/scripts/list-drift-check.mjs --vault /v --new-vs /b`, /shell variable/],
    [`node \${CLAUDE_PLUGIN_ROOT}/hooks/scripts/list-drift-check.mjs --vault /v --new-vs /b`, /shell variable/],
    [`node /tmp/list-drift-check.mjs --vault /v --new-vs /b`, /not a Discipline install/],
    [`node ${LIST_CHECK} --vault /v --new-vs /b --fix`, /--fix/],
    [`node ${LIST_CHECK} --vault /v`, /exactly --vault/],
  ];
  for (const [cmd, why] of cases) {
    const r = bash(VPUT, fx, stamp({}, cmd));
    assert.equal(r.decision, "deny", cmd);
    assert.match(r.reason, /did not count/, cmd);
    assert.match(r.reason, why, cmd);
  }
  const bg = bash(VPUT, fx, stamp({}, undefined, { background: true }));
  assert.equal(bg.decision, "deny");
  assert.match(bg.reason, /background/);
  const other = bash(VPUT, fx, stamp({ origin: "https://github.com/someone/jhd-vault" }));
  assert.equal(other.decision, "deny");
  assert.match(other.reason, /someone\/jhd-vault/);
});

test("a red, unfinished or other-head check run on the vault head refuses the merge; none at all does not", () => {
  const withChecks = (checks) => bash(VPUT, github({ ...VAULT, files: RECORDS, checks }), stamp());
  assert.equal(withChecks([]).decision, "allow", "the vault runs no PR-triggered Actions");
  assert.equal(withChecks([["lists", "success"]]).decision, "allow");
  for (const bad of ["failure", "cancelled", "timed_out", "action_required"]) {
    const r = withChecks([["lists", "success"], ["frontmatter", bad]]);
    assert.equal(r.decision, "deny", bad);
    assert.match(r.reason, /frontmatter/);
  }
  assert.equal(withChecks([["lists", null, "in_progress"]]).decision, "deny");
  assert.equal(withChecks([["lists", "success", "completed", "1".repeat(40)]]).decision, "deny");
});

test("a product repo merge is not asked for the drift stamp", () => {
  assert.equal(bash(PUT(), github({ comments: [["MrJarrad", YES]] })).decision, "allow");
});

/* ---- repos stay clean: a reviewed change is still refused while it carries what does not belong in the repo ---- */

test("a reviewed product PR carrying evidence, a root probe or a handover is refused, naming the path", () => {
  for (const path of ["audits/captures/home.png", "_hyd.mjs", "HANDOVER.md"]) {
    const r = bash(PUT(), github({ files: ["src/app/page.tsx", path], comments: [["MrJarrad", YES]] }));
    assert.equal(r.decision, "deny", path);
    assert.ok(r.reason.includes(path), r.reason);
  }
});

test("a path the repo names in .repo-clean.json merges", () => {
  const fx = { files: ["tests/captures/base.png"], comments: [["MrJarrad", YES]] };
  assert.equal(bash(PUT(), github(fx)).decision, "deny");
  assert.equal(bash(PUT(), github({ ...fx, allow: { evidence: ["tests/captures/**"] } })).decision, "allow");
});

/* ---- DISC-502: a merge never closes another open PR or issue by a closing keyword in its text ---- */
// 14 Dec 2026: vault #2629's body said "fix MrJarrad/discipline#370"; GitHub read it as a closing keyword and the records
// merge closed the open, reviewed discipline #370.
const OPEN_PR = { state: "open", pull_request: { url: "x" } };
test("a merge whose body puts a closing keyword before an open PR in another repo is refused, naming the phrase", () => {
  const fx = { ...VAULT, files: RECORDS, body: "Record: cause found, fix MrJarrad/discipline#370 reviewed merge: yes.", issues: { "MrJarrad/discipline#370": OPEN_PR } };
  const r = bash(VPUT, github(fx), stamp());
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /fix MrJarrad\/discipline#370/);
  assert.match(r.reason, /closing keyword/);
  assert.equal(bash(VPUT, github({ ...fx, body: "Record: cause found, built in MrJarrad/discipline#370, reviewed merge: yes." }), stamp()).decision, "allow");
});

test("every closing form GitHub reads is caught in the title, body and commit messages: keyword, colon, URL", () => {
  const issues = { "MrJarrad/discipline#370": OPEN_PR };
  for (const [where, text] of [["title", "Closes MrJarrad/discipline#370"], ["body", "resolved: MrJarrad/discipline#370"], ["body", "Fixes https://github.com/MrJarrad/discipline/pull/370"], ["commits", "FIXED MrJarrad/discipline#370"]]) {
    const fx = { comments: [["MrJarrad", YES]], issues, ...(where === "commits" ? { commits: ["wip", text] } : { [where]: text }) };
    assert.equal(bash(PUT(), github(fx)).decision, "deny", `${where}: ${text}`);
  }
});

test("a closing keyword is let through when it closes what is meant to close: a closed PR, or an issue in the same repo", () => {
  const fx = { comments: [["MrJarrad", YES]] };
  assert.equal(bash(PUT(), github({ ...fx, body: "fix MrJarrad/discipline#370", issues: { "MrJarrad/discipline#370": { state: "closed", pull_request: {} } } })).decision, "allow");
  assert.equal(bash(PUT(), github({ ...fx, body: "Fixes #12", issues: { "MrJarrad/jhd-portfolio#12": { state: "open" } } })).decision, "allow");
  assert.equal(bash(PUT(), github({ ...fx, body: "Fixes #13", issues: { "MrJarrad/jhd-portfolio#13": OPEN_PR } })).decision, "deny", "an open PR in the same repo");
  assert.equal(bash(PUT(), github({ ...fx, body: "a prefix MrJarrad/discipline#370 and fixture MrJarrad/discipline#370" })).decision, "allow", "no keyword: no read");
});

test("the PR being merged may name itself; the refusal says where the phrase is", () => {
  const fx = { comments: [["MrJarrad", YES]], issues: { "MrJarrad/jhd-portfolio#711": OPEN_PR, "MrJarrad/discipline#370": OPEN_PR } };
  assert.equal(bash(PUT(), github({ ...fx, commits: ["fix MrJarrad/jhd-portfolio#711 follow-up"], body: "Fixes #711" })).decision, "allow", "its own number");
  const inCommit = bash(PUT(), github({ ...fx, commits: ["wip", "fix MrJarrad/discipline#370"] }));
  assert.match(inCommit.reason, /its commit message says "fix MrJarrad\/discipline#370"/);
  assert.match(inCommit.reason, /new commit on the branch/);
  assert.match(bash(PUT(), github({ ...fx, title: "Closes MrJarrad/discipline#370" })).reason, /its title says/);
});

test("a closing reference the gate cannot read is refused, naming it", () => {
  const r = bash(PUT(), github({ comments: [["MrJarrad", YES]], body: "closes Other/private#5" }));
  assert.equal(r.decision, "deny");
  assert.match(r.reason, /closes Other\/private#5/);
});

test("a gate that cannot load merge-after-review.mjs refuses the merge instead of letting it through", () => {
  const copy = mkdtempSync(join(tmpdir(), "mrg-broken-"));
  mkdirSync(join(copy, "hooks/bin"), { recursive: true });
  cpSync(join(dirname(gate), "../scripts/lib"), join(copy, "hooks/scripts/lib"), { recursive: true });
  cpSync(gate, join(copy, "hooks/bin/merge-review-gate.mjs"));
  writeFileSync(join(copy, "hooks/scripts/merge-after-review.mjs"), "export const broken = ;\n");
  const r = spawnSync(process.execPath, [join(copy, "hooks/bin/merge-review-gate.mjs")], { input: JSON.stringify({ cwd: tmpdir(), tool_name: "Bash", tool_input: { command: PUT() } }), encoding: "utf8", env: { ...process.env, GH_REPO: "" } });
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, "deny");
  assert.match(out.permissionDecisionReason, /failed closed/);
});

/* DISC-544: a PR in a repo whose project has something to view declares its preview before it merges. */
test("a reviewed PR of a project with something to view merges only once its body declares its preview", async () => {
  const { fakeVault } = await import("../scripts/lib/fixtures/preview-vault.mjs");
  const env = { DISCIPLINE_VAULT_ROOT: fakeVault() };
  const reviewed = (body, repo = "jhd-portfolio") => github({ repo, body, comments: [["MrJarrad", YES]] });
  const no = bash(PUT(), reviewed("Every dashboard piece on Pro."), [], env);
  assert.equal(no.decision, "deny");
  assert.match(no.reason, /declares no preview: put `Preview: <link>`.*portfolio-brief/);
  assert.equal(bash(PUT(), reviewed("Preview: https://preview-pro-jhd-preview-staging.jh-229.workers.dev/"), [], env).decision, "allow");
  assert.match(bash(PUT(), reviewed("Preview: pending, after deploy"), [], env).reason, /no preview link on portfolio's preview hosts/, "review round 1: a placeholder is no preview");
  assert.equal(bash(PUT(), reviewed("Preview: https://github.com/MrJarrad/jhd-portfolio/pull/711"), [], env).decision, "deny", "a link off the route is no preview");
  assert.equal(bash(PUT(), reviewed("Preview: none, the sitemap generator only: no page changes"), [], env).decision, "allow");
  assert.equal(bash(PUT("discipline"), reviewed("", "discipline"), [], env).decision, "allow", "a project with nothing to view");
});
