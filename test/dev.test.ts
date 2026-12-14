// Tests for the Wizard dev mode (wizard/dev.ts): a UI-only change reloads the window, any other change restarts the app, and the reload
// stamp sits next to the main bundle. A new file because test/wizard.test.ts is at the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { needsRestart } from "../wizard/dev.ts";
import { appPaths } from "../wizard/paths.ts";

test("dev mode reloads the window for UI-only changes and restarts the Wizard for any other change", () => {
  assert.equal(needsRestart(["wizard/ui/app.ts", "wizard/ui/styles/_motion.scss"]), false);
  assert.equal(needsRestart(["wizard/ui/app.ts", "wizard/main.ts"]), true);
  assert.equal(needsRestart(["src/cli.ts"]), true);
  assert.equal(needsRestart(["brand/logo/twin-stacks.svg"]), true);
  assert.equal(appPaths(join("app", "dist", "wizard")).reloadStamp, join("app", "dist", "wizard", "reload.stamp"));
});
