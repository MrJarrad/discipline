// DISC-347: a brief that has a doer write Figma variables says so on one fixed line, `Figma variables: write`,
// and then carries `## Resolve result`. The gate reads that line by name; it never reads the brief's verbs.
// Run: node --test hooks/bin/agent-dispatch-gate-resolve.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { checkAgentDispatch, checkResolveResult } from "./agent-dispatch-gate.mjs";

const DECLARED = "Figma variables: write";
const RESULT = "## Resolve result\n/v/evidence/resolve-report.json\nopen: 0\n";

test("a brief declaring the write with no resolve result is refused, whatever verbs it uses", () => {
  for (const body of [
    "Add Figma variables for spacing.",
    "Introduce a new Figma variable color/accent/hot.", // slipped the verb list (findings D-07)
    "Make the Figma variable spacing/9 and bind it.", // slipped the verb list
    "Bind the hero.",
  ]) assert.equal(checkResolveResult(`Goal\n${body}\n${DECLARED}\n`)?.item, "resolve-result", body);
});

test("a brief declaring the write is passed once ## Resolve result names the report and open: 0", () => {
  assert.equal(checkResolveResult(`${DECLARED}\n\n${RESULT}`), null);
  assert.equal(checkResolveResult(`${DECLARED}\n\n## Resolve result\nreport.json open: 0\n`), null);
  assert.equal(checkResolveResult(`${DECLARED}\n\n## Resolve result\n/v/resolve-report.json\nopen: 3\n`)?.item, "resolve-result");
  assert.equal(checkResolveResult(`${DECLARED}\n\n## Resolve result\nopen: 0\n`)?.item, "resolve-result");
  assert.equal(checkResolveResult(`${DECLARED}\n\n## Other\n/v/resolve-report.json open: 0\n`)?.item, "resolve-result");
});

test("a brief that does not declare the write is never refused for its wording", () => {
  for (const body of [
    "Write up which Figma variables the hero uses.", // tripped the verb list (findings D-07)
    "Add a section to the page on how Figma variables are named.", // tripped the verb list
    "Add a Figma variable color/x.",
    "Rename the Figma variables via use_figma.",
    "Create the Figma variables export script.",
    "Do not add Figma variables.",
  ]) assert.equal(checkResolveResult(body), null, body);
});

test("only the exact line at line start declares the write", () => {
  for (const near of [
    "This brief is not a Figma variables: write job.", // mid-sentence
    "  Figma variables: write", // indented, as a quoted example would be
    "`Figma variables: write`",
    "Figma variables: read",
    "Figma variables: write up the names",
    "figma variables: write",
    "Figma variables:write",
  ]) assert.equal(checkResolveResult(`Goal\n${near}\n`), null, near);
  assert.equal(checkResolveResult(`Goal\n${DECLARED}  \nmore`)?.item, "resolve-result", "trailing spaces");
  assert.equal(checkResolveResult(DECLARED)?.item, "resolve-result", "the only line");
});

test("the dispatch itself is refused on the declared line and runs once the result is there", () => {
  const call = (prompt) => checkAgentDispatch({ description: "cloud — engineer (sonnet): add the ramp", model: "sonnet", subagent_type: "engineer", prompt: `Skills: none\nJob: build\n${prompt}` });
  const refused = call(`${DECLARED}\n`);
  assert.equal(refused.ok, false);
  assert.equal(refused.item, "resolve-result");
  assert.match(refused.reason, /Figma variables: write/);
  assert.equal(call(`${DECLARED}\n\n${RESULT}`).ok, true);
  assert.equal(call("Write up which Figma variables the hero uses.\n").ok, true);
});
