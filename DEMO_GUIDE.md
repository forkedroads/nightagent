# Demo Guide: Mirroring `pallets/flask` PRs & Issues + Daily Activity Site

This guide explains how to run and stage the NightShift Unified demo on your personal fork (`forkedroads/flask`) without touching upstream `pallets/flask`.

---

## Overview: Demo setup (how fresh PRs & issues keep arriving)

The demo runs on the public fork **`forkedroads/flask`**; upstream `pallets/flask` is read-only. A small scheduled job periodically injects fresh demo inputs (PRs/issues) into the fork. Each new item automatically triggers the existing review/fix workflow, which posts a comment + video and adds an entry to the daily activity site.

```mermaid
flowchart TD
    POOL["Upstream pool<br/>real pallets/flask PRs + curated demo issues"] --> QUEUE["mirror-queue.json<br/>ordered queue: 8 PRs + 18 issues<br/>ends 2026-12-28"]
    QUEUE --> JOB["mirror-drip.yml<br/>GitHub Actions: 06:00 PR, 12:00 & 18:00 issues UTC<br/>+ manual Run workflow"]
    JOB --> PICK["mirror_next.mjs<br/>pick next unmirrored item of the kind<br/>(skip markers/branches already on fork)"]
    PICK -->|"PR item"| PR["Create branch demo-pr-N + PR on fork"]
    PICK -->|"Issue item"| ISSUE["Create issue on fork<br/>label: explain"]
    PR --> TRIGGER["Dispatch pipeline workflow"]
    ISSUE --> TRIGGER
    TRIGGER --> RESULT["Review/fix runs →<br/>comment + video on PR/issue"]
    RESULT --> SITE["Daily activity site entry<br/>forkedroads.github.io/flask"]
```

**Setup in short:**
- **Queue:** `mirror-queue.json` — 8 real closed upstream PRs (diffs apply cleanly to fork `main`, no workflow-file changes) + 18 synthetic Flask issues covering docs fixes, bug fixes, escalations, refusals and slop; `endDate` Dec 28.
- **Daily job:** `mirror-drip.yml` in the fork's Actions runs 06:00 UTC (PR), 12:00 UTC (issue), 18:00 UTC (issue), and has a manual **Run workflow** button (`kind=auto|pr|issue`, `count`).
- **Selection/dedupe:** `mirror_next.mjs` walks the queue top-down, skips anything already mirrored (hidden `<!-- nightshift-mirror: id -->` marker or `demo-pr-N` branch), and stops cleanly after Dec 28 or when the queue runs out.
- **Creation + trigger:** PRs are created by applying the upstream diff onto a `demo-pr-N` branch; issues are created with label `explain`; the script then fires `repository_dispatch` (`mirror-pr` / `mirror-issue`) so the existing `pr-review-video.yml` / `issue-fix-video.yml` run.
- **On-demand for demo:** Actions → **Mirror Drip (Dec 20-28)** → Run workflow to inject one fresh PR/issue immediately; results appear as a comment/video and a new daily-site entry.
- **Labels:** mirrored issues use `explain` (issue-fix workflow); Night Shift scans `nightshift` so it doesn't double-process.
- **Real vs synthetic:** PR #1, the drip PRs and issue #2 are real upstream; issues #3/#4/#8/#9 and the remaining queue issues are authored demo scenarios. Writes only go to the fork; Draft PRs never auto-merge.

---

## For reviewers: what to do

You do **not** need any secrets or local setup to review the submission — everything is observable on public GitHub/Pages. A ~10–15 minute review path:

1. **Inspect the implementation** in `forkedroads/flask`:
   - `src/shift.mjs` (5-step orchestrator), `src/triage.mjs`, `src/llm/`, `src/providers/`, `src/gatekeeper.mjs`, `src/video/hyperframes.mjs`, `src/publishers/github.mjs`, `src/activity.mjs`, `src/site/`
   - `src/omega/night-shift-team.mjs` (Omega agent team: triage → fixer/Tirion → verifier/SonarQube → reporter), `nightshift.config.json`, `contracts/schemas.mjs`, `mirror-queue.json`, `.github/workflows/*.yml`, `tests/` (55 tests)
