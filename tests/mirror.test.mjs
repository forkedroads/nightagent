import test from "node:test";
import assert from "node:assert/strict";

import {
  extractMarkers,
  loadQueue,
  mirrorItem,
  runMirror,
  selectNextItem,
  utcDateKey,
} from "../scripts/mirror_next.mjs";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("mirror queue: valid curated mix and end date", () => {
  const queue = loadQueue("mirror-queue.json");
  assert.equal(queue.endDate, "2026-12-28");
  const ids = queue.items.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  const prs = queue.items.filter((item) => item.kind === "pr");
  const issues = queue.items.filter((item) => item.kind === "issue");
  assert.ok(prs.length >= 8);
  assert.ok(issues.length >= 16);
  for (const pr of prs) assert.ok(Number.isInteger(pr.upstream));
  for (const issue of issues) {
    assert.ok(issue.title && issue.body);
    assert.ok(Array.isArray(issue.labels) && issue.labels.includes("explain"));
  }
});

test("mirror selection: skips already-mirrored markers and branches", () => {
  const queue = loadQueue("mirror-queue.json");
  const firstPr = queue.items.find((item) => item.kind === "pr");
  const secondPr = queue.items.filter((item) => item.kind === "pr")[1];
  assert.equal(selectNextItem({ queue, kind: "pr" }).id, firstPr.id);
  assert.equal(
    selectNextItem({ queue, kind: "pr", existing: { markers: new Set([firstPr.id]), branches: new Set() } }).id,
    secondPr.id,
  );
  assert.equal(
    selectNextItem({
      queue,
      kind: "pr",
      existing: { markers: new Set(), branches: new Set([`demo-pr-${firstPr.upstream}`]) },
    }).id,
    secondPr.id,
  );
  const firstIssue = queue.items.find((item) => item.kind === "issue");
  assert.equal(selectNextItem({ queue, kind: "issue" }).id, firstIssue.id);
  assert.equal(extractMarkers("x <!-- nightshift-mirror: pr-1 --> y")[0], "pr-1");
  assert.deepEqual(extractMarkers("none"), []);
  assert.equal(utcDateKey("2026-12-21T06:00:00Z"), "2026-12-21");
});

test("mirror: runMirror stops after endDate and dry-run picks expected items", async () => {
  const ended = await runMirror({
    queuePath: "mirror-queue.json",
    date: "2026-12-29",
    fetchImpl: async () => {
      throw new Error("fetch should not be called after endDate");
    },
    logger: { info() {} },
  });
  assert.equal(ended.ended, true);
  assert.deepEqual(ended.mirrored, []);

  const fetchImpl = async (url) => {
    if (url.includes("/issues?")) return jsonResponse([]);
    if (url.includes("/pulls?")) return jsonResponse([]);
    throw new Error(`unexpected fetch ${url}`);
  };
  const queue = loadQueue("mirror-queue.json");
  const firstTwoPrs = queue.items.filter((item) => item.kind === "pr").slice(0, 2);
  const result = await runMirror({
    queuePath: "mirror-queue.json",
    kind: "pr",
    count: 2,
    dryRun: true,
    date: "2026-12-21",
    targetRepo: "demo-user/flask",
    token: "t",
    fetchImpl,
    logger: { info() {} },
  });
  assert.equal(result.ended, false);
  assert.deepEqual(result.mirrored.map((item) => item.id), firstTwoPrs.map((item) => item.id));
});

test("mirror: mirrorItem creates synthetic issue and PR with markers", async () => {
  const queue = loadQueue("mirror-queue.json");
  const issueItem = queue.items.find((item) => item.id === "issue-doc-cli-routes");
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url, method: options.method || "GET", body: options.body ? JSON.parse(options.body) : null });
    return jsonResponse({ number: 42, html_url: "https://github.com/demo-user/flask/issues/42" }, 201);
  };
  const created = await mirrorItem({
    item: issueItem,
    queue,
    targetRepo: "demo-user/flask",
    token: "t",
    fetchImpl,
    logger: { info() {} },
  });
  assert.equal(created.number, 42);
  assert.equal(calls[0].body.labels[0], "explain");
  assert.match(calls[0].body.body, /<!-- nightshift-mirror: issue-doc-cli-routes -->/);

  const prItem = queue.items.find((item) => item.kind === "pr");
  const gitCalls = [];
  const execGit = (args, options = {}) => {
    gitCalls.push({ args, options });
    return "";
  };
  const prCalls = [];
  const diffText = `diff --git a/src/flask/ctx.py b/src/flask/ctx.py\n+pass\n`;
  const prFetch = async (url, options = {}) => {
    const method = options.method || "GET";
    if (method === "GET" && url.includes(`/pulls/${prItem.upstream}`)) {
      return new Response(diffText, { status: 200 });
    }
    prCalls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });
    return jsonResponse({ number: 7, html_url: "https://github.com/demo-user/flask/pull/7" }, 201);
  };
  const pr = await mirrorItem({
    item: prItem,
    queue,
    targetRepo: "demo-user/flask",
    token: "t",
    fetchImpl: prFetch,
    execGit,
    logger: { info() {} },
  });
  assert.equal(pr.number, 7);
  assert.deepEqual(gitCalls[0].args.slice(0, 2), ["checkout", "-B"]);
  assert.equal(gitCalls[1].args[0], "apply");
  assert.equal(gitCalls[1].options.input, diffText);
  assert.equal(gitCalls[2].args[0], "commit");
  assert.equal(gitCalls[3].args[0], "push");
  assert.equal(prCalls[0].body.head, `demo-pr-${prItem.upstream}`);
  assert.match(prCalls[0].body.body, new RegExp(`<!-- nightshift-mirror: ${prItem.id} -->`));
});

test("mirror: runMirror creates item and dispatches pipeline event", async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, method, body });
    if (method === "GET" && url.includes("/issues?")) return jsonResponse([]);
    if (method === "GET" && url.includes("/pulls?")) return jsonResponse([]);
    if (method === "POST" && url.includes("/issues")) {
      return jsonResponse({ number: 55, html_url: "https://github.com/demo-user/flask/issues/55" }, 201);
    }
    if (method === "POST" && url.includes("/dispatches")) return jsonResponse({}, 204);
    throw new Error(`unexpected ${method} ${url}`);
  };
  const result = await runMirror({
    queuePath: "mirror-queue.json",
    kind: "issue",
    count: 1,
    date: "2026-12-21",
    targetRepo: "demo-user/flask",
    token: "t",
    fetchImpl,
    logger: { info() {} },
  });
  assert.equal(result.mirrored[0].number, 55);
  const dispatch = calls.find((call) => call.url.includes("/dispatches"));
  assert.ok(dispatch);
  assert.equal(dispatch.body.event_type, "mirror-issue");
  assert.equal(dispatch.body.client_payload.number, 55);
});
