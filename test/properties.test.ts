// Property-based tests (fast-check) for the rule checks in src/checks/ (including the comment styles per language), the pseudonymised event export, `factory init`, and the Wizard's folded steps and Markdown reader; kept apart from checks.test.ts to stay under the 300-line limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { checkCommit, MAX_FILES, MIN_FILES, TAGS } from "../src/checks/commits.ts";
import { checkPrSize, MAX_PR_FILES } from "../src/checks/pr-size.ts";
import { checkFile, isCodeFile, readLanguages } from "../src/checks/files.ts";
import { pseudonymise } from "../src/events/export.ts";
import { setAutonomy, setCodeowners } from "../src/init.ts";
import { readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import { fold, summary } from "../wizard/ui/steps.ts";
import { inline, parse } from "../wizard/ui/markdown.ts";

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

test("folding a transcript keeps every item in order, never puts two step groups side by side, and says commands in plain words", () => {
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
  const run = (title: string) => summary([{ ...tool(1, "completed"), tool: "execute", title }]).split("last: ")[1];
  assert.deepEqual(
    [
      'grep -n "detach" wizard/server/verify.ts | head -3; grep -n "Run checks" wizard/ui/review.ts | head',
      "sed -n 75,95p docs/wizard/threads.md", "git push -u origin HEAD 2>&1 | tail -3", "cd wizard && npm test", "gh pr create --draft",
      "npm run factory -- check all main..HEAD", "rg verify", "ls wizard/server", "make-coffee --now",
    ].map(run),
    ["Searching verify.ts", "Reading threads.md", "Pushing the branch", "Running tests", "Opening the pull request", "Running the factory checks",
      "Searching the code", "Looking through server", "Running a command"],
  );
  fc.assert(fc.property(fc.string(), (title) => assert.match(run(title), /^(Reading|Searching|Looking|Changing|Running|Pushing|Committing|Getting|Switching|Combining|Using|Opening|Checking|Asking|Building|Installing)\b[^|;]*$/)));
});

test("Markdown: any text inside a fence stays one code block, a longer outer fence keeps inner fences, and inline marks split cleanly", () => {
  fc.assert(
    fc.property(fc.array(fc.string().filter((s) => !s.includes("`") && !s.includes("~"))), (lines) => {
      const body = lines.join("\n").replace(/\r/g, "");
      assert.deepEqual(parse("```ts\n" + body + "\n```"), [{ kind: "code", lang: "ts", text: body }]);
    }),
  );
  const pr = "Body:\n\n````markdown\nCloses #1\n\n```bash\nnpm test\n```\n````\n\n- one\n- **two**";
  assert.deepEqual(parse(pr).map((b) => b.kind), ["para", "code", "list"]);
  assert.equal((parse(pr)[1] as { text: string }).text, "Closes #1\n\n```bash\nnpm test\n```");
  assert.deepEqual(inline("run `npm test` in **repo** [PR](https://x/1)").map((s) => s.kind), ["text", "code", "text", "strong", "text", "link"]);
  assert.deepEqual(parse("| A | B |\n|---|---|\n| 1 | 2 |"), [{ kind: "table", rows: [["A", "B"], ["1", "2"]] }]);
});

const owner = fc.stringMatching(/^@[a-z0-9-]+(\/[a-z0-9-]+)?$/);
const autonomy = readFileSync(new URL("../factory/autonomy.yaml", import.meta.url), "utf8");
const codeowners = readFileSync(new URL("../.github/CODEOWNERS", import.meta.url), "utf8");

test("factory init gives every CODEOWNERS rule and every zone the new owner, drops our own zones, and keeps comments and paths", () => {
  fc.assert(
    fc.property(owner, fc.constantFrom("manual" as const, "auto" as const), (who, mode) => {
      const map = parseYaml(setAutonomy(autonomy, { owner: who, mode }));
      assert.equal(map.default_mode, mode);
      assert.equal(map.default_level, undefined);
      assert.deepEqual(map.zones.map((z: { owner: string }) => z.owner), map.zones.map(() => who));
      const kept = parseYaml(autonomy).zones.filter((z: { name: string }) => !["tooling", "wizard"].includes(z.name));
      assert.deepEqual(map.zones.map((z: { paths: string[] }) => z.paths), kept.map((z: { paths: string[] }) => z.paths));
      const rules = setCodeowners(codeowners, who).split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
      assert.ok(rules.length > 0 && rules.every((l) => l.endsWith(` ${who}`)));
    }),
  );
  const once = setAutonomy(autonomy, { owner: "@lauPhilip", mode: "manual" });
  assert.equal(setAutonomy(once, { owner: "@lauPhilip", mode: "manual" }), once);
  assert.equal(setCodeowners(codeowners, "@lauPhilip"), codeowners);
  const crlf = (text: string) => text.replace(/\r?\n/g, "\r\n");
  assert.equal(setAutonomy(crlf(autonomy), { owner: "@lauPhilip", mode: "manual" }), crlf(once));
  assert.equal(setCodeowners(crlf(codeowners), "@lauPhilip"), crlf(codeowners));
});

const styles = {
  "a.cs": { header: "/// <summary>Shop orders.</summary>", later: "// later" },
  "A.java": { header: "/*\n * Orders.\n */", later: "/* later */" },
  "a.py": { header: '"""Orders.\n\nMore."""\n# header', later: '    """Docstring on a function."""' },
  "a.sh": { header: "#!/bin/sh\n# Build.", later: "# later" },
};

test("each language's header comment passes and a later comment is flagged", () => {
  const languages = { c: [".cs", ".java"], python: [".py"], hash: [".sh"] };
  fc.assert(
    fc.property(fc.constantFrom(...Object.keys(styles)), fc.integer({ min: 1, max: 20 }), (file, n) => {
      const { header, later } = styles[file as keyof typeof styles];
      const style = file.endsWith(".py") ? "python" : file.endsWith(".sh") ? "hash" : "c";
      const code = "x = 1\n".repeat(n);
      assert.ok(isCodeFile(file, languages));
      assert.deepEqual(checkFile(file, `${header}\n\n${code}`, style), []);
      assert.deepEqual(checkFile(file, `${header}\n${code}${later}\n${code}`, style).map((v) => v.rule), ["comment-placement"]);
    }),
  );
  assert.deepEqual(readLanguages("factory/files.yaml"), { c: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".scss", ".css", ".cs", ".java", ".kt", ".go"], python: [".py"] });
});
