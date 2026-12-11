import { test } from "node:test";
import assert from "node:assert";
import { RETRIES } from "./fetch-feed";
test("retries three times", () => assert.equal(RETRIES, 3));
