// Unit tests for the lead chat's state: thread reports carry their thread, so the chat keeps one line per thread (the latest), while
// other reports pile up as before; and the starter tasks are short and plain. A new file because test/wizard.test.ts and test/ui.test.ts are at the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { initial, reduce } from "../wizard/ui/state.ts";
import { STARTERS } from "../wizard/ui/welcome.ts";
import type { DeskEvent } from "../wizard/server/hub.ts";

test("the lead chat keeps one report line per thread, the latest, and every report with no thread", () => {
  const report = (text: string, thread?: string): DeskEvent => ({ type: "lead.report", session: "lead-1", data: { text, thread } });
  const events: DeskEvent[] = [
    { type: "lead.started", session: "lead-1", data: { project: "p", agent: "claude", local: false } },
    report("Thread \"a\" is now idle.", "t1"),
    report("Thread \"b\" is now idle.", "t2"),
    report("Thread \"a\" is now blocked.", "t1"),
    report("The Wizard restarted."),
    report("The Wizard restarted."),
  ];
  const items = events.reduce(reduce, initial).leads["lead-1"].items;
  assert.deepEqual(items.map((i) => (i.kind === "report" ? i.text : i.kind)), ["Thread \"b\" is now idle.", "Thread \"a\" is now blocked.", "The Wizard restarted.", "The Wizard restarted."]);
});

test("starter tasks are short, plain and different", () => {
  assert.equal(new Set(STARTERS).size, STARTERS.length);
  assert.ok(STARTERS.every((t) => t.split(" ").length <= 10));
});
