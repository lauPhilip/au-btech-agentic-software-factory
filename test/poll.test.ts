// Unit tests for the issue poller (wizard/server/poll.ts) with a fake gh: the first look only notes the time, later looks return issues
// changed since, an unchanged list (304) costs nothing and returns nothing, pull requests are left out, a full page reads the next one,
// the ETag is sent back, and a failed call is an error. A new file because no existing test covers polling.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IssuePoller, splitResponse } from "../wizard/server/poll.ts";

const raw = (number: number, updated: string, extra: Record<string, unknown> = {}) => ({
  number, title: `Issue ${number}`, body: null, user: { login: "mia" }, author_association: "COLLABORATOR",
  labels: [{ name: "bug" }], created_at: updated, updated_at: updated, ...extra,
});
const ok = (list: unknown[], etag = 'W/"a"') => `HTTP/1.1 200 OK\r\nETag: ${etag}\r\nX-Other: 1\r\n\r\n${JSON.stringify(list)}`;
const file = () => {
  const dir = join(mkdtempSync(join(tmpdir(), "poll-")), ".factory/wizard");
  mkdirSync(dir, { recursive: true });
  return join(dir, "triggers.json");
};

function fake(answers: (string | Error)[]) {
  const calls: string[][] = [];
  const gh = async (args: string[]) => {
    calls.push(args);
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next ?? ok([]);
  };
  return { gh, calls };
}

test("splitResponse reads the status, the ETag and the body", () => {
  assert.deepEqual(splitResponse(ok([1], 'W/"x"')), { status: 200, etag: 'W/"x"', body: "[1]" });
  assert.deepEqual(splitResponse("HTTP/2.0 304 Not Modified\n\n"), { status: 304, body: "" });
});

test("the first look only notes the time, so old issues never flood in", async () => {
  const f = file();
  const { gh, calls } = fake([]);
  const poller = new IssuePoller(gh, f, () => new Date("2030-01-01T10:00:00Z"));
  assert.deepEqual(await poller.look(), []);
  assert.equal(calls.length, 0);
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), { updated: "2030-01-01T10:00:00.000Z" });
});

test("later looks return issues changed since, without pull requests, and keep the ETag", async () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ updated: "2030-01-01T10:00:00Z", etag: 'W/"old"' }));
  const { gh, calls } = fake([ok([raw(3, "2030-01-01T10:05:00Z"), raw(2, "2030-01-01T10:01:00Z", { pull_request: {} }), raw(1, "2030-01-01T09:00:00Z")], 'W/"new"')]);
  const issues = await new IssuePoller(gh, f).look();
  assert.deepEqual(issues, [{ number: 3, title: "Issue 3", body: "", author: "mia", association: "COLLABORATOR", labels: ["bug"], created: "2030-01-01T10:05:00Z", updated: "2030-01-01T10:05:00Z" }]);
  assert.deepEqual(calls[0].slice(-2), ["-H", 'If-None-Match: W/"old"']);
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), { etag: 'W/"new"', updated: "2030-01-01T10:05:00Z" });
});

test("an unchanged list returns nothing, whether gh answers 304 or fails with it", async () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ updated: "2030-01-01T10:00:00Z", etag: 'W/"a"' }));
  const { gh } = fake(["HTTP/1.1 304 Not Modified\r\n\r\n", new Error("gh: HTTP 304")]);
  const poller = new IssuePoller(gh, f);
  assert.deepEqual(await poller.look(), []);
  assert.deepEqual(await poller.look(), []);
  assert.equal(poller.seen().etag, 'W/"a"');
});

test("a full page of changes reads the next page, up to three", async () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ updated: "2030-01-01T00:00:00Z" }));
  const page = (from: number) => Array.from({ length: 30 }, (_, i) => raw(from - i, "2030-01-02T00:00:00Z"));
  const { gh, calls } = fake([ok(page(100)), ok(page(70)), ok([raw(40, "2030-01-02T00:00:00Z")])]);
  assert.equal((await new IssuePoller(gh, f).look()).length, 61);
  assert.deepEqual(calls.map((c) => /&page=(\d)/.exec(c[2])?.[1]), ["1", "2", "3"]);
});

test("any other answer is an error and keeps the last look", async () => {
  const f = file();
  writeFileSync(f, JSON.stringify({ updated: "2030-01-01T00:00:00Z" }));
  const { gh } = fake(["HTTP/1.1 500 Oops\r\n\r\n", new Error("gh: not logged in")]);
  const poller = new IssuePoller(gh, f);
  await assert.rejects(poller.look(), /answered 500/);
  await assert.rejects(poller.look(), /not logged in/);
  assert.deepEqual(poller.seen(), { updated: "2030-01-01T00:00:00Z" });
});
