#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const MARKER_PATTERN = /<!--\s*nightshift-mirror:\s*([^\s]+)\s*-->/g;

export function utcDateKey(value = new Date()) {
  return new Date(value).toISOString().slice(0, 10);
}

export function loadQueue(queuePath = "mirror-queue.json") {
  const resolved = path.resolve(queuePath);
  const parsed = JSON.parse(fs.readFileSync(resolved, "utf8"));
  if (!Array.isArray(parsed.items)) throw new Error("mirror-queue.json must contain an items array.");
  return parsed;
}

export function extractMarkers(text) {
  const markers = [];
  if (typeof text !== "string") return markers;
  for (const match of text.matchAll(MARKER_PATTERN)) markers.push(match[1]);
  return markers;
}

export function selectNextItem({ queue, kind = "auto", existing = { markers: new Set(), branches: new Set() } }) {
  for (const item of queue.items || []) {
    if (kind !== "auto" && item.kind !== kind) continue;
    if (existing.markers.has(item.id)) continue;
    if (item.kind === "pr" && item.upstream && existing.branches.has(`demo-pr-${item.upstream}`)) continue;
    return item;
  }
  return null;
}

function githubHeaders(token) {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "nightshift-mirror-drip",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function githubJson(fetchImpl, url, options = {}) {
  const res = await fetchImpl(url, options);
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(`GitHub API ${options.method || "GET"} ${url} failed (${res.status}): ${String(text).slice(0, 300)}`);
  }
  return data;
}

async function githubText(fetchImpl, url, options = {}) {
  const res = await fetchImpl(url, options);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`GitHub API ${options.method || "GET"} ${url} failed (${res.status}): ${String(text).slice(0, 300)}`);
  }
  return text;
}

async function fetchAllPages(fetchImpl, baseUrl, token, perPage = 100) {
  const results = [];
  for (let page = 1; page <= 10; page += 1) {
    const sep = baseUrl.includes("?") ? "&" : "?";
    const batch = await githubJson(fetchImpl, `${baseUrl}${sep}per_page=${perPage}&page=${page}`, {
      headers: githubHeaders(token),
    });
    if (!Array.isArray(batch)) break;
    results.push(...batch);
    if (batch.length < perPage) break;
  }
  return results;
}

export async function loadExisting({ targetRepo, token, apiUrl = "https://api.github.com", fetchImpl = fetch }) {
  const issues = await fetchAllPages(
    fetchImpl,
    `${apiUrl}/repos/${targetRepo}/issues?state=all&sort=created&direction=desc`,
    token,
  );
  const pulls = await fetchAllPages(
    fetchImpl,
    `${apiUrl}/repos/${targetRepo}/pulls?state=all&sort=created&direction=desc`,
    token,
  );
  const markers = new Set();
  for (const issue of issues) for (const marker of extractMarkers(issue.body)) markers.add(marker);
  for (const pull of pulls) for (const marker of extractMarkers(pull.body)) markers.add(marker);
  const branches = new Set(pulls.map((pull) => pull.head?.ref).filter(Boolean));
  return { markers, branches, issues, pulls };
}

function defaultExecGit(args, options = {}) {
  const input = options?.input;
  return execFileSync("/usr/bin/git", args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME || "" },
    ...(input !== undefined ? { input } : {}),
  });
}

export async function mirrorItem({
  item,
  queue,
  targetRepo,
  token,
  apiUrl = "https://api.github.com",
  upstreamRepo = queue.upstreamRepo || "pallets/flask",
  fetchImpl = fetch,
  execGit = defaultExecGit,
  logger = console,
}) {
  const marker = `<!-- nightshift-mirror: ${item.id} -->`;

  if (item.kind === "pr") {
    const branch = `demo-pr-${item.upstream}`;
    logger.info?.(`Mirroring PR ${upstreamRepo}#${item.upstream} -> ${targetRepo}:${branch}`);
    const patch = await githubText(fetchImpl, `${apiUrl}/repos/${upstreamRepo}/pulls/${item.upstream}`, {
      headers: { ...githubHeaders(token), Accept: "application/vnd.github.v3.diff" },
    });
    if (/^diff --git a\/\.github\/workflows\//m.test(patch)) {
      throw new Error(`PR #${item.upstream} modifies .github/workflows/*; GITHUB_TOKEN cannot push workflow changes.`);
    }
    execGit(["checkout", "-B", branch, "origin/main"]);
    execGit(["apply", "--index", "-"], { input: patch });
    execGit(["commit", "-m", `Mirror ${upstreamRepo}#${item.upstream}: ${item.title}`]);
    execGit(["push", "-f", "origin", `${branch}:refs/heads/${branch}`]);
    const pull = await githubJson(fetchImpl, `${apiUrl}/repos/${targetRepo}/pulls`, {
      method: "POST",
      headers: { ...githubHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `[Demo Replay] ${item.title}`,
        head: branch,
        base: "main",
        body: `${marker}\nReplaying \`${upstreamRepo}#${item.upstream}\` on \`${targetRepo}\` to trigger automated code review + HyperFrames video overview.`,
      }),
    });
    logger.info?.(`Opened PR #${pull.number}: ${pull.html_url}`);
    return { kind: "pr", id: item.id, number: pull.number, url: pull.html_url, branch };
  }

  if (item.kind === "issue") {
    let title = item.title;
    let body = item.body || "";
    const labels = Array.isArray(item.labels) && item.labels.length > 0 ? item.labels : ["explain"];
    if (item.upstream) {
      const upstreamIssue = await githubJson(
        fetchImpl,
        `${apiUrl}/repos/${upstreamRepo}/issues/${item.upstream}`,
        { headers: githubHeaders(token) },
      );
      title = item.title || `[Demo Replay #${item.upstream}] ${upstreamIssue.title}`;
      body = `Mirrored from \`${upstreamRepo}#${item.upstream}\` on \`${targetRepo}\`.\n\n---\n\n${upstreamIssue.body || "(no description)"}`;
    }
    logger.info?.(`Mirroring issue "${title}" -> ${targetRepo}`);
    const created = await githubJson(fetchImpl, `${apiUrl}/repos/${targetRepo}/issues`, {
      method: "POST",
      headers: { ...githubHeaders(token), "Content-Type": "application/json" },
      body: JSON.stringify({ title, body: `${marker}\n\n${body}`, labels }),
    });
    logger.info?.(`Created issue #${created.number}: ${created.html_url}`);
    return { kind: "issue", id: item.id, number: created.number, url: created.html_url };
  }

  throw new Error(`Unsupported queue item kind '${item.kind}' for ${item.id}.`);
}

