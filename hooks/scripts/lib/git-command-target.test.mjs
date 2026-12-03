// The one shell-command walker: which PR merges a Bash command would run, in every form a thread can write one.
// Run: node --test hooks/scripts/lib/git-command-target.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitTarget, mergeTargets } from "./git-command-target.mjs";
import { mergeForms, NOT_MERGES, UNREADABLE_MERGES } from "./fixtures/merge-command-forms.mjs";

const SHA = "a".repeat(40);
const PR = { owner: "MrJarrad", repo: "jhd-portfolio", n: 711, sha: SHA };
const at = (command, cwd = tmpdir(), env = {}) => mergeTargets(command, cwd, env);

for (const form of mergeForms(PR)) {
  test(`merge read through: ${form.name}`, () => {
    const found = at(form.command);
    assert.equal(found.length, 1, JSON.stringify(found));
    const { owner, repo, pullNumber, expectedHeadSha } = found[0];
    assert.deepEqual({ owner, repo, pullNumber }, { owner: "MrJarrad", repo: "jhd-portfolio", pullNumber: 711 });
    assert.equal(expectedHeadSha, form.pinned ? SHA : undefined);
  });
}

for (const [name, command, reason] of UNREADABLE_MERGES) {
  test(`refused, naming the form to use: ${name}`, () => {
    const found = at(command);
    assert.equal(found.length, 1, JSON.stringify(found));
    assert.match(found[0].refuse, reason);
    assert.match(found[0].refuse, /gh api -X PUT repos\/<owner>\/<repo>\/pulls\/<number>\/merge/);
  });
}

test("a command that only mentions a merge runs none", () => {
  for (const command of NOT_MERGES) assert.deepEqual(at(command), [], command);
});

test("every merge in a command line is reported, not only the first", () => {
  const found = at(`gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge -f sha=${SHA} && gh api -X PUT repos/MrJarrad/handoff-css/pulls/6/merge -f sha=${SHA}`);
  assert.deepEqual(found.map((t) => `${t.repo}#${t.pullNumber}`), ["jhd-portfolio#5", "handoff-css#6"]);
});

test("the repo gh would use fills {owner}/{repo} and a bare gh pr merge: cd, GH_REPO, then the working directory's origin", () => {
  const clone = mkdtempSync(join(tmpdir(), "pf-"));
  execFileSync("git", ["init", "-q", clone]);
  execFileSync("git", ["-C", clone, "remote", "add", "origin", "https://github.com/MrJarrad/jhd-portfolio.git"]);
  const slug = (t) => `${t.owner}/${t.repo}#${t.pullNumber}`;
  assert.equal(slug(at("gh api -X PUT repos/{owner}/{repo}/pulls/8/merge", clone)[0]), "MrJarrad/jhd-portfolio#8");
  assert.equal(slug(at(`cd ${clone} && gh pr merge 12 --squash`)[0]), "MrJarrad/jhd-portfolio#12");
  assert.equal(slug(at("GH_REPO=MrJarrad/handoff-css gh pr merge 13", clone)[0]), "MrJarrad/handoff-css#13");
  assert.equal(slug(at("export GH_REPO=MrJarrad/handoff-css; gh pr merge 14", clone)[0]), "MrJarrad/handoff-css#14");
  assert.equal(slug(at("gh pr merge 15", clone, { GH_REPO: "MrJarrad/skillz" })[0]), "MrJarrad/skillz#15");
  assert.match(at("gh pr merge 16")[0].refuse, /-R <owner>\/<repo>/, "no repo to be found is refused, never passed");
});

test("a head that is not one literal 40-hex sha is not a pin", () => {
  const put = "gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge";
  assert.equal(at(`${put} -f sha=${SHA.slice(0, 7)}`)[0].expectedHeadSha, undefined);
  assert.equal(at(`${put} -f sha=$SHA`)[0].expectedHeadSha, undefined);
  assert.equal(at(`${put} -f sha=${SHA} -f sha=${"b".repeat(40)}`)[0].expectedHeadSha, undefined, "two heads pin neither");
  assert.equal(at(`${put} -f sha=${SHA} --input body.json`)[0].expectedHeadSha, undefined, "--input replaces the fields gh sends");
});

test("gitTarget still follows cd, -C, wrappers and nested shells to the directory a git subcommand runs in", () => {
  const commit = (w, k) => w[k] === "commit";
  assert.equal(gitTarget("git commit -m x", "/a", commit), "/a");
  assert.equal(gitTarget("cd /b && git commit -m x", "/a", commit), "/b");
  assert.equal(gitTarget("(cd /b && true); git -C sub commit -m x", "/a", commit), "/a/sub");
  assert.equal(gitTarget("bash -c 'cd /c && /usr/bin/git commit -m x'", "/a", commit), "/c");
  assert.equal(gitTarget("echo 'git commit -m x' | sh", "/a", commit), "/a");
  assert.equal(gitTarget("grep 'git commit' notes.md", "/a", commit), null);
  assert.equal(gitTarget("git status", "/a", commit), null);
});

