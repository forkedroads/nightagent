# NightShift Unified — Running Log

> Purpose: a chronological record of major decisions, changes, fixes, and verified demo milestones.
> **Convention:** append new entries at the top under **Log** with the date, what changed, files touched, and how it was verified. Keep the **Current Status** section updated to reflect the latest state.

---

## Current Status (as of 2026-12-21)

- **Codebase:** `/Users/forkedroads/development/workspace/nightagent` (source of truth)
- **Fork clone:** `/Users/forkedroads/development/workspace/flask` (`origin` = `forkedroads/flask`, `upstream` = `pallets/flask`, read-only)
- **Fork:** https://github.com/forkedroads/flask
- **Tests:** `npm test` → 56/56 passing (`tests/pipeline.test.mjs` + `tests/site.test.mjs` + `tests/mirror.test.mjs`); `npm run test:coverage` → `coverage/lcov.info`
- **Hackathon compliance:** WeMakeDevs Night Shift rules mapped in [`HACKATHON.md`](HACKATHON.md); MIT `LICENSE`; SonarQube Cloud project `forkedroads_nightagent` (https://sonarcloud.io/dashboard?id=forkedroads_nightagent) gate **OK** on `main`, 0 open issues, new-code coverage 83.8%; scan workflow `.github/workflows/sonar.yml`; Omega agent team in `src/omega/night-shift-team.mjs`; pull-the-plug drill `scripts/pull-the-plug-drill.mjs`
- **Daily morning briefing:** automatic at 01:00 UTC for the previous UTC day via `.github/workflows/night-shift-cron.yml` (`node src/shift.mjs morning-briefing`), built from that day's `activity/YYYY-MM-DD.json`; runs through `2026-12-28` (`shift.briefingEndDate` / `BRIEFING_END_DATE`)
- **Mirror drip (Dec 20–28):** `mirror-queue.json` (9 upstream PRs + 18 synthetic issues), `scripts/mirror_next.mjs`, `.github/workflows/mirror-drip.yml` (`0 6,12,18 * * *` UTC + manual dispatch, ends 2026-12-28); Night Shift scans `shift.scanLabels=["nightshift"]` so `explain` stays reserved for issue-fix workflow
- **Project repo:** https://github.com/forkedroads/nightagent (public; Actions enabled only for `docs-pages.yml`; all pipeline workflows are guarded to run only on `forkedroads/flask`; static docs served by GitHub Pages from `docs/`)
- **Project docs:** https://forkedroads.github.io/nightagent/ and https://forkedroads.github.io/nightagent/nightshift-e2e.html
- **Daily activity site:** https://forkedroads.github.io/flask/ (GitHub Pages via `.github/workflows/pages.yml`; data in `activity/YYYY-MM-DD.json`; day pages split into Pull Requests / Issue Fixes Attempted / Issues Escalated or Refused — No Fix Attempted / Night Shift / Project Changes / Morning Report snapshot; videos inlined from `video-previews` release at build time as `video/mp4`)
- **Triage backend in workflows:** `LLM_BACKEND=openrouter` (direct HTTP); Omega CLI backend remains default in config and available behind `src/llm/` seam
- **Coding agent in workflows:** PR review uses OpenCode v2 (`@opencode/cli`, `--standalone --auto`); issue explain/fix (`issue-fix-video.yml`) and Night Shift (`night-shift-cron.yml`) run the **Omega agent team** (`src/omega/night-shift-team.mjs`, `@future-agi/omega-core`) with **Tirion** (`AGENT_PROVIDER=tirion`) as the coding agent and **SonarQube** as verifier. Omega checkpoints/logs: `checkpoints/omega-*.json`, `runs/omega-night-shift.log`
- **Verified demo flows:**
  - PR review + video: PR #1 green checks (`pr-review-video` pass, SonarCloud pass, merge state CLEAN) — https://github.com/forkedroads/flask/pull/1
  - Issue auto-fixes → Draft PRs: issue #4 → Draft PR #5 (`src/flask/config.py` + regression test), issue #2 → Draft PR #6 (Cloudflare docs link), issue #3 → Draft PR #7 (docstring cleanup) — tests passed, Sonar gate OK
  - Issue escalation (no fix attempted): issue #8 (SESSION_COOKIE_SAMESITE policy change) → `escalate_human`, concise triage video, no Draft PR — recorded on day `2026-12-21`
  - Crash-recovery drill: `PAUSE_FOR_DRILL=1` pause after Step 2 + `resume drill` skips collect/triage
  - Night Shift tick + morning report: dated `reports/morning-report-<date>.md` + `reports/morning-briefing-<date>.mp4` (report storyboard separates PRs, issue fixes, escalations/refusals)
- **Release assets:** `video-previews` tag on fork contains `pr-1-review.mp4`, `issue-2-fix-overview.mp4`, `issue-3-fix-overview.mp4`, `issue-4-fix-overview.mp4`, `issue-8-fix-overview.mp4`, `morning-briefing-2026-12-20.mp4`
- **Documentation:** `README.md`, `docs/nightshift-e2e.html`, `PREREQUISITES.md`, `DEMO_GUIDE.md`, `SPEC.md`, and this log
- **Known caveats:**
  - Fork's Night Shift cron runs every 45 min and commits `checkpoints/ runs/ reports/` to fork `main` (pull/rebase before pushing; disable during clean demo prep if desired)
  - Night Shift with Tirion auto-fix is now exercised live: issue #12 → Draft PR #13 via the Omega team (triage → Tirion fix → SonarQube gate OK → publish comment/video/activity) on 2026-12-21
  - SonarQube `main` project status API previously returned `NONE` while PR gate status returns `OK`/`ERROR` correctly; gatekeeper treats `NONE` as `skipped_no_analysis`
  - OpenRouter free daily quota can be exhausted by retries; workflows use lean/direct requests with working fallback chains
  - Morning reports on the site are historical shift snapshots; later issue/PR runs can supersede outcomes shown there (e.g. #2 was escalated in an early shift snapshot, then later fixed via Draft PR #6). Current outcomes are always in the activity sections above the snapshot.

---

## Log

### 2026-12-22 — Demo video published; submission repo cleaned
- Published 2:53 demo video (Gemini TTS voiceover): https://youtu.be/1q7LqKnrIkM — linked from README, HACKATHON.md, and the landing page.
- Cleaned `forkedroads/nightagent` to 62 tracked files: removed stale activity backfill, `reports/morning-report.md`, `.gitkeep` duplicates, local drill log, and raw events JSONL; secret scan over tracked files = 0 real hits / 0 pattern hits.

### 2026-12-21 — Live Omega Night Shift run: issue #12 → Draft PR #13; logs copied to project repo
- Manual Night Shift tick (`workflow_dispatch` on `forkedroads/flask`, run `50874069677`) ran the Omega team on issue #12: `triage-agent` → proceed; `fixer-agent` → Tirion opened Draft PR #13 (`docs/config.rst`, tests passed, risk low); `verifier-agent` → SonarQube gate `passed` (`OK`); `reporter-agent` → comment + `issue-12-fix-overview.mp4` + activity entry recorded on `2026-12-21`.
- Fixed `process.mjs` allowlist to include the local `hyperframes` binary (first live run created Draft PR #13 and passed the gate, but video publish failed with `Command binary 'hyperframes' is not allowed`); fixed `solveIssue` to check out the base branch after pushing so workflow commits land on `main`; fixed boolean `--drill`/`--resume` CLI parsing; added integer `issueNumber` validation in Omega tools.
- Copied live logs into this repo for hackathon evidence: `runs/night-shift.log` (span 2026-12-20T01:26Z → 2026-12-21T18:55Z, >41h), `runs/omega-night-shift.log`, `runs/tirion-build.log`. Removed stale `checkpoints/omega-issue-NaN.json` on fork.

### 2026-12-21 — Hackathon compliance: Omega agent team, Tirion, SonarQube project, license, drill
- Added `LICENSE` (MIT) and `HACKATHON.md` (rules mapping, run instructions, 3-minute demo storyboard); README now has a hackathon section and 51-test quick start.
- Created SonarQube Cloud project `forkedroads_nightagent` (public) and `.github/workflows/sonar.yml` (tests + coverage + `SonarSource/sonarqube-scan-action@v6` on push/PR). Fixed all Sonar findings (regex ReDoS/control chars, sort comparator, PATH/log/command hardening) and added tests for context/OpenRouter/process/Omega paths; main gate is **OK** with 0 open issues and new-code coverage 83.8%.
- Added `src/omega/night-shift-team.mjs`: Omega `defineWorkflow` + `AgentWorkflowRunner` + `OmegaRuntime` team (`triage-agent` → `fixer-agent` → `verifier-agent` → `reporter-agent`) with tools `triage_issue`, `solve_issue_with_tirion`, `check_sonar_gate`, `retry_issue_with_tirion`, `publish_result`; atomic Omega checkpoint per superstep and readable event logs.
- New CLI commands: `omega-night-shift --tick`, `omega-issue --number N`, `omega-resume --checkpoint <file>`; `night-shift-cron.yml` and `issue-fix-video.yml` now run the Omega team and commit checkpoints/logs to `main` (workflow commit step checks out `main`, uses `--autostash`, and pushes `HEAD:main`).
- Added `scripts/pull-the-plug-drill.mjs`: spawns the Omega workflow, kills it with `SIGKILL` during the fix step, then resumes from the saved checkpoint; covered by unit test “resumes from the saved checkpoint without repeating completed steps”.
- Fixed `solveIssue` to return the working tree to the base branch after pushing the Draft PR (previously the workflow commit landed on the `nightshift/issue-*` branch).
- Switched Tirion model order to `openrouter/nvidia/nemotron-3.5-lightning:free` first (fast tool-calling) with `recursive/flint-v1.1:free` fallback; improved CLI error excerpts to keep the tail of long output; filtered Omega `workflow.model.stream` deltas out of logs.
- Ran a live local headless Tirion session (`TIRION_BUILD_PROVIDER_PROFILE=openrouter`, `--build-base-model nvidia/nemotron-3.5-lightning:free`): Tirion created `tests/errors.test.mjs` (4 tests for `classifyCliError` / excerpt behavior) in 94s; output saved to `runs/tirion-build.log`. `npm test` → 55/55 passing.

### 2026-12-21 — Issue workflow switched to Tirion (Night Shift mode provider)
- `issue-fix-video.yml` now installs the Tirion CLI, runs `tirion auth set openrouter`, and sets `AGENT_PROVIDER: tirion` (previously OpenCode) while keeping the same event triggers (`explain` label, `/explain-video`, `mirror-issue` dispatch).
- PR review (`pr-review-video.yml`) remains on OpenCode; scheduled `night-shift-cron.yml` remains on Tirion.
- Docs updated: `README.md`, `DEMO_GUIDE.md`, this log. Synced to `forkedroads/flask`; `npm test` → 41/41 passing.

### 2026-12-21 — Automatic daily morning briefing (01:00 UTC, through Dec 28)
- Added a daily `0 1 * * *` UTC schedule to `.github/workflows/night-shift-cron.yml`; on that trigger the normal 45-min tick is skipped and `node src/shift.mjs morning-briefing` runs for the previous UTC day.
- New `runMorningBriefing()` in `src/shift.mjs` builds the day summary from `activity/YYYY-MM-DD.json` (`stateFromActivityDay()` in `src/reporter.mjs`), writes `reports/morning-report-<date>.md`, renders/uploads `morning-briefing-<date>.mp4` to the `video-previews` release, and records a `night-shift` activity entry via `buildNightShiftActivityEntry()` — identical in format to the `2026-12-20` shift summary (`Night Shift — <date>` card, summary line, video, report link, and **Morning Report (Shift Snapshot)** section).
- Added `shift.briefingEndDate: "2026-12-28"` (`BRIEFING_END_DATE` env override) so briefings run for Dec 19–28 and stop automatically after the Dec 28 briefing (created 2026-12-29 01:00 UTC).
- Fixed report storyboard/report budget wording when `maxFixesPerShift` is unset (day-summary briefings show "Fix attempts: N").
- Tests: `npm test` → 41/41 passing (added `stateFromActivityDay`, `runMorningBriefing`, and end-date skip tests).
- First automatic run: 2026-12-22 01:00 UTC for `2026-12-21`; synced to `forkedroads/flask` (workflow + src + config + tests + docs).

### 2026-12-21 — Project repo made public; docs moved to nightagent GitHub Pages
- Made `forkedroads/nightagent` public and published the static project docs with GitHub Actions Pages via a dedicated `.github/workflows/docs-pages.yml` (artifact = `docs/`).
- Guarded all pipeline/daily-site workflows with `if: github.repository == 'forkedroads/flask'` (and `docs-pages.yml` with `github.repository == 'forkedroads/nightagent'`) so the project repo never runs the scheduled mirror/night-shift pipelines while the fork keeps running them normally.
- Live project docs: https://forkedroads.github.io/nightagent/ (landing) and https://forkedroads.github.io/nightagent/nightshift-e2e.html (walkthrough); README/DEMO_GUIDE links updated.
- Removed the static docs publishing from the flask fork (`nightshift-docs/` deleted, `src/site/build.mjs` docs copy/nav links and `pages.yml` docs paths reverted); the fork Pages site remains dedicated to the daily Night Shift activity site.

### 2026-12-21 — Static docs published on GitHub Pages
- Private repo `forkedroads/nightagent` cannot use GitHub Pages on the current plan (`422 Your current plan does not support GitHub Pages for this repository`), so static docs are published alongside the daily site on the public fork Pages.
- `src/site/build.mjs` now copies `nightshift-docs/index.html` → `_site/landing.html` and `nightshift-docs/nightshift-e2e.html` → `_site/nightshift-e2e.html` (falls back to `docs/` locally), and the site nav links to both.
- Live URLs: https://forkedroads.github.io/flask/landing.html and https://forkedroads.github.io/flask/nightshift-e2e.html.
- `pages.yml` triggers on `nightshift-docs/**` and `docs/**`; fork stores copies under `nightshift-docs/`.

### 2026-12-21 — Landing page added (dark architecture tear-sheet)
- Added `docs/index.html` in the NightShift repo, modeled on the ToyDrive Dispatch landing page with a dark theme: answer-first hero + metrics, inline orthogonal architecture SVG (Inputs/Mirror Drip → GitHub Actions → 5-Step Pipeline → Services/Outputs → Daily Site), 3 operational loops, 5-step pipeline table, safety/honesty boundaries table, reviewer shortcut and source links.
- Linked it from `README.md`.

### 2026-12-21 — Demo guide: setup overview + reviewer guide
- Focused the setup overview on the demo staging flow: Mermaid diagram now shows upstream pool → `mirror-queue.json` → `mirror-drip.yml` (06:00/12:00/18:00 UTC + manual) → `mirror_next.mjs` selection/dedupe → PR/issue creation on fork → dispatched review/fix workflow → comment/video + daily site entry; removed implementation-level nodes/table and replaced with concise setup bullets.
- Added **Overview: How this is set up** to `DEMO_GUIDE.md` (architecture diagram, provisioned components table, real-vs-synthetic transparency, safety/honesty rules).
- Added **For reviewers: what to do** (10–15 minute public review path: inspect code/config/tests, review PR #1 / issues #2/#3/#4/#8/#9 and Draft PRs #5/#6/#7/#10, daily site, Actions logs/artifacts, optional live triggers via Mirror Drip / slash commands / Night Shift report, optional local verification with own `.env`, rules reviewers can verify).

### 2026-12-21 — Demo guide refreshed
- Rewrote `DEMO_GUIDE.md` with current live assets/links, pre-demo checklist (fork settings, secrets, Pages, queue reserve, night-shift cron), detailed Mirror Drip Queue explanation + manual injection commands, updated under-3-minute demo pacing (daily site, inline videos, crash drill, morning report), artifact map, and troubleshooting (queued runs, apply conflicts, workflow-file restriction, OpenRouter fallbacks, Sonar NONE, Pages delay, label coordination).

### 2026-12-21 — Periodic mirror drip queue (Dec 20–28)
- Added `mirror-queue.json`: curated mix of 8 real upstream `pallets/flask` closed PRs (#6153/#6145/#6159/#6117/#6147/#6162/#6142/#6144 — diffs verified with `git apply --check` against fork `main` and none touch `.github/workflows/*`) and 18 synthetic Flask demo issues covering docs fixes, bug fixes, escalations, out-of-scope requests and slop; `endDate: "2026-12-28"`. (Open upstream PRs #5660/#5665 and closed PRs with conflicting/workflow diffs were dropped.)
- Added `scripts/mirror_next.mjs`: dedupe via `<!-- nightshift-mirror: <id> -->` markers and `demo-pr-<N>` branches; mirrors next PR (fetch upstream PR diff via API → checkout branch from origin/main → git apply --index → commit → push → PR API; rejects workflow-file diffs) or issue (synthetic/upstream via Issues API with label `explain`); dispatches `repository_dispatch` (`mirror-pr` / `mirror-issue`, `client_payload.number`) so GITHUB_TOKEN-created items still trigger pipeline workflows.
- Added `.github/workflows/mirror-drip.yml`: schedule `0 6,12,18 * * *` UTC (06:00 PR, 12:00 & 18:00 issues) + `workflow_dispatch` (`kind=auto|pr|issue`, `count`), stops after 2026-12-28.
- Updated `pr-review-video.yml` and `issue-fix-video.yml` to accept `repository_dispatch` events `mirror-pr` / `mirror-issue` with `client_payload.number`.
- Changed `shift.scanLabels` default from `["explain"]` to `["nightshift"]` to prevent double-processing mirrored issues between issue-fix workflow and Night Shift cron.
- Added `tests/mirror.test.mjs` (5 tests); `npm test` → 38/38 passing. Updated README/docs HTML/running log.

### 2026-12-20 — Documentation refresh (README, e2e HTML guide, running log)
- Rewrote `README.md` for the implemented project: 5-step pipeline table, configuration reference, daily activity site architecture, repository layout, quick start, verified live demo state and notes.
- Updated `docs/nightshift-e2e.html` to v1.1: added Walkthrough E (Daily Activity Site: activity recording, Contents API sync + `repository_dispatch`, site generator, inline video delivery via Pages artifact, data example), refreshed models (`nemotron-3.5-lightning`, `nano-omni`, `flint-v1.1`), `LLM_BACKEND=openrouter`, OpenCode v2 flags, Tirion real flags/`final_text`, comment filtering, targeted pytest/clean staging, dated reports, report/video clarity fixes, Pages prerequisites, 33 tests, artifacts/knobs tables and checklist.
- Updated this running log's Current Status and added this entry.

### 2026-12-20/21 — Reporting clarity + video quality fixes
- Filtered slash-command trigger comments (`/explain-video`, `/review-video`), bot comments and nightshift markers out of issue context so triage/fix prompts no longer treat our own trigger commands as issue content.
- Video storyboards: truncate titles/bullets at word boundaries (≤74/118 chars), cap bullets at 4 and code snippets at 6 lines, add dense layout mode for text-heavy scenes; triage storyboard rewritten with concise evidence/rationale/next-step bullets.
- Morning report/briefing: fixed mutually-exclusive outcome classification (issue escalated is never also counted as fixed); split report into Pull Requests and Issues sections with explicit outcome labels (Fix attempted — completed/failed gate vs Escalated to human — no fix attempted vs Refused — no fix attempted).
- Site: day pages now split into **Pull Requests**, **Issue Fixes Attempted**, **Issues Escalated or Refused — No Fix Attempted**, and **Night Shift** sections; explicit outcome badges on cards; home/archive stats distinguish PRs, fixes completed/failed, escalated, refused; morning report labelled historical shift snapshot.
- Workflows: added `asgiref` to `pip install` for issue/night-shift workflows so Flask async tests pass; regenerated issue #2/#3 comments/videos/Draft PRs #6/#7 correctly; created issue #8 (architectural cookie policy) → escalated with concise video on day `2026-12-21`.
- Regenerated `morning-report-2026-12-20.md` and `morning-briefing-2026-12-20.mp4` (uploaded to release); tests 33/33 passing.

### 2026-12-20 — Live activity sync verified end-to-end
- Triggered a live `/review-video` run on PR #1 (`50655891062`); pipeline completed and `recordActivity` upserted `activity/2026-12-20.json` on fork `main` via Contents API, then fired `repository_dispatch` (`activity-updated`).
- Pages workflow run `50656385509` deployed the updated site automatically; verified https://forkedroads.github.io/flask/ home/archive/videos/day pages (200) and inline `video/mp4` playback for `morning-briefing-2026-12-20.mp4`.
- Updated `night-shift-cron.yml` commit step to pull/rebase before push so activity commits from the pipeline don't cause non-fast-forward failures.

### 2026-12-20 — Daily activity site + GitHub Pages deployed
- Added `src/activity.mjs`: per-day activity files (`activity/YYYY-MM-DD.json`), upsert per day, local atomic writes, GitHub Contents API sync with conflict retry, and `repository_dispatch` trigger for Pages rebuilds.
- Wired activity recording into pipeline Step 5 (`src/shift.mjs`) and Night Shift report generation; morning reports/briefings now date-specific (`morning-report-<date>.md`, `morning-briefing-<date>.mp4`) and briefings upload to the `video-previews` release.
- Added `src/site/build.mjs` + `src/site/markdown.mjs`: static site generator (home, day pages, all-days archive with search, video gallery, JSON feeds); embeds videos inline by downloading release assets into the Pages artifact at build time (served as `video/mp4`) with ffmpeg-generated posters.
- Added `.github/workflows/pages.yml` (GitHub Actions Pages deploy on push, `activity-updated` repository dispatch, manual dispatch) and enabled Pages on fork (`https://forkedroads.github.io/flask/`).
- Backfilled `activity/2026-12-20.json` with PR #1 review, issue #2/#3 escalations, issue #4 fix → Draft PR #5, and Night Shift summary; day pages also render project changes from this log.
- Updated `tests/site.test.mjs` + reporter/pipeline tests; `npm test` → 32/32 passing.
- Verified live: Pages build/deploy run `50655679493` succeeded; site serves `days/2026-12-20.html` with 5 inline videos and `video/mp4` content type.

### 2026-12-20 — Running log created; demo state consolidated
- Created `RUNNING_LOG.md` to track all major changes going forward.
- Documented current status, demo evidence links, and caveats.

### 2026-12-20 — PR #1 stale failure check fixed
- Root cause: PR #1 showed a red `pr-review-video` check from the initial failed run (Omega timeout before fixes). Later successful `/review-video` runs were `issue_comment` events on `main`, which did not replace the check on the PR head commit.
- Fix: pushed empty commit `02b59c12` to `demo-pr-5918` to trigger a fresh `pull_request` synchronize run on fixed `main`.
- Verified: run `50570805626` succeeded; PR #1 has `pr-review-video` pass, `SonarCloud Code Analysis` pass, `mergeStateStatus: CLEAN`.

### 2026-12-20 — Issue auto-fix path hardened and verified
- Triage: balanced Skeptic prompt so clear low-risk fixes can be approved; PR screener prefers `proceed` for legitimate read-only reviews; issue prompt requests a focused regression test and forbids scratch files.
- Fix commits: stage only tracked changes (`git add -u`) + new files under `src/` and `tests/`; unstage `runs/`, `checkpoints/`, `reports/`; exclude temp/response scratch files.
- Pytest: run only changed/added test files when present (`tests/**/*.py`), falling back to configured full command.
- Gate: log exact failure output when triggering retry; verified retry path and honest `aborted_gate_failed` state.
- Fork setting: enabled “Allow GitHub Actions to create and approve pull requests” (`default_workflow_permissions: write`, `can_approve_pull_request_reviews: true`).
- Verified: issue #4 → Draft PR #5 (`nightshift/issue-4`) clean 2-file diff, tests passed, Sonar gate passed (OK), comment upserted, video uploaded (`issue-4-fix-overview.mp4`).

### 2026-12-20 — Issue escalation + Night Shift + crash drill verified
- Issue escalation: mirrored issue #2 (Cloudflare docs link) and #3 (docstring clarification) both escalated to `escalate_human` by Advocate/Skeptic; comments + videos posted; no Draft PR.
- Crash drill: `PAUSE_FOR_DRILL=1 LLM_BACKEND=openrouter node --env-file=.env src/shift.mjs run-once --type pr --number 1 --run-id drill` paused with `paused_after_triage`; `resume drill` logged `[SKIP] collect`, `[SKIP] triage`, completed Steps 3–5 locally with HyperFrames render and comment update.
- Night Shift: local `night-shift --tick` with `GENERATE_REPORT=true` scanned labeled issues, processed #2, wrote `reports/morning-report.md` + `reports/morning-briefing.mp4` (`Total Cost: $0.00`). Scheduled cron tick also persisted state/log to fork `main`.

### 2026-12-20 — Workflow reliability fixes and PR review green
- Workflows install OpenCode v2 CLI `@opencode/cli` instead of v1 `opencode-ai`.
- OpenCode args updated: `--standalone --auto` (env key reaches standalone server; no permission hangs).
- Workflows set `LLM_BACKEND=openrouter`; Omega chat wrapper was slow/flaky with free models on long prompts, direct HTTP with `response_format: json_object` proved reliable.
- Triage model chains updated to responsive free models: `nvidia/nemotron-3.5-lightning:free`, `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`, `recursive/flint-v1.1:free`; fallback updated accordingly.
- Omega backend: lean one-shot flags (`--lean --max-turns 1 --max-retries 0 ...`), prompt passed as positional arg, stdout+stderr error classification, timeout retryable, empty-content handling.
- Verified: PR #1 review run `50564636446` succeeded (comment + `pr-1-review.mp4` 39 s, gate passed OK); later fresh run `50570805626` turned the PR check green.

### 2026-12-19 — Prerequisites completed
- GitHub: forked `pallets/flask` → `forkedroads/flask`; enabled Issues/Actions; removed upstream workflows; pushed NightShift code/workflows.
- OpenRouter: key created (stored gitignored in `keys/openrouter`), free-endpoint training toggle enabled, secret `OPENROUTER_API_KEY` set on fork.
- SonarQube Cloud: org `forkedroads`, project `forkedroads_flask`, Automatic Analysis enabled, default Sonar way gate, token stored in `keys/sonar`; secrets `SONAR_TOKEN`, `SONAR_ORG`, `SONAR_PROJECT_KEY` set.
- Local tooling: installed FFmpeg/FFprobe 9.1, Omega CLI 1.7.0, Tirion 0.5.0.983 (OpenRouter auth configured), OpenCode v2.6.4; HyperFrames pinned `0.10.52`; real local render smoke test passed (33 s MP4, lint/check/render exit 0).
- Local config: created gitignored `.env` in `nightagent/` and fork clone; verified `loadConfig()` resolves values and model hierarchies.
- Tirion real-CLI corrections: flags `--prompt`, `--build-base-model`, env `TIRION_BUILD_PROVIDER_PROFILE=openrouter`; result JSON field `final_text`; night-shift workflow adds `tirion auth set openrouter`.

### 2026-12-19 — Full pipeline implemented from starter kit
- Built `src/` modules for all 5 steps: `config.mjs`, `logger.mjs`, `checkpoint.mjs`, `context.mjs`, `triage.mjs`, `llm/` (Omega + OpenRouter backends), `providers/` (OpenCode + Tirion), `gatekeeper.mjs`, `video/hyperframes.mjs`, `publishers/github.mjs`, `reporter.mjs`, `shift.mjs`, plus `github.mjs`, `json.mjs`, `process.mjs`.
- Added `package.json` (Node >=22.19, `hyperframes@0.10.52` pinned, `node:test`), `package-lock.json`, `nightshift.config.json`, `.env.example` update, `.gitignore`.
- Added `tests/pipeline.test.mjs` (26 tests: config, schemas, checkpointing, JSON extraction, LLM fallback, triage routing, gatekeeper, video normalization/render loop, publishers, providers, pipeline drill/resume, night shift budget/report).
- Added `docs/nightshift-e2e.html` end-to-end flow + prerequisites guide.
- Fixed `scripts/mirror_pr.sh` for macOS bash 3.2 (`${var,,}` replacement).
- Updated all 3 workflows: Omega install, removed hardcoded model env (config file is source of truth), `@opencode/cli` install, `LLM_BACKEND=openrouter`, Tirion auth step.

### 2026-12-19 — Design decisions locked (open questions 1–9)
- Config in `nightshift.config.json` + env overrides; per-role model hierarchies; provider and triage backend independent.
- Pluggable LLM seam (`createLLM`/`completeJSON`); Omega default backend, direct OpenRouter HTTP alternative, easy removal of Omega path.
- Storyboard validator unchanged (2–6 scenes); prompts request 4 scenes; video normalizes total duration into 30–45 s; safe template fallback.
- Adapter orchestrates branch/diff/pytest/commit/push/Draft PR; agents edit/analyze only; strict JSON validation + 1 repair retry; configurable Tirion args template.
- Sonar gate: PR review informational; issue fix enforcing with 1 retry then `aborted_gate_failed`; missing analysis → `skipped_no_analysis` unless `sonar.required`.
- Night Shift: 1 labeled issue per tick, fixes-only `MAX_FIXES_PER_SHIFT` budget, persistent `night-shift-state.json`, morning report `.md` + `.mp4`.
- Publishing: unique release asset names on rolling `video-previews` release; marked bot comments upserted in place; local `reports/pr-review.mp4` / `reports/issue-fix-overview.mp4`.

---

## How to update this log
When making a major change (code, config, workflow, infrastructure, or demo state):
1. Add a dated bullet section at the top of **Log**.
2. Include: what changed, why, files/links, verification result.
3. Update **Current Status** if the overall state changed.