2. **Review the live artifacts:**
   - **PR review:** open https://github.com/forkedroads/flask/pull/1 → bot comment (verdict/risk/gate/findings), inline video link, green `pr-review-video` + SonarCloud checks.
   - **Issue auto-fix:** open issue #4 → comment with problem/root cause/solution/test output/Draft PR #5 + video; also #2 → #6, #3 → #7, #9 → #10. Confirm Draft PR diffs are clean and never merged.
   - **Escalation / refusal:** open issue #8 → `escalate_human` comment + concise video, no Draft PR; check `2026-12-21` day page.
   - **Daily activity site:** https://forkedroads.github.io/flask/ → home stats, day pages (Pull Requests / Issue Fixes Attempted / Issues Escalated or Refused / Night Shift / Project Changes / Morning Report), archive search, video gallery; verify videos play inline in the browser without downloading.
3. **Check Actions evidence:**
   - Actions tab on `forkedroads/flask` → `pr-review-video.yml`, `issue-fix-video.yml`, `night-shift-cron.yml`, `mirror-drip.yml`, `pages.yml`; inspect step logs for model fallback/repair behavior, gate polling, HyperFrames lint/check/render.
   - Repo files: `runs/night-shift.log`, `checkpoints/`, `reports/morning-report-*.md`, `activity/YYYY-MM-DD.json`, `RUNNING_LOG.md`, `DEMO_GUIDE.md`, `docs/nightshift-e2e.html` (open in browser for full flow diagram).
4. **Optional live trigger (requires write access to the fork, e.g. organizer/maintainer):**
   - Actions → **Mirror Drip (Dec 20-28)** → **Run workflow** (`kind=pr|issue|auto`, `count=1`) to inject a fresh item; watch the dispatched pipeline run and new site entry.
   - Or comment `/review-video` on a PR / `/explain-video` on an issue.
   - Or trigger **Night Shift Scheduled Tick** with `generate_report=true`.
5. **Optional local verification (if you clone with your own credentials):**
   ```bash
   npm install && npm test        # 38 tests
   node src/site/build.mjs --out _site
   PAUSE_FOR_DRILL=1 LLM_BACKEND=openrouter node --env-file=.env \
     src/shift.mjs run-once --type pr --number 1 --run-id drill
   node --env-file=.env src/shift.mjs resume drill
   ```
   Requires your own `.env` with `TARGET_REPO=forkedroads/flask` (or your fork), `GITHUB_TOKEN`, `OPENROUTER_API_KEY`, `SONAR_TOKEN`, `SONAR_ORG`, `SONAR_PROJECT_KEY`.

**Rules we follow (and reviewers can verify):**
- No writes to `pallets/flask`; mirror scripts and `src/config.mjs` hard-abort on `pallets/*`.
- No secrets in repo/site/comments/videos; `.env` and `keys/` are gitignored; only secret names appear in workflow YAML.
- Total model cost: **$0.00** on OpenRouter `:free` tier; HyperFrames renders locally with FFmpeg (never cloud render).
- Untrusted PR/issue text is treated as data (`<untrusted_item>` wrapping; prompt-injection instructions ignored).
- Failure honesty: `aborted_gate_failed`, `skipped_no_analysis`, `escalate_human` and `skipped_budget` are surfaced in comments/site/reports, not hidden.
- Morning reports are historical shift snapshots; current outcomes are always shown in the activity sections above them.

---

## 1. Live demo assets already in place

| Asset | Link |
| --- | --- |
| **Daily activity site (fork)** | https://forkedroads.github.io/flask/ |
| **Landing page (project repo)** | https://forkedroads.github.io/nightagent/ |
| **End-to-end walkthrough** | https://forkedroads.github.io/nightagent/nightshift-e2e.html |
| Fork | https://github.com/forkedroads/flask |
| PR review (green checks, comment + video) | https://github.com/forkedroads/flask/pull/1 |
| Issue auto-fix → Draft PR #5 | https://github.com/forkedroads/flask/issues/4 → https://github.com/forkedroads/flask/pull/5 |
| Issue auto-fix (docs) → Draft PR #6 | https://github.com/forkedroads/flask/issues/2 → https://github.com/forkedroads/flask/pull/6 |
| Issue auto-fix (docstrings) → Draft PR #7 | https://github.com/forkedroads/flask/issues/3 → https://github.com/forkedroads/flask/pull/7 |
| Issue auto-fix (docs, drip-created) → Draft PR #10 | https://github.com/forkedroads/flask/issues/9 → https://github.com/forkedroads/flask/pull/10 |
| Issue escalation (no fix attempted) | https://github.com/forkedroads/flask/issues/8 |
| Video release | https://github.com/forkedroads/flask/releases/tag/video-previews |
| Visual end-to-end walkthrough | `docs/nightshift-e2e.html` |
| Running log | `RUNNING_LOG.md` |

