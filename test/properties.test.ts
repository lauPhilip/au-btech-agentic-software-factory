// Property-based tests (fast-check) for the rule checks in src/checks/, the pseudonymised event export and the Wizard's folded steps; kept apart from checks.test.ts to stay under the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { checkCommit, MAX_FILES, MIN_FILES, TAGS } from "../src/checks/commits.ts";
import { checkPrSize, MAX_PR_FILES } from "../src/checks/pr-size.ts";
import { pseudonymise } from "../src/events/export.ts";
import { fold, summary } from "../wizard/ui/steps.ts";

const trailer = "\n\nCo-authored-by: Lau <92298088+lauPhilip@users.noreply.github.com>";
const sha = "a".repeat(40);
const files = (min: number, max: number) => fc.array(fc.string({ minLength: 1 }), { minLength: min, maxLength: max });
const rules = (message: string, names: string[]) => checkCommit({ sha, message, files: names }).map((v) => v.rule);

test("any tagged, co-authored commit with 2 to 3 files passes", () => {
  fc.assert(
    fc.property(fc.constantFrom(...TAGS), fc.string({ minLength: 1 }).filter((s) => /^\S/.test(s) && !s.includes("\n")), files(MIN_FILES, MAX_FILES), (tag, subject, names) => {
      assert.deepEqual(rules(`(${tag}): ${subject}${trailer}`, names), []);
    }),
  );
});

test("any file count outside 2 to 3 is flagged", () => {
  const outside = fc.oneof(files(0, MIN_FILES - 1), files(MAX_FILES + 1, 40));
  fc.assert(
    fc.property(outside, (names) => {
      assert.ok(rules(`(add): change${trailer}`, names).includes("files-per-commit"));
    }),
  );
});

test("any subject without a known tag is flagged", () => {
  const untagged = fc.string().filter((s) => !TAGS.some((t) => s.startsWith(`(${t}): `)));
  fc.assert(
    fc.property(untagged, (subject) => {
      assert.ok(rules(`${subject}${trailer}`, ["a", "b"]).includes("tag-prefix"));
    }),
  );
});

test("any message without a Co-authored-by trailer is flagged", () => {
  const body = fc.string().filter((s) => !/co-authored-by:/i.test(s));
  fc.assert(
    fc.property(body, (text) => {
      assert.ok(rules(`(fix): change\n\n${text}`, ["a", "b"]).includes("co-author"));
    }),
  );
});

test("pull request size is flagged exactly above the limit", () => {
  fc.assert(
    fc.property(files(0, 30), (names) => {
      assert.equal(checkPrSize(names, "main..HEAD").length > 0, names.length > MAX_PR_FILES);
    }),
  );
});

test("the event export never keeps a person's name or the event content", () => {
  fc.assert(
    fc.property(fc.array(fc.string({ minLength: 3 }).filter((n) => !/^p-\d+$/.test(n)), { minLength: 1, maxLength: 5 }), (names) => {
      const events = names.map((name) => ({ schema: 1 as const, at: "2026-12-10T10:00:00Z", session: "s", type: "lead.prompt", actor: "human" as const, on_behalf_of: name, data: { text: name } }));
      const out = pseudonymise(events);
      assert.ok(out.every((e) => /^person-\d+$/.test(e.on_behalf_of ?? "") && e.data === undefined));
      assert.equal(new Set(out.map((e) => e.on_behalf_of)).size, new Set(names).size);
    }),
  );
});

test("folding a transcript keeps every item in order and never puts two step groups side by side", () => {
  const tool = (n: number, status: string) => ({ kind: "tool" as const, id: `t${n}`, title: `Read file ${n}`, status, output: "", paths: [] });
  const entry = fc.oneof(
    fc.nat(9).map((n) => tool(n, "completed")),
    fc.string().map((text) => ({ kind: "message" as const, role: "thought" as const, text })),
    fc.string().map((text) => ({ kind: "message" as const, role: "agent" as const, text })),
    fc.string().map((text) => ({ kind: "report" as const, text })),
  );
  fc.assert(
    fc.property(fc.array(entry), (items) => {
      const rows = fold(items);
      assert.deepEqual(rows.flatMap((r) => (r.kind === "steps" ? r.steps : [r])), items);
      rows.forEach((r, n) => assert.ok(!(r.kind === "steps" && rows[n + 1]?.kind === "steps")));
    }),
  );
  assert.equal(summary([tool(1, "completed"), tool(2, "in_progress")]), "▶ Read file 2");
  assert.equal(summary([tool(1, "completed"), tool(2, "completed")]), "✓ 2 steps · last: Read file 2");
  assert.equal(summary([tool(1, "failed")]), "✗ 1 step, 1 failed · last: Read file 1");
  assert.equal(summary([{ kind: "message", role: "thought", text: "hm" }]), "✓ Thought it through");
});
