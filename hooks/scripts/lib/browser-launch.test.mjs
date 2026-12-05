import { test } from "node:test";
import assert from "node:assert/strict";
import { inContainer, chromiumLaunchOptions } from "./browser-launch.mjs";

const none = { exists: () => false, readText: () => null };

test("a Mac keeps the sandbox, even as root", () => {
  assert.equal(inContainer({ platform: "darwin", uid: 0, ...none }), false);
  assert.equal(chromiumLaunchOptions({}, { platform: "darwin", uid: 501, ...none }).chromiumSandbox, true);
});
test("a Linux container drops it: root, a container marker, or blocked user namespaces", () => {
  assert.equal(inContainer({ platform: "linux", uid: 0, ...none }), true);
  assert.equal(inContainer({ platform: "linux", uid: 1000, exists: (p) => p === "/.dockerenv", readText: () => null }), true);
  assert.equal(inContainer({ platform: "linux", uid: 1000, exists: () => false, readText: (p) => (p.endsWith("max_user_namespaces") ? "0" : null) }), true);
  assert.equal(inContainer({ platform: "linux", uid: 1000, exists: () => false, readText: (p) => (p.endsWith("apparmor_restrict_unprivileged_userns") ? "1" : null) }), true);
});
test("an ordinary Linux desktop keeps the sandbox, and the caller's options win", () => {
  assert.equal(inContainer({ platform: "linux", uid: 1000, ...none }), false);
  assert.deepEqual(chromiumLaunchOptions({ headless: false, chromiumSandbox: false }, { platform: "linux", uid: 1000, ...none }), { chromiumSandbox: false, headless: false });
});
