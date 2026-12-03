// Every shell form a thread can write a PR merge in, shared by the walker's tests and both merge gates' tests.
// `pinned` is true when the form itself names the 40-hex head it merges.
export function mergeForms({ owner, repo, n, sha, script = "/plugin/hooks/scripts/merge-after-review.mjs" }) {
  const path = `repos/${owner}/${repo}/pulls/${n}/merge`;
  const put = `gh api -X PUT ${path} -f merge_method=squash -f sha=${sha}`;
  return [
    { name: "gh api PUT", command: put, pinned: true },
    { name: "gh api --method PUT, flags after the path", command: `gh api ${path} \\\n  --method PUT -f sha=${sha}`, pinned: true },
    { name: "gh api PUT ccr/auto_merge", command: `gh api -X PUT repos/${owner}/${repo}/pulls/${n}/ccr/auto_merge -f sha=${sha}`, pinned: true },
    { name: "bash -c", command: `bash -c '${put}'`, pinned: true },
    { name: "sh -lc after a cd", command: `cd /tmp && sh -lc "${put}"`, pinned: true },
    { name: "command gh", command: `command ${put}`, pinned: true },
    { name: "absolute gh path", command: `/usr/bin/${put}`, pinned: true },
    { name: "env VAR=… gh", command: `env GH_PAGER=cat ${put}`, pinned: true },
    { name: "VAR=… gh", command: `GH_TOKEN=x ${put}`, pinned: true },
    { name: "eval", command: `eval "${put}"`, pinned: true },
    { name: "piped into a shell", command: `echo '${put}' | bash`, pinned: true },
    { name: "heredoc into a shell", command: `bash <<'EOF'\n${put}\nEOF`, pinned: true },
    { name: "command substitution in quotes", command: `echo "merged: $(${put})"`, pinned: true },
    { name: "after another command", command: `gh api ${path}; ${put}`, pinned: true },
    { name: "curl PUT", command: `curl -sS -X PUT -H "Authorization: Bearer $GH_TOKEN" https://api.github.com/${path} -d '{"merge_method":"squash","sha":"${sha}"}'`, pinned: true },
    { name: "curl --request PUT", command: `curl --request PUT https://api.github.com/${path} -d sha=${sha}`, pinned: true },
    { name: "gh pr merge", command: `gh pr merge ${n} --squash -R ${owner}/${repo} --match-head-commit ${sha}`, pinned: true },
    { name: "gh pr merge by URL", command: `gh pr merge https://github.com/${owner}/${repo}/pull/${n} --squash --match-head-commit=${sha}`, pinned: true },
    { name: "node merge-after-review.mjs --pr", command: `node ${script} --pr ${owner}/${repo}#${n} --repo /tmp`, pinned: false },
  ];
}

// Merge-shaped commands whose PR no gate can tell: each is refused, naming the form to use.
export const UNREADABLE_MERGES = [
  ["a graphql merge mutation", `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "PR_x"}) { clientMutationId } }'`, /graphql/],
  ["a graphql auto-merge mutation by curl", `curl -X POST https://api.github.com/graphql -d '{"query":"mutation { enablePullRequestAutoMerge(input: {pullRequestId: \\"PR_x\\"}) { clientMutationId } }"}'`, /graphql/],
  ["a graphql query read from a file", "gh api graphql -F query=@merge.graphql", /inline/],
  ["a PR number held in a variable", 'gh api -X PUT "repos/MrJarrad/jhd-portfolio/pulls/$PR/merge"', /written out/],
  ["a repo held in a variable", "gh api -X PUT repos/$REPO/pulls/5/merge", /written out/],
  ["a method held in a variable", 'gh api -X "$M" repos/MrJarrad/jhd-portfolio/pulls/5/merge', /written out/],
  ["an unnumbered gh pr merge", "gh pr merge --squash -R MrJarrad/jhd-portfolio", /PR number/],
  ["gh pr merge of a branch name", "gh pr merge my-branch --squash -R MrJarrad/jhd-portfolio", /PR number/],
  ["a number fed by xargs", "echo 5 | xargs gh pr merge -R MrJarrad/jhd-portfolio", /PR number/],
  ["merge-after-review with no readable --pr", 'node hooks/scripts/merge-after-review.mjs --pr "$PR" --repo .', /--pr <owner>\/<repo>#<number>/],
];

// Commands that mention a merge without running one: every gate stays silent.
export const NOT_MERGES = [
  'grep -rn "gh pr merge" docs/',
  "grep -rn 'gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge' .",
  "cat > note.md <<'EOF2'\nrun gh pr merge 12 -R MrJarrad/jhd-portfolio\nEOF2\necho done",
  'echo "gh api -X PUT repos/MrJarrad/jhd-portfolio/pulls/5/merge"',
  "git commit -m 'gh pr merge 5 later'",
  "gh api repos/MrJarrad/jhd-portfolio/pulls/711/merge",
  "gh api repos/MrJarrad/jhd-portfolio/pulls/711/files",
  "gh api -X POST repos/MrJarrad/jhd-portfolio/pulls/711/comments -f body='merge: yes'",
  "git merge --no-edit FETCH_HEAD",
  "gh pr view 5 -R MrJarrad/jhd-portfolio",
  "gh api graphql -f query='query { viewer { login } }'",
  "node hooks/scripts/merge-after-review.mjs --pr MrJarrad/jhd-portfolio#5 --repo . --dry-run",
  "node --test hooks/scripts/merge-after-review.test.mjs",
  "cat hooks/scripts/merge-after-review.mjs",
  "ls -la",
];
