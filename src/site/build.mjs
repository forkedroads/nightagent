import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { listDayDates, loadDay } from "../activity.mjs";
import { runCommand } from "../process.mjs";
import { escapeHtml, parseRunningLog, renderMarkdown } from "./markdown.mjs";

const KIND_META = {
  "pr-review": { label: "PR Review", cls: "blue" },
  "pr-triage": { label: "PR Triage (no review)", cls: "purple" },
  "issue-fix": { label: "Issue Fix Attempt", cls: "green" },
  "issue-escalation": { label: "Escalated to Human", cls: "amber" },
  "issue-refusal": { label: "Refused (no fix)", cls: "red" },
  "night-shift": { label: "Night Shift", cls: "purple" },
};

const SITE_CSS = `
:root { --bg:#070b16; --panel:#0e1526; --panel2:#121c33; --border:#22304f; --text:#e6edf7; --muted:#93a4c3; --accent:#38bdf8; --accent2:#a78bfa; --green:#34d399; --amber:#fbbf24; --red:#f87171; --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; --sans:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
* { box-sizing: border-box; }
body { margin:0; background:radial-gradient(1100px 500px at 15% -10%, #12224a 0%, transparent 55%), var(--bg); color:var(--text); font-family:var(--sans); line-height:1.6; }
a { color:var(--accent); text-decoration:none; } a:hover { text-decoration:underline; }
code { font-family:var(--mono); background:#0a1222; border:1px solid var(--border); border-radius:6px; padding:1px 6px; font-size:.9em; color:#bae6fd; }
pre { background:#060a14; border:1px solid var(--border); border-radius:12px; padding:14px 16px; overflow-x:auto; font-size:13px; color:#cbd5e1; }
pre code { background:none; border:none; padding:0; color:inherit; }
header.top { border-bottom:1px solid var(--border); background:rgba(7,11,22,.9); position:sticky; top:0; z-index:5; backdrop-filter:blur(8px); }
.top-inner { max-width:1180px; margin:0 auto; padding:14px 24px; display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }
.brand { font-weight:800; font-size:18px; color:#fff; } .brand span { color:var(--accent); }
nav.top-nav { display:flex; gap:14px; font-size:14px; } nav.top-nav a { color:var(--muted); padding:6px 10px; border-radius:8px; } nav.top-nav a:hover, nav.top-nav a.active { color:#fff; background:var(--panel2); text-decoration:none; }
main.wrap { max-width:1180px; margin:0 auto; padding:32px 24px 90px; }
.hero { padding-bottom:20px; border-bottom:1px solid var(--border); margin-bottom:26px; }
.kicker { color:var(--accent); font-size:12px; font-weight:700; letter-spacing:.14em; text-transform:uppercase; }
h1 { font-size:34px; line-height:1.15; margin:8px 0 8px; }
h2 { font-size:23px; margin:34px 0 12px; }
h3 { font-size:18px; margin:24px 0 8px; }
.lead { color:#c5d4ee; font-size:16px; max-width:900px; }
.muted { color:var(--muted); } .small { font-size:13px; }
.stats { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:12px; margin:20px 0; }
.stat { background:var(--panel); border:1px solid var(--border); border-radius:14px; padding:14px 16px; }
.stat .v { font-size:26px; font-weight:800; color:#fff; } .stat .l { color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.08em; }
.grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:16px; }
.card { background:var(--panel); border:1px solid var(--border); border-radius:16px; padding:18px; }
.card h3 { margin:0 0 6px; font-size:18px; }
.entry { margin-bottom:16px; }
.entry .head { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-bottom:6px; }
.entry .title { font-size:18px; font-weight:700; margin:0; }
.badge { display:inline-block; padding:2px 10px; border-radius:999px; font-size:11.5px; font-weight:700; letter-spacing:.03em; border:1px solid var(--border); }
.badge.blue { background:#0c2a4d; color:#7dd3fc; border-color:#1e4b7a; }
.badge.green { background:#0b2e24; color:#6ee7b7; border-color:#1b5c47; }
.badge.amber { background:#3a2a07; color:#fcd34d; border-color:#6b4e0e; }
.badge.red { background:#3b1218; color:#fca5a5; border-color:#6e1f2b; }
.badge.purple { background:#251a45; color:#c4b5fd; border-color:#46327d; }
.badge.gray { background:#1b2438; color:#cbd5e1; border-color:#334155; }
.meta { display:flex; flex-wrap:wrap; gap:6px 14px; font-size:13px; color:var(--muted); margin:6px 0; }
.links { display:flex; flex-wrap:wrap; gap:10px; margin-top:8px; font-size:13.5px; }
.links a { border:1px solid var(--border); background:var(--panel2); padding:4px 10px; border-radius:8px; }
.video-box { margin-top:12px; }
video.video { width:100%; max-height:460px; border-radius:12px; border:1px solid var(--border); background:#000; display:block; }
.video-fallback { margin-top:6px; font-size:12.5px; }
.day-list { display:flex; flex-direction:column; gap:10px; }
.day-card { display:flex; align-items:center; justify-content:space-between; gap:12px; background:var(--panel); border:1px solid var(--border); border-radius:14px; padding:14px 18px; flex-wrap:wrap; }
.day-card a.day-link { font-size:17px; font-weight:700; color:#fff; }
.counts { display:flex; flex-wrap:wrap; gap:6px; }
.summary-text { color:#d7e1f3; margin:8px 0 0; }
.log-section { margin-bottom:14px; }
.footer { margin-top:50px; padding-top:16px; border-top:1px solid var(--border); color:var(--muted); font-size:13px; }
.search { width:100%; max-width:420px; padding:10px 12px; border-radius:10px; border:1px solid var(--border); background:var(--panel); color:var(--text); font-size:14px; margin-bottom:16px; }
.hidden { display:none !important; }
@media (max-width:700px) { main.wrap { padding:22px 14px 70px; } h1 { font-size:28px; } }
`;

