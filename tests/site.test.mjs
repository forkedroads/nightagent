import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  buildNightShiftActivityEntry,
  buildPipelineActivityEntry,
  listDayDates,
  loadDay,
  recordActivity,
  saveDayLocal,
  syncDayToGitHub,
  upsertEntry,
  utcDateKey,
} from "../src/activity.mjs";
import { loadConfig } from "../src/config.mjs";
import { escapeHtml, parseRunningLog, renderMarkdown } from "../src/site/markdown.mjs";
import { buildSite } from "../src/site/build.mjs";

function tmpDir(prefix = "nightshift-site-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeConfig(extraEnv = {}, dir = tmpDir()) {
  return loadConfig({
    cwd: dir,
    env: {
      TARGET_REPO: "demo-user/flask",
      CHECKPOINT_DIR: path.join(dir, "checkpoints"),
      RUNS_DIR: path.join(dir, "runs"),
      REPORTS_DIR: path.join(dir, "reports"),
      ACTIVITY_DIR: path.join(dir, "activity"),
      ACTIVITY_SYNC_REMOTE: "false",
      ...extraEnv,
    },
  });
}

test("activity: utcDateKey, upsert same id same day, separate day files, index", () => {
  assert.equal(utcDateKey("2026-12-20T02:36:59Z"), "2026-12-20");
  const dir = tmpDir();
  let day = { date: "2026-12-20", entries: [] };
  day = upsertEntry(day, { id: "pr-1", timestamp: "2026-12-20T01:00:00Z", title: "old" });
  day = upsertEntry(day, { id: "pr-1", timestamp: "2026-12-20T02:00:00Z", title: "new" });
  assert.equal(day.entries.length, 1);
  assert.equal(day.entries[0].title, "new");

  saveDayLocal(dir, "2026-12-20", day);
  saveDayLocal(dir, "2026-12-19", { date: "2026-12-19", entries: [{ id: "issue-1", timestamp: "2026-12-19T01:00:00Z" }] });
  assert.deepEqual(listDayDates(dir), ["2026-12-20", "2026-12-19"]);
  assert.equal(loadDay(dir, "2026-12-20").entries[0].title, "new");
  const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  assert.equal(index.days.length, 2);
  assert.equal(index.days[0].date, "2026-12-20");
});

test("activity: recordActivity writes local day file and logs", async () => {
  const config = makeConfig();
  const logs = [];
  const logger = { info: (m) => logs.push(m), warn: (m) => logs.push(m) };
  await recordActivity({
    config,
    logger,
    entry: { id: "pr-5", timestamp: "2026-12-20T03:00:00Z", kind: "pr-review", title: "T" },
  });
  const day = loadDay(config.activity.dir, "2026-12-20");
  assert.equal(day.entries.length, 1);
  assert.equal(day.entries[0].id, "pr-5");
  assert.match(logs[0], /Recorded activity 'pr-5' for 2026-12-20/);
});