export async function runMirror({
  queuePath = "mirror-queue.json",
  kind = "auto",
  count = 1,
  dryRun = false,
  date,
  targetRepo,
  token,
  apiUrl = "https://api.github.com",
  fetchImpl = fetch,
  execGit = defaultExecGit,
  dispatchEvents = true,
  logger = console,
}) {
  const queue = loadQueue(queuePath);
  const today = date || utcDateKey();
  if (queue.endDate && today > queue.endDate) {
    logger.info?.(`Mirror drip ended: ${today} is after endDate ${queue.endDate}.`);
    return { ended: true, mirrored: [] };
  }
  const repo = targetRepo || queue.targetRepo;
  if (!repo) throw new Error("targetRepo is required.");
  const existing = await loadExisting({ targetRepo: repo, token, apiUrl, fetchImpl });
  const mirrored = [];
  const maxCount = Math.max(1, Number(count) || 1);

  for (let i = 0; i < maxCount; i += 1) {
    const item = selectNextItem({ queue, kind, existing });
    if (!item) {
      logger.info?.(`No unmirrored '${kind}' item remains in the queue.`);
      break;
    }
    if (dryRun) {
      logger.info?.(`[DRY-RUN] Would mirror ${item.kind} '${item.id}': ${item.title}`);
      existing.markers.add(item.id);
      if (item.kind === "pr" && item.upstream) existing.branches.add(`demo-pr-${item.upstream}`);
      mirrored.push({ dryRun: true, kind: item.kind, id: item.id });
      continue;
    }
    const result = await mirrorItem({
      item,
      queue,
      targetRepo: repo,
      token,
      apiUrl,
      fetchImpl,
      execGit,
      logger,
    });
    if (dispatchEvents) {
      const eventType = result.kind === "pr" ? "mirror-pr" : "mirror-issue";
      try {
        await githubJson(fetchImpl, `${apiUrl}/repos/${repo}/dispatches`, {
          method: "POST",
          headers: { ...githubHeaders(token), "Content-Type": "application/json" },
          body: JSON.stringify({
            event_type: eventType,
            client_payload: { number: result.number, queueId: result.id, kind: result.kind },
          }),
        });
        logger.info?.(`Dispatched ${eventType} for #${result.number}.`);
      } catch (err) {
        logger.info?.(`Dispatch ${eventType} failed (mirror still created): ${err.message}`);
      }
    }
    existing.markers.add(item.id);
    if (item.kind === "pr" && item.upstream) existing.branches.add(`demo-pr-${item.upstream}`);
    mirrored.push(result);
  }
  return { ended: false, mirrored };
}

function parseArgs(argv) {
  const args = { queuePath: "mirror-queue.json", kind: "auto", count: 1, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--queue") args.queuePath = argv[++i];
    else if (flag === "--kind") args.kind = argv[++i];
    else if (flag === "--count") args.count = Number(argv[++i]);
    else if (flag === "--date") args.date = argv[++i];
    else if (flag === "--dry-run") args.dryRun = true;
  }
  return args;
}

function safeLog(value) {
  return String(value ?? "")
    .split(/\r?\n/)
    .join(" ");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2));
  // safeLog strips CR/LF from queue-derived titles before logging (log-injection guard).
  const logger = { info: (msg) => console.log("[mirror]", safeLog(msg)) }; // NOSONAR
  runMirror({
    ...args,
    targetRepo: process.env.TARGET_REPO,
    token: process.env.GITHUB_TOKEN,
    apiUrl: process.env.GITHUB_API_URL || "https://api.github.com",
    dispatchEvents: process.env.MIRROR_DISPATCH !== "false",
    logger,
  }).then(
    (result) => {
      console.log(`[mirror] done: ${result.mirrored.length} item(s) mirrored${result.ended ? " (ended)" : ""}.`);
    },
    (err) => {
      console.error("[mirror] error:", safeLog(err?.stack || err));
      process.exitCode = 1;
    },
  );
}
