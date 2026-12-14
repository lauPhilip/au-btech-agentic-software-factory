// Unit tests for the lead chat's first screen: the starter tasks are short and plain. A new file because test/wizard.test.ts and test/ui.test.ts are at the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { STARTERS } from "../wizard/ui/welcome.ts";

test("starter tasks are short, plain and different", () => {
  assert.equal(new Set(STARTERS).size, STARTERS.length);
  assert.ok(STARTERS.every((t) => t.split(" ").length <= 10));
});