The daily site currently has day pages for `2026-12-19` (project changes), `2026-12-20` (PR review #1, issue fixes #2/#3/#4, night shift), and `2026-12-21` (issue fix #9, escalation #8). Every day page separates **Pull Requests**, **Issue Fixes Attempted**, **Issues Escalated or Refused — No Fix Attempted**, **Night Shift**, **Project Changes**, and the **Morning Report (Shift Snapshot)**, with inline playable videos.

---

## 2. Pre-demo checklist

1. **Fork settings**
   - Settings → Features → **Issues** enabled.
   - Settings → Actions → General → Workflow permissions → **Allow GitHub Actions to create and approve pull requests** enabled.
   - Settings → Pages → Build and deployment → **Source = GitHub Actions**.
2. **Secrets present on the fork:** `OPENROUTER_API_KEY`, `SONAR_TOKEN`, `SONAR_ORG`, `SONAR_PROJECT_KEY`.
3. **Workflows active on fork `main`:** `pr-review-video.yml`, `issue-fix-video.yml`, `night-shift-cron.yml`, `mirror-drip.yml`, `pages.yml`.
4. **OpenRouter quota:** check `free_model_daily_requests` via `GET https://openrouter.ai/api/v1/key`; the drip needs ~10–15 model calls/day. Free models can be rate-limited upstream; fallback chains handle it.
5. **Queue reserve:** `mirror-queue.json` should still contain unmirrored items for demo day. See §3.
6. **Night Shift cron:** scans `shift.scanLabels = ["nightshift"]`; mirrored issues use label `explain` so they are not double-processed. Night Shift cron runs every 45 min and commits `checkpoints/ runs/ reports/` to fork `main`; if you want a quiet repo before the demo you can disable `night-shift-cron.yml` in the Actions tab (re-enable for the Night Shift segment).
7. **Pull before pushing anything locally:** the fork's `main` gets cron commits, so run `git pull --rebase origin main` first.

---

## 3. Mirror Drip Queue (Dec 20–28)

Upstream `pallets/flask` has very few open items, so a curated drip keeps fresh inputs flowing through the demo dates.

### How it works
- **`mirror-queue.json`** (fork root): ordered list of
  - **8 real upstream closed PRs** whose diffs apply cleanly to fork `main` and do not touch `.github/workflows/*` (PRs #6153, #6145, #6159, #6117, #6147, #6162, #6142, #6144)
  - **18 synthetic Flask demo issues** covering docs fixes, small bugs, escalations (`escalate_human`), out-of-scope requests (`wontfix_out_of_scope`) and slop (`quarantine_slop`)
  - `endDate: "2026-12-28"` — after that UTC date the script exits cleanly.
- **`scripts/mirror_next.mjs`** picks the **first unmirrored item of the requested kind**:
  - dedupe by hidden marker `<!-- nightshift-mirror: <id> -->` in existing fork issues/PRs and by PR branch `demo-pr-<N>`
  - **PR:** fetch upstream PR diff via API → checkout `demo-pr-<N>` from `origin/main` → `git apply --index` (rejects workflow-file diffs) → commit → push branch → create PR with marker
  - **Issue:** create on fork with label `explain` + marker (synthetic or mirrored upstream)
  - then POST `/repos/fork/dispatches` with `mirror-pr` / `mirror-issue` and `client_payload.number` (needed because items created with `GITHUB_TOKEN` don't fire events directly; `pr-review-video.yml` and `issue-fix-video.yml` accept these `repository_dispatch` events).
- **`.github/workflows/mirror-drip.yml`** runs **in GitHub Actions on the fork**:
  - `schedule: "0 6,12,18 * * *"` UTC → 06:00 mirrors 1 PR, 12:00 mirrors 1 issue, 18:00 mirrors 1 issue (daily mix: 1 PR + 2 issues when available)
  - `workflow_dispatch`: Actions → **Mirror Drip (Dec 20-28)** → **Run workflow** with `kind=auto|pr|issue`, `count=1` (or more) for on-demand injection
  - Actions page: https://github.com/forkedroads/flask/actions/workflows/mirror-drip.yml
  - Uses built-in `GITHUB_TOKEN` (contents/issues/pull-requests write); no extra PAT needed.
- Queue order is deterministic: PRs are consumed top-down; issues are consumed top-down. Manual runs consume from the same queue, so they shorten the reserve.
- **Daily morning briefing:** `night-shift-cron.yml` also runs at `0 1 * * *` UTC and generates the previous day's briefing from `activity/YYYY-MM-DD.json` (`reports/morning-report-<date>.md` + `morning-briefing-<date>.mp4`), adding it to that day's Night Shift section and Morning Report snapshot. Runs through `2026-12-28` (`BRIEFING_END_DATE`).

### Manual demo injection options

```bash
# 1) Best for live demo: Actions → "Mirror Drip (Dec 20-28)" → Run workflow
#    kind = pr | issue | auto, count = 1

# 2) Local dry run (no changes)
node scripts/mirror_next.mjs --kind pr --count 1 --dry-run

# 3) Direct mirror scripts (classic path)
bash scripts/mirror_pr.sh forkedroads <PR_NUMBER> "<Original PR Title>"
GITHUB_TOKEN=$(gh auth token) python3 scripts/mirror_issue.py \
  --repo forkedroads/flask --upstream-issue <ISSUE_NUMBER> --label explain

# 4) Create a custom synthetic issue (triggers issue-fix workflow via explain label)
gh issue create --repo forkedroads/flask --label explain \
  --title "Config.from_file(silent=True) does not ignore ENOTDIR ..." \
  --body "..."
```

### Re-trigger an existing item
- **PR review:** comment `/review-video` on the PR (runs `pr-review-video.yml` from `main`, upserts the marked bot comment and replaces the video asset). Note: `issue_comment` runs don't update the PR head commit's check; push an empty commit to the PR branch if you need the check green.
- **Issue explain/fix:** comment `/explain-video` on the issue.
- **Night Shift report:** Actions → **Night Shift Scheduled Tick** → Run workflow with `generate_report=true`.

---

## 4. Under-3-minute demo pacing

### 0:00–0:25 — Payoff first
- Open PR #1: show the marked bot review comment (verdict/risk/gate/findings), the inline video link, and green `pr-review-video` + SonarCloud checks.
- Open the daily site https://forkedroads.github.io/flask/ → day `2026-12-20`: show **Pull Requests**, **Issue Fixes Attempted** (Draft PR #5/#6/#7), and the inline `pr-1-review.mp4` player.
- Open issue #4 or #2: show the explain/fix comment, Draft PR link, and inline video.

### 0:25–1:05 — Same 5-step pipeline, two modes
- Show `.github/workflows/pr-review-video.yml` (`AGENT_PROVIDER=opencode`, `LLM_BACKEND=openrouter`), `issue-fix-video.yml` (`omega-issue` → Omega team + Tirion) and `night-shift-cron.yml` (`omega-night-shift --tick` → Omega team + Tirion; `morning-briefing` at 01:00 UTC).
- Point at `src/omega/night-shift-team.mjs` (`defineWorkflow` + `AgentWorkflowRunner` + `OmegaRuntime`, agents `triage-agent`, `fixer-agent`, `verifier-agent`, `reporter-agent`), `nightshift.config.json` (Tirion model order + pacing), and `runs/omega-night-shift.log`.
- Show the day page's clear outcome separation: fix attempted (Draft PR) vs escalated to human — no fix attempted.

### 1:05–2:00 — Pull-the-plug crash recovery (local)
```bash
node --env-file=.env scripts/pull-the-plug-drill.mjs --number <N>
# starts the Omega workflow, kills it with SIGKILL during fix,
# then resumes in a fresh process from checkpoints/omega-drill-checkpoint.json
```
Zoom into the `killed during fix; saved checkpoint ... completed=[input, scan, collect, triage, route]` line and the resume log: completed steps are not repeated. Legacy pipeline drill remains available:
```bash
PAUSE_FOR_DRILL=1 LLM_BACKEND=openrouter node --env-file=.env \
  src/shift.mjs run-once --type pr --number 1 --run-id drill
node --env-file=.env src/shift.mjs resume drill
```

### 2:00–2:45 — Unattended Night Shift + honest morning report
- Show `runs/night-shift.log` (timestamped ticks), `checkpoints/night-shift-state.json` (1 item/tick, fixes-only budget), and `reports/morning-report-2026-12-20.md` with separate **Pull Requests** and **Issues** sections and explicit outcomes.
- Show the **Morning Report (Shift Snapshot)** section and inline `morning-briefing-2026-12-20.mp4` on the day page; highlight an escalated/refused item (e.g. issue #8 on `2026-12-21`) and close on **Total Cost: $0.00**.
- Mention the drip queue: Actions → **Mirror Drip (Dec 20-28)** → Run workflow to inject one fresh item on demand.

### Optional live injection during the demo
1. Actions → **Mirror Drip (Dec 20-28)** → Run workflow → `kind=issue`, `count=1` (or `kind=pr`).
2. Watch it create a new issue/PR with `<!-- nightshift-mirror: ... -->` marker, dispatch the pipeline, and post the comment/video.
3. Refresh the daily site: a new entry appears on today's day page (Pages rebuilds automatically via `repository_dispatch`).

---

## 5. What gets generated / where to look

| Artifact | Location |
| --- | --- |
| PR/issue comments | Marked `<!-- nightshift:pr-review -->` / `<!-- nightshift:issue-fix -->`; re-runs PATCH the same comment |
| Video assets | Release `video-previews`: `pr-<N>-review.mp4`, `issue-<N>-fix-overview.mp4`, `morning-briefing-<date>.mp4` |
| Daily activity data | `activity/YYYY-MM-DD.json` (upsert per day) + `activity/index.json` |
| Daily site | https://forkedroads.github.io/flask/ (home, `days/<date>.html`, `archive.html`, `videos.html`; inline `video/mp4` + poster JPGs) |
| Reports | `reports/morning-report-<date>.md`, `reports/morning-briefing-<date>.mp4` |
| Checkpoints/logs | `checkpoints/<run-id>.json`, `checkpoints/night-shift-state.json`, `runs/night-shift.log` |
| Draft PRs | `nightshift/issue-<N>` branches, `draft: true` (never auto-merged) |

---

## 6. Troubleshooting

- **Mirror Drip run stays queued:** GitHub-hosted runner scheduling delay; wait or re-run. Use `workflow_dispatch` for demo timing.
- **PR mirror fails `git apply`:** queue items are pre-verified with `git apply --check` against fork `main`; if fork `main` changes Flask files in a way that breaks a later diff, drop/replace that item in `mirror-queue.json`.
- **PR mirror fails workflow-file push:** built-in `GITHUB_TOKEN` cannot push `.github/workflows/*`; keep queue PRs free of workflow diffs (script rejects them explicitly).
- **OpenRouter 429/402/404/timeout/empty content:** logs `[FALLBACK] <model> -> <next>` and tries next model in hierarchy; if all fail the run fails honestly. Check daily quota with `/api/v1/key`.
- **Sonar `NONE`:** gatekeeper treats it as `skipped_no_analysis` unless `sonar.required=true`; PR gate normally returns `OK`/`ERROR` once Automatic Analysis runs.
- **Night Shift cron push rejected:** workflow now runs `git pull --rebase origin main` before push; locally always pull/rebase first.
- **Site not updating immediately:** Pages rebuild takes ~30–60s after `repository_dispatch`/push; check Actions → **Deploy Daily Activity Site**.
- **Night Shift double-processing:** resolved — `explain` triggers `issue-fix-video.yml`; Night Shift scans `nightshift` only.
- **Never target `pallets/*`:** mirror scripts and `src/config.mjs` abort on upstream `pallets/` targets. Only fork writes happen.