test("a pin a reader could be fooled by is no pin: the last JSON key wins, a body from a file is unseen", () => {
  const curl = "curl -X PUT https://api.github.com/repos/MrJarrad/jhd-portfolio/pulls/5/merge";
  assert.equal(at(`${curl} -d '{"sha":"${SHA}"}'`)[0].expectedHeadSha, SHA);
  assert.equal(at(`${curl} -d '{"sha":"${SHA}","sha":"${"b".repeat(40)}"}'`)[0].expectedHeadSha, "b".repeat(40), "the head GitHub would read");
  assert.equal(at(`${curl} -d '{"sha":"${SHA}"' -d @body.json`)[0].expectedHeadSha, undefined);
  assert.equal(at(`${curl} -d '{"sha":"${SHA}"}' -d @body.json`)[0].expectedHeadSha, undefined);
});

test("a repo named in a form the walker cannot read is refused, never swapped for the working directory's repo", () => {
  const clone = mkdtempSync(join(tmpdir(), "pf-"));
  execFileSync("git", ["init", "-q", clone]);
  execFileSync("git", ["-C", clone, "remote", "add", "origin", "https://github.com/MrJarrad/jhd-portfolio.git"]);
  assert.match(at("gh pr merge 5 -R ghe.example.com/other/repo", clone)[0].refuse, /-R <owner>\/<repo>/);
  assert.match(at('gh pr merge 5 -R "$REPO"', clone)[0].refuse, /-R <owner>\/<repo>/);
  assert.match(at("GH_REPO=$R gh pr merge 5", clone)[0].refuse, /-R <owner>\/<repo>/);
});

test("more merge shapes behind indirection are read or refused, never missed", () => {
  assert.match(at("G=gh; $G pr merge 5 -R MrJarrad/jhd-portfolio")[0].refuse, /written out/);
  assert.equal(at("G=gh; $G api -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge")[0].pullNumber, 5);
  assert.equal(at("http PUT https://api.github.com/repos/MrJarrad/jhd-portfolio/pulls/5/merge")[0].pullNumber, 5);
  assert.equal(at("stdbuf -oL node hooks/scripts/merge-after-review.mjs --pr MrJarrad/jhd-portfolio#5 --repo .")[0].pullNumber, 5);
  assert.equal(at("for n in 5; do gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge; done")[0].pullNumber, 5);
  assert.match(at("for n in 5 6; do gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/$n/merge; done")[0].refuse, /written out/);
  assert.match(at("gh api -X GET -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge")[0].refuse, /written out/);
});

test("a PUT whose path is a variable is refused; a sha in a header pins nothing", () => {
  assert.match(at("URL=repos/o/r/pulls/5/merge; gh api -X PUT $URL -f sha=" + "a".repeat(40))[0].refuse, /write the path out/);
  assert.match(at('curl -X PUT "$MERGE_URL"')[0].refuse, /write the path out/);
  assert.deepEqual(at("gh api -X PUT repos/o/r/contents/README.md -f message=x"), [], "a literal non-merge PUT is no merge");
  const t = at(`gh api -X PUT repos/o/r/pulls/5/merge -H sha=${"a".repeat(40)}`)[0];
  assert.equal(t.expectedHeadSha, undefined);
  assert.equal(at(`gh api -X PUT repos/o/r/pulls/5/merge -f sha=${"a".repeat(40)}`)[0].expectedHeadSha, "a".repeat(40));
});

test("a PUT with a variable anywhere in its endpoint is refused; a variable in a field or body file is not the endpoint", () => {
  for (const cmd of ['gh api -X PUT "repos/o/r/$P"', "gh api -X PUT repos/o/r/pulls/5/$M", 'curl -X PUT "https://api.github.com/$P"', 'curl -X PUT "$U?x=1"', 'curl -X PUT --url "$U"', "curl -T body.json $U"])
    assert.match(at(cmd)[0]?.refuse || "", /write the path out/, cmd);
  for (const cmd of ['gh api -X PUT repos/o/r/contents/README.md --input "$F"', 'gh api -X PUT repos/o/r/contents/README.md -f message="$M" -H "X-Note: $N"', 'curl -X PUT https://example.com/upload -H "Authorization: Bearer $T" -d "$BODY"'])
    assert.deepEqual(at(cmd), [], cmd);
});

test("curl -T is a PUT, glued to its file or not", () => {
  for (const cmd of ["curl -T body.json https://api.github.com/repos/o/r/pulls/5/merge", "curl -Tbody.json https://api.github.com/repos/o/r/pulls/5/merge", "curl --upload-file body.json https://api.github.com/repos/o/r/pulls/5/merge"])
    assert.equal(at(cmd)[0]?.pullNumber, 5, cmd);
});

test("curl short flags sharing one dash are read like the same flags written apart", () => {
  const url = "https://api.github.com/repos/o/r/pulls/5/merge";
  for (const cmd of [`curl -sXPUT ${url}`, `curl -sX PUT ${url}`, `curl -sT b.json ${url}`, `curl -fsSLXPUT ${url}`, `curl -4sXPUT ${url}`]) assert.equal(at(cmd)[0]?.pullNumber, 5, cmd);
  assert.match(at('curl -sXPUT "$U"')[0]?.refuse || "", /write the path out/);
  assert.deepEqual(at(`curl -sXGET ${url}`), [], "a bundled GET at the merge path is a read");
  assert.deepEqual(at('curl -sXPUT https://example.com/x --resolve "$R" -sH "A: $T"'), []);
});
