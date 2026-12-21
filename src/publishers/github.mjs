import fs from "node:fs";
import path from "node:path";
import { buildTriageStoryboard, renderVideo } from "../video/hyperframes.mjs";

export const RELEASE_TAG = "video-previews";
export const MARKERS = {
  pr: "<!-- nightshift:pr-review -->",
  issue: "<!-- nightshift:issue-fix -->",
};

function truncate(value, maxChars) {
  const text = String(value ?? "");
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n... [truncated ${text.length - maxChars} chars]`;
}

function gateLabel(gate) {
  if (!gate) return "not run";
  return `${gate.status}${gate.gateStatus ? ` (${gate.gateStatus})` : ""}`;
}

function videoLine(videoUrl) {
  return videoUrl ? `\n\n### 🎬 Video Overview\n\n[▶ Watch the video overview](${videoUrl})` : "";
}

function triageSection(triage) {
  const evidence = (triage.evidence || []).map((item) => `- ${item}`).join("\n");
  return [
    `### Triage decision: \`${triage.decision}\``,
    "",
    `- **Confidence:** ${Math.round((Number(triage.confidence) || 0) * 100)}%`,
    `- **Risk:** ${triage.risk || "n/a"}`,
    "",
    evidence ? `**Evidence:**\n${evidence}` : "",
    triage.rationale ? `\n**Rationale:** ${triage.rationale}` : "",
    "",
    "No code changes were attempted for this item; a human maintainer should review it.",
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

export function formatPrComment({ context, triage, result, gate, pipelineStatus, videoUrl }) {
  const lines = [MARKERS.pr, "## 🤖 NightShift PR Review", ""];
  if (!triage?.proceed || !result) {
    lines.push(`**PR #${context.number}:** ${context.title}`, "", triageSection(triage));
  } else {
    lines.push(
      `**PR #${context.number}:** ${context.title}`,
      "",
      `**Verdict:** \`${result.verdict}\` · **Risk:** \`${result.risk}\` · **Gate:** ${gateLabel(gate)}`,
      "",
      result.summary,
    );
    const findings = Array.isArray(result.findings) ? result.findings : [];
    lines.push("", "### Findings", "");
    if (findings.length === 0) {
      lines.push("No inline findings.");
    } else {
      for (const finding of findings.slice(0, 20)) {
        const location = finding.file
          ? `\`${finding.file}${finding.line ? `:${finding.line}` : ""}\``
          : "general";
        lines.push(`- **${finding.severity || "info"}** ${location} — ${finding.message || finding.title || ""}`);
      }
    }
    if (pipelineStatus && pipelineStatus !== "completed") {
      lines.push("", `**Pipeline status:** \`${pipelineStatus}\``);
    }
  }
  lines.push(videoLine(videoUrl), "", "_Total Cost: $0.00_");
  return `${lines.join("\n")}\n`;
}

export function formatIssueComment({ context, triage, result, gate, pipelineStatus, videoUrl }) {
  const lines = [MARKERS.issue, "## 🤖 NightShift Issue Analysis", ""];
  if (!triage?.proceed || !result) {
    lines.push(`**Issue #${context.number}:** ${context.title}`, "", triageSection(triage));
  } else {
    lines.push(
      `**Issue #${context.number}:** ${context.title}`,
      "",
      `**Risk:** \`${result.risk}\` · **Patch applied:** \`${Boolean(result.patchApplied)}\` · **Tests:** ${result.testPassed ? "✅ passed" : "❌ failed"} · **Gate:** ${gateLabel(gate)}`,
      "",
      "### Problem",
      result.problemSummary,
      "",
      "### Root Cause",
      result.rootCause,
      "",
      "### Proposed Solution",
      result.proposedSolution,
    );
    if (result.draftPrUrl) {
      lines.push("", `### 📝 Draft PR\n\n[Draft PR #${result.draftPrNumber ?? ""}](${result.draftPrUrl})`);
    }
    if (result.solutionDiff) {
      lines.push("", "### Solution Diff", "", "```diff", truncate(result.solutionDiff, 4000), "```");
    }
    if (result.testOutput) {
      lines.push("", "### Test Output", "", "```text", truncate(result.testOutput, 1500), "```");
    }
    if (pipelineStatus === "aborted_gate_failed") {
      lines.push(
        "",
        "**Status: `aborted_gate_failed`** — the fix did not pass tests or the SonarQube Quality Gate after one retry. The Draft PR was left as draft and is not claimed as ready.",
      );
    }
  }
  lines.push(videoLine(videoUrl), "", "_Total Cost: $0.00_");
  return `${lines.join("\n")}\n`;
}

export async function uploadVideo({
  config,
  github,
  logger,
  filePath,
  assetName,
  fsImpl = fs,
}) {
  let release = await github.getReleaseByTag(RELEASE_TAG);
  if (!release) {
    logger?.info?.(`Creating rolling release '${RELEASE_TAG}'.`);
    release = await github.createRelease({
      tag: RELEASE_TAG,
      name: "NightShift Video Previews",
      body: "Rolling release containing NightShift-generated video overviews.",
      target: "main",
    });
  }
  const assets = (await github.listReleaseAssets(release.id)) || [];
  const existing = assets.find((asset) => asset.name === assetName);
  if (existing) {
    await github.deleteReleaseAsset(existing.id);
  }
  const buffer = await fsImpl.promises.readFile(filePath);
  const uploaded = await github.uploadReleaseAsset(release.id, assetName, buffer, "video/mp4");
  const repo = config.targetRepo || github.repo;
  const url =
    uploaded?.browser_download_url ||
    `https://github.com/${repo}/releases/download/${RELEASE_TAG}/${encodeURIComponent(assetName)}`;
  return { releaseTag: RELEASE_TAG, assetName, url, assetId: uploaded?.id ?? null };
}

export async function upsertComment({ github, logger, number, marker, body }) {
  const comments = (await github.listIssueComments(number)) || [];
  const existing = comments.find((comment) => typeof comment.body === "string" && comment.body.includes(marker));
  if (existing) {
    logger?.info?.(`Updating existing comment ${existing.id} on #${number}.`);
    return github.updateIssueComment(existing.id, body);
  }
  logger?.info?.(`Creating new comment on #${number}.`);
  return github.createIssueComment(number, body);
}

export async function publishPipelineResult({
  config,
  github,
  logger,
  type,
  number,
  context,
  triage,
  result,
  gate,
  pipelineStatus,
  renderVideoImpl = renderVideo,
  fsImpl = fs,
}) {
  const proceeded = Boolean(triage?.proceed && result);
  const storyboard = proceeded ? result.storyboard : buildTriageStoryboard(triage, context);
  const localName = type === "pr" ? "pr-review.mp4" : "issue-fix-overview.mp4";
  const outputPath = path.join(config.paths.reports, localName);
  const assetName = type === "pr" ? `pr-${number}-review.mp4` : `issue-${number}-fix-overview.mp4`;
  const title = type === "pr" ? `PR #${number}: ${context.title}` : `Issue #${number}: ${context.title}`;
  const subtitle = type === "pr" ? "Automated Code Review" : "Issue Analysis & Fix";
  const risk = result?.risk || triage?.risk || "n/a";
  const footer = `Risk: ${risk} · Gate: ${gateLabel(gate)} · Total Cost: $0.00`;

  const video = await renderVideoImpl({
    config,
    logger,
    storyboard,
    title,
    subtitle,
    footer,
    outputPath,
  });

  const uploaded = await uploadVideo({
    config,
    github,
    logger,
    filePath: video.outputPath,
    assetName,
    fsImpl,
  });

  const body =
    type === "pr"
      ? formatPrComment({ context, triage, result, gate, pipelineStatus, videoUrl: uploaded.url })
      : formatIssueComment({ context, triage, result, gate, pipelineStatus, videoUrl: uploaded.url });

  const comment = await upsertComment({
    github,
    logger,
    number,
    marker: type === "pr" ? MARKERS.pr : MARKERS.issue,
    body,
  });

  return {
    videoPath: video.outputPath,
    videoAssetName: uploaded.assetName,
    videoUrl: uploaded.url,
    commentId: comment?.id ?? null,
    commentUrl: comment?.html_url ?? null,
  };
}