function kindMeta(kind) {
  return KIND_META[kind] || { label: kind || "Activity", cls: "gray" };
}

function formatTime(timestamp) {
  if (!timestamp) return "";
  try {
    return `${new Date(timestamp).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  } catch {
    return String(timestamp);
  }
}

function layout({ title, active = "home", prefix = "", body, repo = "forkedroads/flask" }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} · NightShift Daily</title>
  <link rel="stylesheet" href="${prefix}assets/site.css" />
</head>
<body>
  <header class="top">
    <div class="top-inner">
      <a class="brand" href="${prefix}index.html">Night<span>Shift</span> Daily</a>
      <nav class="top-nav">
        <a href="${prefix}index.html" class="${active === "home" ? "active" : ""}">Home</a>
        <a href="${prefix}archive.html" class="${active === "archive" ? "active" : ""}">All Days</a>
        <a href="${prefix}videos.html" class="${active === "videos" ? "active" : ""}">Videos</a>
        <a href="${prefix}landing.html">Landing</a>
        <a href="${prefix}nightshift-e2e.html">Walkthrough</a>
        <a href="https://github.com/${escapeHtml(repo)}" target="_blank" rel="noopener">GitHub</a>
      </nav>
    </div>
  </header>
  <main class="wrap">
${body}
    <div class="footer">NightShift Unified · $0 pipeline · videos rendered locally with HyperFrames · <a href="https://github.com/${escapeHtml(repo)}" target="_blank" rel="noopener">${escapeHtml(repo)}</a></div>
  </main>
</body>
</html>
`;
}

function countKinds(entries) {
  const counts = {};
  for (const entry of entries) {
    const kind = entry.kind || "other";
    counts[kind] = (counts[kind] || 0) + 1;
  }
  return counts;
}

function summaryCounts(entries) {
  const counts = {
    prs: 0,
    fixesCompleted: 0,
    fixesFailed: 0,
    escalated: 0,
    refused: 0,
    nightShift: 0,
  };
  for (const entry of entries) {
    if (entry.kind === "pr-review" || entry.kind === "pr-triage") counts.prs += 1;
    else if (entry.kind === "issue-fix") {
      if (entry.status === "aborted_gate_failed") counts.fixesFailed += 1;
      else counts.fixesCompleted += 1;
    } else if (entry.kind === "issue-escalation") counts.escalated += 1;
    else if (entry.kind === "issue-refusal") counts.refused += 1;
    else if (entry.kind === "night-shift") counts.nightShift += 1;
  }
  return counts;
}

function summaryBadges(entries) {
  const counts = summaryCounts(entries);
  const parts = [];
  if (counts.prs > 0) parts.push(`<span class="badge blue">PRs ${counts.prs}</span>`);
  if (counts.fixesCompleted > 0) parts.push(`<span class="badge green">Issue fixes ${counts.fixesCompleted}</span>`);
  if (counts.fixesFailed > 0) parts.push(`<span class="badge red">Fix failed ${counts.fixesFailed}</span>`);
  if (counts.escalated > 0) parts.push(`<span class="badge amber">Escalated ${counts.escalated}</span>`);
  if (counts.refused > 0) parts.push(`<span class="badge red">Refused ${counts.refused}</span>`);
  if (counts.nightShift > 0) parts.push(`<span class="badge purple">Night Shift ${counts.nightShift}</span>`);
  if (parts.length === 0) return `<span class="badge gray">No bot activity</span>`;
  return parts.join(" ");
}

function outcomeInfo(entry) {
  if (entry.kind === "pr-review") return { label: `Reviewed — verdict: ${entry.verdict || "n/a"}`, cls: "blue" };
  if (entry.kind === "pr-triage") return { label: `Triage: ${entry.decision || "n/a"} — no review attempted`, cls: "amber" };
  if (entry.kind === "issue-fix") {
    return entry.status === "aborted_gate_failed"
      ? { label: "Fix attempted — gate failed (Draft PR not ready)", cls: "red" }
      : { label: "Fix attempted — completed (Draft PR)", cls: "green" };
  }
  if (entry.kind === "issue-escalation") return { label: "Escalated to human — no fix attempted", cls: "amber" };
  if (entry.kind === "issue-refusal") return { label: "Refused — no fix attempted", cls: "red" };
  if (entry.kind === "night-shift") return { label: "Shift summary", cls: "purple" };
  return { label: entry.status || "processed", cls: "gray" };
}

function entryBadges(entry) {
  const meta = kindMeta(entry.kind);
  const outcome = outcomeInfo(entry);
  const badges = [
    `<span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span>`,
    `<span class="badge ${outcome.cls}">${escapeHtml(outcome.label)}</span>`,
  ];
  if (entry.risk) badges.push(`<span class="badge gray">risk: ${escapeHtml(entry.risk)}</span>`);
  if (entry.gate?.status) {
    const cls = entry.gate.status === "passed" ? "green" : entry.gate.status === "failed" ? "red" : "gray";
    badges.push(`<span class="badge ${cls}">gate: ${escapeHtml(entry.gate.status)}${entry.gate.gateStatus ? ` (${escapeHtml(entry.gate.gateStatus)})` : ""}</span>`);
  }
  if (entry.findingsCount !== null && entry.findingsCount !== undefined) {
    badges.push(`<span class="badge gray">${Number(entry.findingsCount)} finding(s)</span>`);
  }
  return badges.join(" ");
}

function renderVideoBlock(entry, ctx, prefix) {
  if (!entry.video?.assetName) return "";
  const asset = entry.video.assetName;
  if (!ctx.availableVideos.has(asset)) {
    return entry.video.url
      ? `<div class="video-box"><a class="badge blue" href="${escapeHtml(entry.video.url)}" target="_blank" rel="noopener">Watch video (${escapeHtml(asset)})</a></div>`
      : "";
  }
  const poster = ctx.availablePosters.has(asset) && entry.video.poster ? ` poster="${prefix}${escapeHtml(entry.video.poster)}"` : "";
  return `<div class="video-box">
          <video class="video" controls preload="metadata" playsinline${poster}>
            <source src="${prefix}videos/${encodeURIComponent(asset)}" type="video/mp4" />
            Your browser cannot play this video inline. <a href="${prefix}videos/${encodeURIComponent(asset)}">Download/open ${escapeHtml(asset)}</a>.
          </video>
          <div class="video-fallback muted">${escapeHtml(asset)}</div>
        </div>`;
}

function renderEntryCard(entry, ctx, prefix) {
  const title = entry.url
    ? `<a href="${escapeHtml(entry.url)}" target="_blank" rel="noopener">${escapeHtml(entry.title || entry.id)}</a>`
    : escapeHtml(entry.title || entry.id);
  const links = [];
  if (entry.url) links.push(`<a href="${escapeHtml(entry.url)}" target="_blank" rel="noopener">${entry.kind?.startsWith("pr") ? "Open PR" : "Open Issue"}</a>`);
  if (entry.draftPrUrl) links.push(`<a href="${escapeHtml(entry.draftPrUrl)}" target="_blank" rel="noopener">Draft PR${entry.draftPrNumber ? ` #${entry.draftPrNumber}` : ""}</a>`);
  if (entry.commentUrl) links.push(`<a href="${escapeHtml(entry.commentUrl)}" target="_blank" rel="noopener">Comment</a>`);
  if (entry.report) links.push(`<a href="${prefix}reports/${encodeURIComponent(entry.report)}" target="_blank" rel="noopener">Report</a>`);
  const summary = entry.summary ? `<p class="summary-text">${escapeHtml(entry.summary)}</p>` : "";
  const rootCause = entry.rootCause ? `<p class="summary-text"><strong>Root cause:</strong> ${escapeHtml(entry.rootCause)}</p>` : "";
  const metaBits = [formatTime(entry.timestamp), entry.models ? `models: ${Object.values(entry.models).filter(Boolean).join(", ")}` : "", entry.cost || ""].filter(Boolean);
  return `<article class="card entry" data-kind="${escapeHtml(entry.kind || "")}" data-search="${escapeHtml(`${entry.title || ""} ${entry.kind || ""} ${entry.id || ""}`.toLowerCase())}">
        <div class="head">
          <h3 class="title">${title}</h3>
          ${entryBadges(entry)}
        </div>
        <div class="meta">${metaBits.map((bit) => `<span>${escapeHtml(bit)}</span>`).join("")}</div>
        ${summary}
        ${rootCause}
        ${renderVideoBlock(entry, ctx, prefix)}
        ${links.length ? `<div class="links">${links.join("")}</div>` : ""}
      </article>`;
}

function renderProjectLog(logItems) {
  if (!logItems || logItems.length === 0) return "";
  return logItems
    .map(
      (item) => `<div class="card log-section">
        <h3>${escapeHtml(item.title)}</h3>
        ${renderMarkdown(item.body)}
      </div>`,
    )
    .join("\n");
}

function renderDayPage(day, ctx) {
  const prefix = "../";
  const entries = [...day.entries].sort((a, b) => String(b.timestamp || "").localeCompare(String(a.timestamp || "")));
  const prEntries = entries.filter((entry) => entry.kind === "pr-review" || entry.kind === "pr-triage");
  const fixEntries = entries.filter((entry) => entry.kind === "issue-fix");
  const noFixEntries = entries.filter((entry) => entry.kind === "issue-escalation" || entry.kind === "issue-refusal");
  const nightEntries = entries.filter((entry) => entry.kind === "night-shift");
  const parts = [];
  parts.push(`<div class="hero">
      <div class="kicker">Daily Activity</div>
      <h1>${escapeHtml(day.date)}</h1>
      <div class="counts">${summaryBadges(entries)} ${day.projectLog.length ? `<span class="badge gray">Project updates ${day.projectLog.length}</span>` : ""}</div>
    </div>`);
  parts.push(`<p><a href="../archive.html">← All days</a> · <a href="../index.html">Home</a></p>`);

  if (entries.length === 0) {
    parts.push(`<h2>NightShift Activity</h2><p class="muted">No PR or issue activity recorded for this day.</p>`);
  }
  if (prEntries.length > 0) {
    parts.push(`<h2>Pull Requests (${prEntries.length})</h2>`);
    parts.push(prEntries.map((entry) => renderEntryCard(entry, ctx, prefix)).join("\n"));
  }
  if (fixEntries.length > 0) {
    parts.push(`<h2>Issue Fixes Attempted (${fixEntries.length})</h2>`);
    parts.push(fixEntries.map((entry) => renderEntryCard(entry, ctx, prefix)).join("\n"));
  }
  if (noFixEntries.length > 0) {
    parts.push(`<h2>Issues Escalated or Refused — No Fix Attempted (${noFixEntries.length})</h2>`);
    parts.push(noFixEntries.map((entry) => renderEntryCard(entry, ctx, prefix)).join("\n"));
  }
  if (nightEntries.length > 0) {
    parts.push(`<h2>Night Shift (${nightEntries.length})</h2>`);
    parts.push(nightEntries.map((entry) => renderEntryCard(entry, ctx, prefix)).join("\n"));
  }

  if (day.projectLog.length > 0) {
    parts.push(`<h2>Project Changes</h2>`);
    parts.push(renderProjectLog(day.projectLog));
  }

  if (day.report) {
    parts.push(`<h2>Morning Report (Shift Snapshot)</h2>
      <div class="card log-section">
        <p class="muted">Historical Night Shift snapshot — later PR/issue activity above may supersede these outcomes. <a href="${prefix}reports/${encodeURIComponent(`morning-report-${day.date}.md`)}" target="_blank" rel="noopener">Raw report (${escapeHtml(day.date)}.md)</a></p>
        ${renderMarkdown(day.report)}
      </div>`);
  }

  return layout({
    title: day.date,
    active: "archive",
    prefix,
    repo: ctx.repo,
    body: parts.join("\n"),
  });
}

function renderHome(days, ctx) {
  const allEntries = days.flatMap((day) => day.entries);
  const counts = summaryCounts(allEntries);
  const latestDay = days[0];
  const latestVideos = allEntries.filter((entry) => entry.video?.assetName).slice(0, 4);
  const stats = [
    ["Days tracked", days.length],
    ["Pull requests", counts.prs],
    ["Issue fixes completed", counts.fixesCompleted],
    ["Fix attempts failed", counts.fixesFailed],
    ["Escalated to human", counts.escalated],
    ["Refused (no fix)", counts.refused],
    ["Night shifts", counts.nightShift],
    ["Total cost", "$0.00"],
  ];
  const body = [];
  body.push(`<div class="hero">
      <div class="kicker">GitHub Pages · Daily Activity</div>
      <h1>What NightShift did, day by day</h1>
      <p class="lead">Daily record of automated PR reviews, issue triage, auto-fixes, Draft PRs, Night Shift briefings and project changes — with inline video overviews rendered locally by HyperFrames.</p>
    </div>`);
  body.push(`<div class="stats">${stats.map(([label, value]) => `<div class="stat"><div class="v">${escapeHtml(value)}</div><div class="l">${escapeHtml(label)}</div></div>`).join("")}</div>`);
  if (latestDay) {
    body.push(`<h2>Latest — <a href="days/${latestDay.date}.html">${latestDay.date}</a></h2>`);
    if (latestDay.entries.length > 0) {
      body.push(`<div class="grid">${latestDay.entries.slice(0, 4).map((entry) => renderEntryCard(entry, ctx, "")).join("\n")}</div>`);
    } else {
      body.push(`<p class="muted">No bot activity yet for this day.</p>`);
    }
  }
  if (latestVideos.length > 0) {
    body.push(`<h2>Latest Videos</h2><div class="grid">${latestVideos.map((entry) => renderEntryCard(entry, ctx, "")).join("\n")}</div>`);
  }
  body.push(`<h2>All Days</h2><div class="day-list">`);
  for (const day of days) {
    body.push(`<div class="day-card">
        <a class="day-link" href="days/${day.date}.html">${day.date}</a>
        <div class="counts">${summaryBadges(day.entries)} ${day.projectLog.length ? `<span class="badge gray">Project updates ${day.projectLog.length}</span>` : ""}</div>
      </div>`);
  }
  body.push(`</div>`);
  return layout({ title: "Home", active: "home", prefix: "", repo: ctx.repo, body: body.join("\n") });
}

function renderArchive(days, ctx) {
  const body = [];
  body.push(`<div class="hero"><div class="kicker">Archive</div><h1>All days</h1><p class="lead">Every day ever recorded, newest first.</p></div>`);
  body.push(`<input class="search" id="day-search" type="search" placeholder="Search days by date or entry title…" aria-label="Search days" />`);
  body.push(`<div class="day-list" id="day-list">`);
  for (const day of days) {
    const searchText = `${day.date} ${day.entries.map((entry) => `${entry.title || ""} ${entry.kind || ""}`).join(" ")} ${day.projectLog.map((item) => item.title).join(" ")}`.toLowerCase();
    body.push(`<div class="day-card" data-search="${escapeHtml(searchText)}">
        <a class="day-link" href="days/${day.date}.html">${day.date}</a>
        <div class="counts">${summaryBadges(day.entries)} ${day.projectLog.length ? `<span class="badge gray">Project updates ${day.projectLog.length}</span>` : ""}</div>
      </div>`);
  }
  body.push(`</div>`);
  body.push(`<script>
    const input = document.getElementById("day-search");
    if (input) {
      input.addEventListener("input", () => {
        const q = input.value.trim().toLowerCase();
        document.querySelectorAll("#day-list .day-card").forEach((el) => {
          el.classList.toggle("hidden", q.length > 0 && !el.dataset.search.includes(q));
        });
      });
    }
  </script>`);
  return layout({ title: "All Days", active: "archive", prefix: "", repo: ctx.repo, body: body.join("\n") });
}

function renderVideos(videoEntries, days, ctx) {
  const dateByAsset = new Map();
  for (const day of days) {
    for (const entry of day.entries) {
      if (entry.video?.assetName) dateByAsset.set(entry.video.assetName, day.date);
    }
  }
  const body = [];
  body.push(`<div class="hero"><div class="kicker">Video Gallery</div><h1>All video overviews</h1><p class="lead">Every HyperFrames video generated for PR reviews, issue analyses, fixes and morning briefings.</p></div>`);
  body.push(`<input class="search" id="video-search" type="search" placeholder="Search videos…" aria-label="Search videos" />`);
  body.push(`<div class="grid" id="video-grid">`);
  for (const entry of videoEntries) {
    const date = dateByAsset.get(entry.video?.assetName) || "";
    const searchText = `${entry.title || ""} ${entry.kind || ""} ${date} ${entry.video?.assetName || ""}`.toLowerCase();
    body.push(`<div class="video-card" data-search="${escapeHtml(searchText)}">${renderEntryCard(entry, ctx, "")}</div>`);
  }
  body.push(`</div>`);
  body.push(`<script>
    const input = document.getElementById("video-search");
    if (input) {
      input.addEventListener("input", () => {
        const q = input.value.trim().toLowerCase();
        document.querySelectorAll("#video-grid .video-card").forEach((el) => {
          el.classList.toggle("hidden", q.length > 0 && !el.dataset.search.includes(q));
        });
      });
    }
  </script>`);
  return layout({ title: "Videos", active: "videos", prefix: "", repo: ctx.repo, body: body.join("\n") });
}

async function ensureVideo({ entry, outDir, reportsDir, fetchImpl, fsImpl, runCommandImpl, logger }) {
  const asset = entry.video.assetName;
  const dest = path.join(outDir, "videos", asset);
  let ok = false;
  if (entry.video.url) {
    try {
      const res = await fetchImpl(entry.video.url);
      if (res.ok) {
        const buffer = Buffer.from(await res.arrayBuffer());
        fsImpl.writeFileSync(dest, buffer);
        ok = true;
      } else {
        logger?.warn?.(`Video download failed (${res.status}) for ${asset}`);
      }
    } catch (err) {
      logger?.warn?.(`Video download failed for ${asset}: ${err.message}`);
    }
  }
  if (!ok && entry.video.localName) {
    const candidate = path.join(reportsDir, entry.video.localName);
    if (fsImpl.existsSync(candidate)) {
      fsImpl.copyFileSync(candidate, dest);
      ok = true;
    }
  }
  if (!ok) return { video: false, poster: false };
  let poster = false;
  try {
    const posterName = asset.replace(/\.mp4$/i, ".jpg");
    const posterPath = path.join(outDir, "media", posterName);
    const result = await runCommandImpl("ffmpeg", ["-y", "-ss", "0.5", "-i", dest, "-frames:v", "1", "-q:v", "2", posterPath], {
      timeoutMs: 60000,
    });
    poster = result.code === 0 && fsImpl.existsSync(posterPath);
  } catch {
    poster = false;
  }
  return { video: true, poster };
}

export async function buildSite({
  activityDir = "activity",
  outDir = "_site",
  reportsDir = "reports",
  runningLogPath = "RUNNING_LOG.md",
  docsDir,
  repo = "forkedroads/flask",
  fetchImpl = fetch,
  fsImpl = fs,
  runCommandImpl = runCommand,
  logger = console,
  downloadVideos = true,
} = {}) {
  const activityDates = listDayDates(activityDir);
  const activityByDate = new Map(activityDates.map((date) => [date, loadDay(activityDir, date)]));
  const logMap = fsImpl.existsSync(runningLogPath)
    ? parseRunningLog(fsImpl.readFileSync(runningLogPath, "utf8"))
    : new Map();
  const reportMap = new Map();
  if (fsImpl.existsSync(reportsDir)) {
    for (const name of fsImpl.readdirSync(reportsDir)) {
      const match = name.match(/^morning-report-(\d{4}-\d{2}-\d{2})\.md$/);
      if (match) reportMap.set(match[1], fsImpl.readFileSync(path.join(reportsDir, name), "utf8"));
    }
  }
  const allDates = [...new Set([...activityByDate.keys(), ...logMap.keys(), ...reportMap.keys()])].sort().reverse();
  const days = allDates.map((date) => ({
    date,
    entries: activityByDate.get(date)?.entries || [],
    projectLog: logMap.get(date) || [],
    report: reportMap.get(date) || null,
  }));

  fsImpl.mkdirSync(outDir, { recursive: true });
  for (const sub of ["days", "videos", "media", "assets", "data", "data/days", "reports"]) {
    fsImpl.mkdirSync(path.join(outDir, sub), { recursive: true });
  }
  fsImpl.writeFileSync(path.join(outDir, "assets", "site.css"), SITE_CSS);

  const videoEntries = [];
  const seenAssets = new Set();
  for (const day of days) {
    for (const entry of day.entries) {
      if (entry.video?.assetName && !seenAssets.has(entry.video.assetName)) {
        seenAssets.add(entry.video.assetName);
        videoEntries.push(entry);
      }
    }
  }

  const availableVideos = new Set();
  const availablePosters = new Set();
  if (downloadVideos) {
    for (const entry of videoEntries) {
      const result = await ensureVideo({ entry, outDir, reportsDir, fetchImpl, fsImpl, runCommandImpl, logger });
      if (result.video) availableVideos.add(entry.video.assetName);
      if (result.poster) availablePosters.add(entry.video.assetName);
    }
  }

  const ctx = { days, availableVideos, availablePosters, repo };
  for (const day of days) {
    fsImpl.writeFileSync(path.join(outDir, "days", `${day.date}.html`), renderDayPage(day, ctx));
    fsImpl.writeFileSync(
      path.join(outDir, "data", "days", `${day.date}.json`),
      `${JSON.stringify({ date: day.date, entries: day.entries }, null, 2)}\n`,
    );
  }
  fsImpl.writeFileSync(path.join(outDir, "index.html"), renderHome(days, ctx));
  fsImpl.writeFileSync(path.join(outDir, "archive.html"), renderArchive(days, ctx));
  fsImpl.writeFileSync(path.join(outDir, "videos.html"), renderVideos(videoEntries, days, ctx));
  fsImpl.writeFileSync(
    path.join(outDir, "data", "index.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        days: days.map((day) => ({ date: day.date, count: day.entries.length, counts: countKinds(day.entries) })),
      },
      null,
      2,
    )}\n`,
  );
  for (const [date, report] of reportMap) {
    fsImpl.writeFileSync(path.join(outDir, "reports", `morning-report-${date}.md`), report);
  }

  const staticDocsDir =
    docsDir || (fsImpl.existsSync("nightshift-docs") ? "nightshift-docs" : fsImpl.existsSync("docs") ? "docs" : null);
  const copiedDocs = [];
  if (staticDocsDir) {
    const landingSource = path.join(staticDocsDir, "index.html");
    if (fsImpl.existsSync(landingSource)) {
      fsImpl.copyFileSync(landingSource, path.join(outDir, "landing.html"));
      copiedDocs.push("landing.html");
    }
    const walkthroughSource = path.join(staticDocsDir, "nightshift-e2e.html");
    if (fsImpl.existsSync(walkthroughSource)) {
      fsImpl.copyFileSync(walkthroughSource, path.join(outDir, "nightshift-e2e.html"));
      copiedDocs.push("nightshift-e2e.html");
    }
  }

  return {
    outDir,
    dates: days.map((day) => day.date),
    videos: [...availableVideos],
    posters: [...availablePosters],
    docs: copiedDocs,
  };
}

function parseCliArgs(argv) {
  const args = { activityDir: "activity", outDir: "_site", reportsDir: "reports", runningLogPath: "RUNNING_LOG.md" };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--out") args.outDir = argv[++i];
    else if (flag === "--activity-dir") args.activityDir = argv[++i];
    else if (flag === "--reports-dir") args.reportsDir = argv[++i];
    else if (flag === "--running-log") args.runningLogPath = argv[++i];
    else if (flag === "--no-videos") args.downloadVideos = false;
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseCliArgs(process.argv.slice(2));
  buildSite(args).then(
    (result) => {
      console.log(`Built site in ${result.outDir}: ${result.dates.length} day(s), ${result.videos.length} video(s).`);
    },
    (err) => {
      console.error(err?.stack || String(err));
      process.exitCode = 1;
    },
  );
}
