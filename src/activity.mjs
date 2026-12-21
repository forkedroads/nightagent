import fs from "node:fs";
import path from "node:path";
import { atomicWriteJson } from "./checkpoint.mjs";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function utcDateKey(value = new Date()) {
  return new Date(value).toISOString().slice(0, 10);
}

export function dayFilePath(dir, date) {
  if (!DATE_PATTERN.test(date)) throw new Error(`Invalid activity date '${date}'.`);
  return path.join(dir, `${date}.json`);
}

export function emptyDay(date) {
  return { date, entries: [] };
}

export function loadDay(dir, date) {
  const file = dayFilePath(dir, date);
  if (!fs.existsSync(file)) return emptyDay(date);
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return { date, entries: Array.isArray(parsed.entries) ? parsed.entries : [] };
  } catch {
    return emptyDay(date);
  }
}

export function listDayDates(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .map((name) => name.slice(0, 10))
    .sort()
    .reverse();
}

export function upsertEntry(day, entry) {
  const entries = [...(day.entries || [])];
  const index = entries.findIndex((item) => item.id === entry.id);
  if (index >= 0) {
    entries[index] = { ...entries[index], ...entry };
  } else {
    entries.push(entry);
  }
  entries.sort((a, b) => String(b.timestamp || "").localeCompare(String(a.timestamp || "")));
  return { date: day.date, entries };
}

function countByKind(entries) {
  const counts = {};
  for (const entry of entries) {
    const kind = entry.kind || "other";
    counts[kind] = (counts[kind] || 0) + 1;
  }
  return counts;
}

export function rebuildActivityIndex(dir) {
  const days = listDayDates(dir).map((date) => {
    const day = loadDay(dir, date);
    return {
      date,
      count: day.entries.length,
      counts: countByKind(day.entries),
    };
  });
  const index = { generatedAt: new Date().toISOString(), days };
  atomicWriteJson(path.join(dir, "index.json"), index);
  return index;
}

export function saveDayLocal(dir, date, day) {
  const file = dayFilePath(dir, date);
  atomicWriteJson(file, { date, entries: day.entries });
  rebuildActivityIndex(dir);
  return { date, entries: day.entries };
}

function githubHeaders(token) {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "nightshift-unified",
    Authorization: `Bearer ${token}`,
  };
}

async function readRemoteDay({ apiUrl, repo, branch, filePath, token, fetchImpl }) {
  const res = await fetchImpl(`${apiUrl}/repos/${repo}/contents/${filePath}?ref=${branch}`, {
    method: "GET",
    headers: githubHeaders(token),
  });
  if (res.status === 404) return { sha: null, day: emptyDay(filePath.slice(8, 18)) };
  if (!res.ok) throw new Error(`GitHub contents GET failed (${res.status})`);
  const data = await res.json();
  let day = emptyDay(filePath.slice(8, 18));
  try {
    const decoded = Buffer.from(String(data.content || ""), "base64").toString("utf8");
    const parsed = JSON.parse(decoded);
    if (Array.isArray(parsed.entries)) day = { date: parsed.date || day.date, entries: parsed.entries };
  } catch {
    // Treat malformed remote file as empty; will be overwritten by upsert.
  }
  return { sha: data.sha || null, day };
}

export async function syncDayToGitHub({
  repo,
  token,
  apiUrl = "https://api.github.com",
  branch = "main",
  date,
  entry,
  fetchImpl = fetch,
  maxAttempts = 4,
}) {
  if (!repo || !token) throw new Error("syncDayToGitHub requires repo and token.");
  const filePath = `activity/${date}.json`;
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const { sha, day } = await readRemoteDay({ apiUrl, repo, branch, filePath, token, fetchImpl });
      const next = upsertEntry(day, entry);
      const body = {
        message: `chore(activity): record ${entry.id} on ${date}`,
        content: Buffer.from(`${JSON.stringify(next, null, 2)}\n`, "utf8").toString("base64"),
        branch,
      };
      if (sha) body.sha = sha;
      const putRes = await fetchImpl(`${apiUrl}/repos/${repo}/contents/${filePath}`, {
        method: "PUT",
        headers: { ...githubHeaders(token), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (putRes.ok) return { synced: true, day: next };
      if (putRes.status === 409 || putRes.status === 422) {
        lastError = new Error(`GitHub contents conflict (${putRes.status})`);
        continue;
      }
      const text = await putRes.text().catch(() => "");
      throw new Error(`GitHub contents PUT failed (${putRes.status}): ${String(text).slice(0, 200)}`);
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts - 1) break;
    }
  }
  throw lastError || new Error("GitHub activity sync failed.");
}

export async function recordActivity({ config, logger, entry, date, fetchImpl = fetch }) {
  const dir = config.activity?.dir || "activity";
  const dayKey = date || utcDateKey(entry.timestamp || new Date());
  const day = loadDay(dir, dayKey);
  const next = saveDayLocal(dir, dayKey, upsertEntry(day, entry));

  if (config.activity?.syncRemote && config.targetRepo && config.secrets?.githubToken) {
    try {
      const apiUrl = config.githubApiUrl || "https://api.github.com";
      await syncDayToGitHub({
        repo: config.targetRepo,
        token: config.secrets.githubToken,
        apiUrl,
        date: dayKey,
        entry,
        fetchImpl,
      });
      logger?.info?.(`Recorded activity '${entry.id}' for ${dayKey} (synced to ${config.targetRepo} main).`);
      if (config.activity?.dispatch !== false) {
        try {
          const dispatchRes = await fetchImpl(`${apiUrl}/repos/${config.targetRepo}/dispatches`, {
            method: "POST",
            headers: { ...githubHeaders(config.secrets.githubToken), "Content-Type": "application/json" },
            body: JSON.stringify({ event_type: "activity-updated" }),
          });
          if (!dispatchRes.ok) logger?.warn?.(`Activity Pages dispatch failed (${dispatchRes.status}).`);
        } catch (dispatchErr) {
          logger?.warn?.(`Activity Pages dispatch failed: ${dispatchErr.message}`);
        }
      }
    } catch (err) {
      logger?.warn?.(`Activity GitHub sync failed for '${entry.id}' (local entry kept): ${err.message}`);
    }
  } else {
    logger?.info?.(`Recorded activity '${entry.id}' for ${dayKey}.`);
  }
  return next;
}