test("activity: syncDayToGitHub creates, updates, and retries conflicts", async () => {
  const remote = { content: null, sha: null };
  let puts = 0;
  let conflictsLeft = 1;
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    if (method === "GET") {
      if (!remote.content) return new Response("not found", { status: 404 });
      return new Response(
        JSON.stringify({ sha: remote.sha, content: Buffer.from(remote.content, "utf8").toString("base64") }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (method === "PUT") {
      puts += 1;
      const body = JSON.parse(options.body);
      if (conflictsLeft > 0) {
        conflictsLeft -= 1;
        remote.content = JSON.stringify({ date: "2026-12-20", entries: [{ id: "other", timestamp: "2026-12-20T00:00:00Z" }] });
        remote.sha = "sha-conflict";
        return new Response("conflict", { status: 409 });
      }
      if (remote.sha && body.sha !== remote.sha) return new Response("conflict", { status: 422 });
      remote.content = Buffer.from(body.content, "base64").toString("utf8");
      remote.sha = `sha-${puts}`;
      return new Response(JSON.stringify({ content: { sha: remote.sha } }), { status: 201 });
    }
    return new Response("bad", { status: 400 });
  };

  const first = await syncDayToGitHub({
    repo: "demo-user/flask",
    token: "t",
    date: "2026-12-20",
    entry: { id: "pr-1", timestamp: "2026-12-20T01:00:00Z", title: "one" },
    fetchImpl,
  });
  assert.equal(first.synced, true);
  assert.equal(puts, 2); // one conflict retry + success
  const parsed1 = JSON.parse(remote.content);
  assert.deepEqual(parsed1.entries.map((e) => e.id).sort(), ["other", "pr-1"]);

  await syncDayToGitHub({
    repo: "demo-user/flask",
    token: "t",
    date: "2026-12-20",
    entry: { id: "pr-1", timestamp: "2026-12-20T02:00:00Z", title: "updated" },
    fetchImpl,
  });
  const parsed2 = JSON.parse(remote.content);
  assert.equal(parsed2.entries.length, 2);
  assert.equal(parsed2.entries.find((e) => e.id === "pr-1").title, "updated");
});

test("activity: entry builders classify kinds and video metadata", () => {
  const publish = {
    videoPath: "reports/pr-review.mp4",
    videoAssetName: "pr-1-review.mp4",
    videoUrl: "https://example.test/pr-1-review.mp4",
    commentUrl: "https://example.test/comment/1",
  };
  const prEntry = buildPipelineActivityEntry({
    repo: "demo-user/flask",
    type: "pr",
    number: 1,
    context: { title: "PR title", htmlUrl: "https://example.test/pull/1" },
    triage: { proceed: true, decision: "proceed", risk: "low", modelsUsed: { fast: "m" } },
    result: { verdict: "comment", risk: "low", summary: "ok", findings: [{}, {}], modelsUsed: { codingAgent: "c" } },
    gate: { status: "passed", gateStatus: "OK" },
    pipelineStatus: "completed",
    publish,
    timestamp: "2026-12-20T01:00:00Z",
  });
  assert.equal(prEntry.kind, "pr-review");
  assert.equal(prEntry.findingsCount, 2);
  assert.equal(prEntry.video.assetName, "pr-1-review.mp4");
  assert.equal(prEntry.video.poster, "media/pr-1-review.jpg");

  const prRefused = buildPipelineActivityEntry({
    repo: "demo-user/flask",
    type: "pr",
    number: 2,
    context: { title: "spam", htmlUrl: "" },
    triage: { proceed: false, decision: "quarantine_slop", risk: "low", rationale: "slop" },
    result: null,
    gate: null,
    pipelineStatus: "completed",
    publish: { videoAssetName: "pr-2-review.mp4", videoPath: "reports/pr-review.mp4", videoUrl: "u" },
  });
  assert.equal(prRefused.kind, "pr-triage");
  assert.equal(prRefused.verdict, null);

  const issueFix = buildPipelineActivityEntry({
    repo: "demo-user/flask",
    type: "issue",
    number: 4,
    context: { title: "bug", htmlUrl: "" },
    triage: { proceed: true, decision: "proceed", risk: "low" },
    result: { risk: "low", problemSummary: "p", rootCause: "r", draftPrUrl: "d", draftPrNumber: 5 },
    gate: { status: "passed", gateStatus: "OK" },
    pipelineStatus: "completed",
    publish,
  });
  assert.equal(issueFix.kind, "issue-fix");
  assert.equal(issueFix.rootCause, "r");

  const issueEscalated = buildPipelineActivityEntry({
    repo: "demo-user/flask",
    type: "issue",
    number: 2,
    context: { title: "docs", htmlUrl: "" },
    triage: { proceed: false, decision: "escalate_human", risk: "med", rationale: "why" },
    result: null,
    gate: null,
    pipelineStatus: "completed",
    publish,
  });
  assert.equal(issueEscalated.kind, "issue-escalation");

  const issueRefused = buildPipelineActivityEntry({
    repo: "demo-user/flask",
    type: "issue",
    number: 3,
    context: { title: "no", htmlUrl: "" },
    triage: { proceed: false, decision: "wontfix_out_of_scope", risk: "low" },
    result: null,
    gate: null,
    pipelineStatus: "completed",
    publish,
  });
  assert.equal(issueRefused.kind, "issue-refusal");

  const night = buildNightShiftActivityEntry({
    repo: "demo-user/flask",
    date: "2026-12-20",
    shiftId: "shift-x",
    state: { processed: [{ number: 2, decision: "escalate_human" }], fixesUsed: 0, maxFixesPerShift: 2 },
    reportPath: "reports/morning-report-2026-12-20.md",
    videoAssetName: "morning-briefing-2026-12-20.mp4",
    videoPath: "reports/morning-briefing-2026-12-20.mp4",
    videoUrl: "https://example.test/brief.mp4",
  });
  assert.equal(night.kind, "night-shift");
  assert.equal(night.report, "morning-report-2026-12-20.md");
  assert.equal(night.video.assetName, "morning-briefing-2026-12-20.mp4");
});

test("site markdown: escapes HTML, renders markdown, parses RUNNING_LOG", () => {
  assert.equal(escapeHtml("<script>"), "&lt;script&gt;");
  const html = renderMarkdown("## Heading\n\n- **bold** item with `code` and [link](https://example.test)\n\n```js\nconst a = 1;\n```");
  assert.match(html, /<h3>Heading<\/h3>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<code>code<\/code>/);
  assert.match(html, /<a href="https:\/\/example\.test"/);
  assert.match(html, /<pre><code>const a = 1;/);
  const parsed = parseRunningLog("# Title\n\n### 2026-12-20 — First change\n- did A\n\n### 2026-12-19 — Second change\n- did B\n\n## Next\n- ignored");
  assert.equal(parsed.get("2026-12-20")[0].title, "First change");
  assert.match(parsed.get("2026-12-20")[0].body, /did A/);
  assert.equal(parsed.get("2026-12-19")[0].title, "Second change");
});

test("site build: generates home, day pages, archive, videos, data, reports and videos/posters", async () => {
  const dir = tmpDir();
  const activityDir = path.join(dir, "activity");
  const reportsDir = path.join(dir, "reports");
  const outDir = path.join(dir, "_site");
  fs.mkdirSync(reportsDir, { recursive: true });

  saveDayLocal(activityDir, "2026-12-20", {
    date: "2026-12-20",
    entries: [
      {
        id: "pr-1",
        timestamp: "2026-12-20T02:00:00Z",
        kind: "pr-review",
        repo: "demo-user/flask",
        number: 1,
        title: "Fix edge case",
        url: "https://github.com/demo-user/flask/pull/1",
        status: "completed",
        verdict: "request_changes",
        risk: "med",
        gate: { status: "passed", gateStatus: "OK" },
        commentUrl: "https://github.com/demo-user/flask/pull/1#comment",
        findingsCount: 3,
        summary: "Good PR with issues.",
        video: {
          assetName: "pr-1-review.mp4",
          localName: "pr-review.mp4",
          url: "https://example.test/pr-1-review.mp4",
          poster: "media/pr-1-review.jpg",
        },
        cost: "$0.00",
      },
      {
        id: "issue-4",
        timestamp: "2026-12-20T01:00:00Z",
        kind: "issue-fix",
        repo: "demo-user/flask",
        number: 4,
        title: "Fix config bug",
        url: "https://github.com/demo-user/flask/issues/4",
        status: "completed",
        risk: "low",
        draftPrUrl: "https://github.com/demo-user/flask/pull/5",
        draftPrNumber: 5,
        summary: "Config fix.",
        rootCause: "Missing errno.",
        video: {
          assetName: "issue-4-fix-overview.mp4",
          localName: "issue-fix-overview.mp4",
          url: "https://example.test/issue-4-fix-overview.mp4",
          poster: "media/issue-4-fix-overview.jpg",
        },
        cost: "$0.00",
      },
      {
        id: "issue-2",
        timestamp: "2026-12-20T00:30:00Z",
        kind: "issue-escalation",
        repo: "demo-user/flask",
        number: 2,
        title: "Docs question",
        url: "https://github.com/demo-user/flask/issues/2",
        status: "completed",
        decision: "escalate_human",
        risk: "med",
        summary: "Escalated.",
        cost: "$0.00",
      },
    ],
  });
  fs.writeFileSync(path.join(reportsDir, "pr-review.mp4"), "LOCAL-PR-VIDEO");
  fs.writeFileSync(path.join(reportsDir, "morning-report-2026-12-20.md"), "# Report\n\n**Total Cost: $0.00**\n");
  fs.writeFileSync(
    path.join(dir, "RUNNING_LOG.md"),
    "# Log\n\n### 2026-12-20 — Site implemented\n- Added daily activity site\n\n### 2026-12-19 — Setup\n- Forked repo\n",
  );

  const runCommandImpl = async (bin, args) => {
    if (bin === "ffmpeg") {
      const posterPath = args[args.length - 1];
      fs.writeFileSync(posterPath, "JPEG");
      return { code: 0, stdout: "", stderr: "" };
    }
    return { code: 1, stdout: "", stderr: "" };
  };
  const fetchImpl = async (url) =>
    new Response(url.includes("pr-1-review") ? "REMOTE-PR-VIDEO" : "REMOTE-ISSUE-VIDEO", { status: 200 });
  const logger = { warn() {}, info() {} };
  const result = await buildSite({
    activityDir,
    outDir,
    reportsDir,
    runningLogPath: path.join(dir, "RUNNING_LOG.md"),
    repo: "demo-user/flask",
    fetchImpl,
    runCommandImpl,
    logger,
  });
  assert.deepEqual(result.dates, ["2026-12-20", "2026-12-19"]);
  assert.ok(result.videos.includes("pr-1-review.mp4"));
  assert.ok(result.videos.includes("issue-4-fix-overview.mp4"));
  assert.ok(fs.existsSync(path.join(outDir, "index.html")));
  assert.ok(fs.existsSync(path.join(outDir, "archive.html")));
  assert.ok(fs.existsSync(path.join(outDir, "videos.html")));
  assert.ok(fs.existsSync(path.join(outDir, "days", "2026-12-20.html")));
  assert.ok(fs.existsSync(path.join(outDir, "days", "2026-12-19.html")));
  assert.ok(fs.existsSync(path.join(outDir, "videos", "pr-1-review.mp4")));
  assert.ok(fs.existsSync(path.join(outDir, "videos", "issue-4-fix-overview.mp4")));
  assert.equal(fs.readFileSync(path.join(outDir, "videos", "pr-1-review.mp4"), "utf8"), "REMOTE-PR-VIDEO");
  assert.equal(fs.readFileSync(path.join(outDir, "videos", "issue-4-fix-overview.mp4"), "utf8"), "REMOTE-ISSUE-VIDEO");
  assert.ok(fs.existsSync(path.join(outDir, "media", "pr-1-review.jpg")));
  assert.ok(fs.existsSync(path.join(outDir, "reports", "morning-report-2026-12-20.md")));

  const dayHtml = fs.readFileSync(path.join(outDir, "days", "2026-12-20.html"), "utf8");
  assert.match(dayHtml, /Fix edge case/);
  assert.match(dayHtml, /src="\.\.\/videos\/pr-1-review\.mp4"/);
  assert.match(dayHtml, /poster="\.\.\/media\/pr-1-review\.jpg"/);
  assert.match(dayHtml, /Draft PR #5/);
  assert.match(dayHtml, /Pull Requests \(1\)/);
  assert.match(dayHtml, /Issue Fixes Attempted \(1\)/);
  assert.match(dayHtml, /Issues Escalated or Refused — No Fix Attempted \(1\)/);
  assert.match(dayHtml, /Fix attempted — completed \(Draft PR\)/);
  assert.match(dayHtml, /Escalated to human — no fix attempted/);
  assert.match(dayHtml, /Site implemented/);
  assert.match(dayHtml, /Total Cost: \$0\.00/);
  assert.ok(!dayHtml.includes("<script>alert"));

  const indexHtml = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
  assert.match(indexHtml, /What NightShift did, day by day/);
  assert.match(indexHtml, /days\/2026-12-20\.html/);
  const videosHtml = fs.readFileSync(path.join(outDir, "videos.html"), "utf8");
  assert.match(videosHtml, /src="videos\/pr-1-review\.mp4"/);
  const dataIndex = JSON.parse(fs.readFileSync(path.join(outDir, "data", "index.json"), "utf8"));
  assert.equal(dataIndex.days.length, 2);
  assert.ok(fs.existsSync(path.join(outDir, "landing.html")));
  assert.ok(fs.existsSync(path.join(outDir, "nightshift-e2e.html")));
  assert.match(indexHtml, /href="landing\.html"/);
  assert.match(indexHtml, /href="nightshift-e2e\.html"/);
});
