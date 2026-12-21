import fs from "node:fs";
import path from "node:path";
import { buildReportStoryboard, renderVideo } from "./video/hyperframes.mjs";

export function stateFromActivityDay(day, { date, maxFixesPerShift = null } = {}) {
  const entries = Array.isArray(day?.entries) ? day.entries : [];
  const processed = [];
  for (const entry of entries) {
    if (!entry || entry.kind === "night-shift") continue;
    const videoUrl = entry.video?.url || entry.videoUrl || null;
    if (entry.kind === "pr-review" || entry.kind === "pr-triage") {
      processed.push({
        type: "pr",
        number: entry.number,
        title: entry.title,
        status: entry.status || "completed",
        decision: entry.decision || (entry.kind === "pr-review" ? "proceed" : undefined),
        verdict: entry.verdict || null,
        risk: entry.risk || null,
        draftPrUrl: entry.draftPrUrl || null,
        videoUrl,
        commentUrl: entry.commentUrl || null,
      });
    } else if (entry.kind === "issue-fix" || entry.kind === "issue-escalation" || entry.kind === "issue-refusal") {
      processed.push({
        type: "issue",
        number: entry.number,
        title: entry.title,
        status: entry.status || "completed",
        decision:
          entry.decision ||
          (entry.kind === "issue-escalation"
            ? "escalate_human"
            : entry.kind === "issue-refusal"
              ? "wontfix_out_of_scope"
              : "proceed"),
        risk: entry.risk || null,
        draftPrUrl: entry.draftPrUrl || null,
        videoUrl,
        commentUrl: entry.commentUrl || null,
      });
    }
  }
  return {
    shiftId: `day-summary-${date}`,
    startedAt: `${date}T00:00:00.000Z`,
    date,
    fixesUsed: processed.filter((item) => item.type === "issue" && item.decision === "proceed").length,
    maxFixesPerShift,
    processed,
  };
}

function issueOutcome(item) {
  if (item.decision === "escalate_human") return "Escalated to human — no fix attempted";
  if (item.decision && item.decision !== "proceed") return `Refused (${item.decision}) — no fix attempted`;
  if (item.status === "skipped_budget") return "Skipped — fix budget exhausted (no fix attempted)";
  if (item.status === "aborted_gate_failed") return "Fix attempted — gate failed (Draft PR not ready)";
  if (item.decision === "proceed" && item.status === "completed") {
    return item.draftPrUrl ? "Fix attempted — completed (Draft PR)" : "Fix attempted — completed";
  }
  return item.status || "processed";
}

function prOutcome(item) {
  if (item.verdict) return `Reviewed — verdict: ${item.verdict}`;
  if (item.decision && item.decision !== "proceed") return `Triage: ${item.decision} — no review attempted`;
  return item.status || "processed";
}

function linksFor(item) {
  const links = [];
  if (item.draftPrUrl) links.push(`[Draft PR](${item.draftPrUrl})`);
  if (item.videoUrl) links.push(`[Video](${item.videoUrl})`);
  if (item.commentUrl) links.push(`[Comment](${item.commentUrl})`);
  return links.join(" · ") || "—";
}

function safeTitle(item) {
  return String(item.title || "").replaceAll("|", "\\|").slice(0, 80);
}

export function buildMorningReportMarkdown(state) {
  const processed = state.processed || [];
  const prs = processed.filter((item) => item.type === "pr");
  const issues = processed.filter((item) => item.type !== "pr");
  const fixesCompleted = issues.filter((item) => item.decision === "proceed" && item.status === "completed");
  const fixesFailed = issues.filter((item) => item.decision === "proceed" && item.status === "aborted_gate_failed");
  const escalated = issues.filter((item) => item.decision === "escalate_human");
  const refused = issues.filter(
    (item) =>
      (item.decision && item.decision !== "proceed" && item.decision !== "escalate_human") ||
      item.status === "skipped_budget",
  );

  const lines = [
    "# Night Shift Morning Report",
    "",
    "_Snapshot of this Night Shift window; later PR/issue runs may supersede these outcomes._",
    "",
    `- **Shift:** ${state.shiftId || "night-shift"}`,
    `- **Started:** ${state.startedAt || "n/a"}`,
    `- **Items processed:** ${processed.length}`,
    `- **Fixes used:** ${state.fixesUsed ?? 0}${state.maxFixesPerShift !== null && state.maxFixesPerShift !== undefined ? ` / ${state.maxFixesPerShift}` : ""}`,
    "",
    "## Summary",
    "",
    `- **Pull requests reviewed:** ${prs.length}`,
    `- **Issue fixes completed:** ${fixesCompleted.length}`,
    `- **Issue fix attempts that failed the gate:** ${fixesFailed.length}`,
    `- **Issues escalated to human (no fix attempted):** ${escalated.length}`,
    `- **Issues refused/skipped (no fix attempted):** ${refused.length}`,
    "",
    "## Pull Requests",
    "",
  ];

  if (prs.length === 0) {
    lines.push("No pull requests were processed during this shift.");
  } else {
    lines.push("| PR | Title | Review outcome | Links |", "| --- | --- | --- | --- |");
    for (const item of prs) {
      lines.push(`| #${item.number} | ${safeTitle(item)} | ${prOutcome(item)} | ${linksFor(item)} |`);
    }
  }

  lines.push("", "## Issues", "");
  if (issues.length === 0) {
    lines.push("No issues were processed during this shift.");
  } else {
    lines.push("| Issue | Title | Outcome | Links |", "| --- | --- | --- | --- |");
    for (const item of issues) {
      lines.push(`| #${item.number} | ${safeTitle(item)} | ${issueOutcome(item)} | ${linksFor(item)} |`);
    }
  }

  lines.push("", "## Refused or Escalated (Honest Report)", "");
  const honestItems = [...escalated, ...refused, ...fixesFailed];
  if (honestItems.length === 0) {
    lines.push("No items were escalated, refused, or failed the gate.");
  } else {
    for (const item of honestItems) {
      lines.push(`- **#${item.number} ${item.title || ""}** — ${issueOutcome(item)}`);
    }
  }

  lines.push(
    "",
    "## Cost",
    "",
    "**Total Cost: $0.00** — all models ran on the OpenRouter `:free` tier and videos rendered locally with HyperFrames.",
    "",
  );
  return lines.join("\n");
}

export async function generateMorningReport({
  config,
  logger,
  state,
  date = new Date().toISOString().slice(0, 10),
  renderVideoImpl = renderVideo,
  fsImpl = fs,
}) {
  const reportsDir = config.paths.reports;
  await fsImpl.promises.mkdir(reportsDir, { recursive: true });
  const reportPath = path.join(reportsDir, `morning-report-${date}.md`);
  await fsImpl.promises.writeFile(reportPath, buildMorningReportMarkdown(state), "utf8");

  const videoPath = path.join(reportsDir, `morning-briefing-${date}.mp4`);
  const storyboard = buildReportStoryboard(state);
  const video = await renderVideoImpl({
    config,
    logger,
    storyboard,
    title: "NightShift Morning Briefing",
    subtitle: `${state.shiftId || "Night Shift"} · ${state.processed?.length || 0} item(s)`,
    footer: "Total Cost: $0.00",
    outputPath: videoPath,
  });
  return { reportPath, videoPath: video.outputPath };
}