function shortText(value, maxChars = 500) {
  const text = String(value ?? "").trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

export function buildPipelineActivityEntry({
  repo,
  type,
  number,
  context,
  triage,
  result,
  gate,
  pipelineStatus,
  publish,
  timestamp = new Date().toISOString(),
}) {
  const proceeded = Boolean(triage?.proceed && result);
  let kind;
  if (type === "pr") kind = proceeded ? "pr-review" : "pr-triage";
  else if (proceeded) kind = "issue-fix";
  else kind = triage?.decision === "escalate_human" ? "issue-escalation" : "issue-refusal";

  const video = publish?.videoAssetName
    ? {
        assetName: publish.videoAssetName,
        localName: publish.videoPath ? path.basename(publish.videoPath) : null,
        url: publish.videoUrl || null,
        poster: `media/${publish.videoAssetName.replace(/\.mp4$/i, ".jpg")}`,
      }
    : null;

  return {
    id: `${type}-${number}`,
    timestamp,
    kind,
    repo: repo || "",
    number: Number(number),
    title: context?.title || "",
    url: context?.htmlUrl || "",
    status: pipelineStatus || "completed",
    verdict: proceeded && type === "pr" ? result.verdict : null,
    risk: result?.risk || triage?.risk || null,
    decision: triage?.decision || null,
    gate: gate ? { status: gate.status, gateStatus: gate.gateStatus || null } : null,
    draftPrUrl: result?.draftPrUrl || null,
    draftPrNumber: result?.draftPrNumber ?? null,
    commentUrl: publish?.commentUrl || null,
    video,
    models: result?.modelsUsed || triage?.modelsUsed || null,
    cost: "$0.00",
    summary: proceeded ? (type === "pr" ? result.summary : result.problemSummary) : triage?.rationale || "",
    rootCause: proceeded && type === "issue" ? result.rootCause : null,
    findingsCount:
      proceeded && type === "pr" && Array.isArray(result.findings) ? result.findings.length : null,
    branch: result?.branch || null,
  };
}

export function buildNightShiftActivityEntry({
  repo,
  date,
  shiftId,
  state,
  reportPath,
  videoAssetName,
  videoPath,
  videoUrl,
  timestamp = new Date().toISOString(),
}) {
  const processed = Array.isArray(state?.processed) ? state.processed : [];
  const refused = processed.filter(
    (item) =>
      (item.decision && item.decision !== "proceed") ||
      item.status === "aborted_gate_failed" ||
      item.status === "skipped_budget",
  );
  const video = videoAssetName
    ? {
        assetName: videoAssetName,
        localName: videoPath ? path.basename(videoPath) : null,
        url: videoUrl || null,
        poster: `media/${videoAssetName.replace(/\.mp4$/i, ".jpg")}`,
      }
    : null;
  return {
    id: `night-shift-${date}`,
    timestamp,
    kind: "night-shift",
    repo: repo || "",
    number: null,
    title: `Night Shift — ${date}`,
    url: repo ? `https://github.com/${repo}` : "",
    status: "completed",
    shiftId: shiftId || null,
    summary: shortText(
      `${processed.length} item(s) processed this shift; ${state?.fixesUsed ?? 0}/${state?.maxFixesPerShift ?? "n/a"} fixes used; ${refused.length} refused/escalated.`,
    ),
    report: reportPath ? path.basename(reportPath) : null,
    video,
    cost: "$0.00",
  };
}

export function buildMorningBriefingActivityEntry({
  repo,
  date,
  state,
  reportPath,
  videoAssetName,
  videoPath,
  videoUrl,
  timestamp = new Date().toISOString(),
}) {
  const processed = Array.isArray(state?.processed) ? state.processed : [];
  const prs = processed.filter((item) => item.type === "pr").length;
  const fixes = processed.filter((item) => item.type !== "pr" && item.decision === "proceed" && item.status === "completed").length;
  const escalated = processed.filter((item) => item.decision === "escalate_human").length;
  const refused = processed.filter(
    (item) =>
      item.type !== "pr" &&
      ((item.decision && item.decision !== "proceed" && item.decision !== "escalate_human") ||
        item.status === "skipped_budget"),
  ).length;
  const video = videoAssetName
    ? {
        assetName: videoAssetName,
        localName: videoPath ? path.basename(videoPath) : null,
        url: videoUrl || null,
        poster: `media/${videoAssetName.replace(/\.mp4$/i, ".jpg")}`,
      }
    : null;
  return {
    id: `night-shift-${date}`,
    timestamp,
    kind: "night-shift",
    repo: repo || "",
    number: null,
    title: `Morning Briefing — ${date}`,
    url: repo ? `https://github.com/${repo}` : "",
    status: "completed",
    shiftId: state?.shiftId || null,
    summary: shortText(
      `Daily briefing for ${date}: ${prs} PR(s), ${fixes} issue fix(es), ${escalated} escalated, ${refused} refused.`,
    ),
    report: reportPath ? path.basename(reportPath) : null,
    video,
    cost: "$0.00",
  };
}

export function buildTriageSummary(entry) {
  return shortText(entry.summary, 260);
}
