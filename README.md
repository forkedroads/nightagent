# NightShift Unified — PR/Issue Agent + HyperFrames Videos + Daily Activity Site

A single codebase that runs the same 5-step pipeline for both:

1. **PR Code Review + HyperFrames video overview**
2. **GitHub Issue triage / auto-fix → Draft PR + HyperFrames video overview**

Switch between **GitHub Actions mode** (`AGENT_PROVIDER=opencode`, instant event-driven CI) and **Night Shift mode** (`AGENT_PROVIDER=tirion`, scheduled unattended loop with SonarQube gate, persistent checkpoints and morning reports) through config/env — zero duplicated business logic.

Every run also feeds a **daily activity website** published with GitHub Pages, with inline playable videos and a day-by-day archive.

- **Demo video (2:53):** https://youtu.be/1q7LqKnrIkM
- **Live daily site (fork):** https://forkedroads.github.io/flask/
- **Landing page (this repo):** https://forkedroads.github.io/nightagent/ (source: [`docs/index.html`](docs/index.html))
- **Visual end-to-end walkthrough:** https://forkedroads.github.io/nightagent/nightshift-e2e.html (source: [`docs/nightshift-e2e.html`](docs/nightshift-e2e.html))
- **Chronological change log:** [`RUNNING_LOG.md`](RUNNING_LOG.md)

---

## Night Shift Hackathon (WeMakeDevs × Sonar × Future AGI)

Built for the **Night Shift** hackathon (Dec 17–23, 2026): *build AI agents that work while you sleep*.

- **Demo video (2:53):** https://youtu.be/1q7LqKnrIkM
- **Built with Tirion** (Sonar's coding agent): every issue fix and Night Shift coding task runs through Tirion (`AGENT_PROVIDER=tirion`; workflows install the Tirion CLI and run `tirion auth set openrouter`).
- **Runs on Omega** (Future AGI): the issue / Night Shift crew is an Omega agent team in [`src/omega/night-shift-team.mjs`](src/omega/night-shift-team.mjs) — `defineWorkflow` + `AgentWorkflowRunner` + `OmegaRuntime`, with **triage-agent → fixer-agent (Tirion) → verifier-agent (SonarQube) → reporter-agent** and crash-safe checkpoints.
- **SonarQube Cloud:** https://sonarcloud.io/dashboard?id=forkedroads_nightagent — quality gate **Passed** on `main`, 0 open issues, new-code coverage ≥ 80% (scan workflow: `.github/workflows/sonar.yml`).
- **Unattended run log:** [`runs/night-shift.log`](runs/night-shift.log) and [`runs/omega-night-shift.log`](runs/omega-night-shift.log) (45-min cron + 01:00 UTC morning briefing on `forkedroads/flask`; logs committed to the repo).
- **Pull-the-plug test:** `node scripts/pull-the-plug-drill.mjs --number <N>` kills the Omega workflow mid-fix and resumes from the saved Omega checkpoint without repeating completed steps.
- **Open-source license:** [`LICENSE`](LICENSE) (MIT).
- **Full rules mapping, run instructions, and 3-minute demo storyboard:** [`HACKATHON.md`](HACKATHON.md).

---

## The 5-step pipeline

| Step | Module | What it does |
| --- | --- | --- |
| 1 · Collect context | `src/context.mjs` | Fetches PR metadata/files/diff, or issue body/comments/repo tree. Filters out bot comments, `<!-- nightshift:* -->` markers and slash-command triggers (`/explain-video`, `/review-video`) so our own commands never pollute prompts. Truncates large diffs/bodies. |
| 2 · Triage | `src/triage.mjs`, `src/llm/` | Fast Screener (`proceed / quarantine_slop / wontfix_out_of_scope / escalate_human`) with confidence/evidence/rationale/risk. For issues that pass, runs **Advocate + Skeptic**; patching proceeds only if both approve with combined `risk === "low"`. Pluggable LLM seam: Omega CLI backend (default in config) or direct OpenRouter HTTP (`LLM_BACKEND=openrouter`, used in workflows). Model hierarchy fallback with `[FALLBACK]` logs on 429/402/404/timeouts/empty content. All PR/issue text is treated as untrusted data. |
| 3 · Coding agent | `src/providers/agent.mjs`, `opencode.mjs`, `tirion.mjs` | `reviewPullRequest()` returns validated `ReviewResult`; `solveIssue()` orchestrates git itself: branch `nightshift/issue-<N>`, agent edits files only, `git add -u` + new `src/`/`tests/` files (runtime dirs `runs/`, `checkpoints/`, `reports/` and scratch files excluded), targeted `pytest` on changed tests (falls back to full command), commit, push, Draft PR via API. Strict JSON validation + 1 repair retry; model fallback. |
| 4 · Quality gate | `src/gatekeeper.mjs` | Polls SonarQube Cloud Quality Gate. PR review: informational badge only. Issue fix: enforcing — on pytest failure or gate `ERROR`, exact failure output goes back to Step 3 for **1 retry**, then honest `aborted_gate_failed`. Missing analysis → `skipped_no_analysis` unless `sonar.required`. |
| 5 · Video + publish | `src/video/hyperframes.mjs`, `src/publishers/github.mjs` | Normalizes storyboard to 30–45 s (word-boundary truncation, max 4 bullets, code snippets capped, dense layout for text-heavy scenes). Local HyperFrames loop: `init --skip-skills` → write `index.html` → `lint` → `check --json` → `render` (safe-template fallback). Uploads unique MP4 asset to rolling `video-previews` release; upserts a marked bot comment (`<!-- nightshift:pr-review -->` / `<!-- nightshift:issue-fix -->`); records the day's activity. |

Plus:

- **Omega agent team (Night Shift mode):** `src/omega/night-shift-team.mjs` defines a 4-agent Omega workflow (`triage-agent`, `fixer-agent`, `verifier-agent`, `reporter-agent`) on `@future-agi/omega-core`. Tools wrap the existing pipeline stages: `triage_issue`, `solve_issue_with_tirion`, `check_sonar_gate`, `retry_issue_with_tirion`, `publish_result`. Every superstep writes an Omega checkpoint (`checkpoints/omega-*.json`); every event is logged to `runs/omega-night-shift.log` (raw JSONL events are also written alongside at runtime). Resume with `node src/shift.mjs omega-resume --checkpoint <file>`; run the pull-the-plug drill with `node scripts/pull-the-plug-drill.mjs --number <N>`.
- **Checkpointing & resume:** `src/checkpoint.mjs` atomic temp+rename JSON; `PAUSE_FOR_DRILL=1` pauses after Step 2; `resume <run-id>` logs `[SKIP] collect` / `[SKIP] triage` (legacy pipeline).
- **Night Shift:** `night-shift --tick` scans open issues with `shift.scanLabels` (default `explain`), processes **1 item/tick**, fixes-only `MAX_FIXES_PER_SHIFT` budget, persistent `checkpoints/night-shift-state.json`, dated `reports/morning-report-<date>.md` + `morning-briefing-<date>.mp4` (uploaded to release), and a clear PR-vs-Issue / fix-vs-escalation report.
- **Daily activity site:** `src/activity.mjs` + `src/site/` + `.github/workflows/pages.yml`.
- **Periodic mirror drip (Dec 20–28):** `mirror-queue.json` + `scripts/mirror_next.mjs` + `.github/workflows/mirror-drip.yml`.

---

## Periodic Mirror Drip (Dec 20–28)

Upstream `pallets/flask` has very few open items, so the fork includes a curated drip queue to keep the demo supplied with fresh inputs:

- **`mirror-queue.json`** — ordered queue of 8 real upstream closed PRs whose diffs apply cleanly to fork `main` and do not touch `.github/workflows/*` (the built-in `GITHUB_TOKEN` cannot push workflow-file changes), plus 18 synthetic Flask demo issues covering docs fixes, small bugs, escalations (`escalate_human`), out-of-scope requests (`wontfix_out_of_scope`) and slop (`quarantine_slop`). Ends `2026-12-28` (UTC date guard).
- **`scripts/mirror_next.mjs`** — picks the next unmirrored item of the requested kind (dedupe by hidden marker `<!-- nightshift-mirror: <id> -->` and branch `demo-pr-<N>`). For PRs it fetches the upstream PR diff via API, checks out `demo-pr-<N>` from `origin/main`, applies the diff (rejecting workflow-file changes), commits, pushes, and opens the PR via API — so the built-in token can mirror PRs without needing workflow-write permission. For issues it creates the issue with label `explain`. It then dispatches `repository_dispatch` (`mirror-pr` / `mirror-issue`) so pipeline workflows run even though the item was created with `GITHUB_TOKEN`.
- **`.github/workflows/mirror-drip.yml`** — runs `0 6,12,18 * * *` UTC (06:00 → 1 PR, 12:00 → 1 issue, 18:00 → 1 issue; stops after `2026-12-28`) and exposes **Run workflow** (`kind: auto|pr|issue`, `count`) for on-demand demo injection.
- **Label coordination:** `issue-fix-video.yml` stays triggered by label `explain` (and `/explain-video`) and uses the Tirion coding agent (`AGENT_PROVIDER=tirion`, Night Shift mode provider); Night Shift cron scans `shift.scanLabels = ["nightshift"]` so it does not double-process mirrored issues. Add label `nightshift` manually to route an issue through the scheduled Night Shift loop instead.
- `pr-review-video.yml` and `issue-fix-video.yml` accept `repository_dispatch` events `mirror-pr` / `mirror-issue` with `client_payload.number`.

---

## Daily Activity Site (GitHub Pages)

Live at **https://forkedroads.github.io/flask/**.

- **Home:** stats (pull requests, issue fixes completed, fix attempts failed, escalated, refused, night shifts), latest day highlights, latest videos, all-days timeline.
- **Day pages** (`days/YYYY-MM-DD.html`):
  - **Pull Requests** section (PR reviews / PR triage)
  - **Issue Fixes Attempted** section (completed Draft PR vs gate failed)
  - **Issues Escalated or Refused — No Fix Attempted** section
  - **Night Shift** section
  - **Project Changes** rendered from `RUNNING_LOG.md` for that date
  - **Morning Report (Shift Snapshot)** rendered from `reports/morning-report-<date>.md`
- **All Days** (`archive.html`): searchable archive, every day kept forever.
- **Videos** (`videos.html`): gallery of every generated video with inline players.

How it works:

- `src/activity.mjs` writes/upserts `activity/YYYY-MM-DD.json` (same item re-run same day updates that day's entry; later days keep history). In Actions it syncs to `main` via GitHub Contents API with conflict retry and fires `repository_dispatch` (`activity-updated`).
- `.github/workflows/pages.yml` builds `_site/` with `node src/site/build.mjs --out _site` and deploys via GitHub Actions Pages on push, `activity-updated`, or manual dispatch.
- Videos stay in the `video-previews` release in git; the build downloads referenced MP4s into the Pages artifact so they play inline (`video/mp4`) with ffmpeg-generated poster thumbnails — no download step for viewers.
- Live activity data lives on the target fork (`forkedroads/flask/activity/`); this project repo keeps source, docs, and the hackathon run logs in `runs/`.

---

## Configuration

`nightshift.config.json` is the source of truth; environment variables override it.

| Key | Purpose |
| --- | --- |
| `provider` | Coding agent CLI: `opencode` \| `tirion` (env `AGENT_PROVIDER`) |
| `llm.backend` | Triage backend: `omega` (default in config) \| `openrouter` direct HTTP (env `LLM_BACKEND`; workflows set `openrouter`) |
| `models.triage.fast/deep/skeptic`, `models.fallback` | Ordered model fallback hierarchies (env `TRIAGE_FAST_MODELS`, `TRIAGE_DEEP_MODELS`, `TRIAGE_SKEPTIC_MODELS`, `FALLBACK_MODEL`) |
| `providers.opencode` / `providers.tirion` | Binary, args template (`{model}`, `{prompt}`, `{agent}`), provider-specific `models`, timeout, env |
| `shift.*` | Scan labels (`scanLabels` default `["nightshift"]`; `explain` is reserved for the issue-fix workflow), 1 item/tick, `maxFixesPerShift`, interval/duration |
| `sonar.*` | Host, poll interval/timeout, `required` |
| `video.*` | HyperFrames command, 30–45 s window, temp retention |
| `limits.*` | Diff/issue truncation, pytest command/timeout |
| `paths.*` | `checkpoints/`, `runs/`, `reports/` |
| `activity.dir` | Daily activity data directory (default `activity`) |

Workflow env stays minimal: `AGENT_PROVIDER`, `LLM_BACKEND`, secrets, `TARGET_REPO`, item number, `MAX_FIXES_PER_SHIFT`, `GENERATE_REPORT`. See `.env.example` for local overrides.

---

## Repository layout

```text
├── .github/workflows/
│   ├── pr-review-video.yml      # PR review + video (opencode)
│   ├── issue-fix-video.yml      # Issue explain/fix + Draft PR + video (Omega team + Tirion)
│   ├── night-shift-cron.yml     # 45-min Night Shift tick + 01:00 UTC briefing (Omega team + Tirion)
│   ├── mirror-drip.yml          # Scheduled/on-demand mirror queue (Dec 20-28)
│   ├── sonar.yml                # SonarQube Cloud scan + coverage (nightagent repo)
│   ├── docs-pages.yml           # Deploy static project docs (nightagent Pages)
│   └── pages.yml                # Build + deploy daily activity site (fork)
├── contracts/schemas.mjs        # Shared JSON validators
├── src/
│   ├── config.mjs  logger.mjs  checkpoint.mjs  context.mjs  triage.mjs
│   ├── gatekeeper.mjs  github.mjs  json.mjs  process.mjs  activity.mjs
│   ├── llm/ (index.mjs, errors.mjs, backends/omega.mjs, backends/openrouter.mjs)
│   ├── omega/night-shift-team.mjs  # Omega AgentWorkflowRunner team + checkpoint/resume
│   ├── providers/ (agent.mjs, opencode.mjs, tirion.mjs, index.mjs)
│   ├── video/hyperframes.mjs
│   ├── publishers/github.mjs
│   ├── reporter.mjs
│   ├── shift.mjs                # CLI: run-once | night-shift | omega-night-shift | omega-issue | omega-resume | morning-briefing | resume
│   └── site/ (build.mjs, markdown.mjs)
├── tests/ (pipeline.test.mjs, site.test.mjs, mirror.test.mjs, errors.test.mjs)   # 56 node:test tests
├── scripts/ (mirror_pr.sh, mirror_issue.py, mirror_next.mjs, pull-the-plug-drill.mjs)
├── mirror-queue.json            # Curated drip queue (8 PRs + 18 issues, ends 2026-12-28)
├── reports/                     # sample dated morning report (live reports generated on fork)
├── runs/                        # hackathon evidence: night-shift.log (>41h), omega-night-shift.log, tirion-build.log
├── checkpoints/                 # runtime checkpoints (gitignored; created by runs)
├── docs/nightshift-e2e.html     # Visual end-to-end walkthrough + setup
├── HACKATHON.md                 # Hackathon rules checklist + demo storyboard
├── LICENSE                      # MIT
├── sonar-project.properties     # SonarQube Cloud project config (forkedroads_nightagent)
├── RUNNING_LOG.md               # Running log of major changes
├── nightshift.config.json
├── package.json / package-lock.json   # Node >=22.19, hyperframes@0.10.52, @future-agi/omega-{core,sdk,memory}
├── PREREQUISITES.md  DEMO_GUIDE.md  SPEC.md
└── .env.example
```

---

## Quick start

1. Complete [`PREREQUISITES.md`](PREREQUISITES.md) (fork `pallets/flask`, OpenRouter key, SonarQube Cloud project, local tooling, secrets). Also enable on the fork: **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**, and set **Pages → Build and deployment → Source = GitHub Actions**.
2. `npm install` and `npm test` (56 tests); `npm run test:coverage` writes `coverage/lcov.info` for SonarQube.
3. Local config: copy `.env.example` → `.env` and fill `TARGET_REPO`, `GITHUB_TOKEN`, `OPENROUTER_API_KEY`, `SONAR_TOKEN`, `SONAR_ORG`, `SONAR_PROJECT_KEY`.
4. Run locally:
   ```bash
   # Omega agent team (Night Shift mode; Tirion coding agent + SonarQube verifier)
   node --env-file=.env src/shift.mjs omega-issue --number <N>
   node --env-file=.env src/shift.mjs omega-night-shift --tick
   node --env-file=.env src/shift.mjs omega-resume --checkpoint checkpoints/omega-issue-<N>-checkpoint.json
   node --env-file=.env scripts/pull-the-plug-drill.mjs --number <N>

   # Legacy single-pipeline / PR review commands
   node --env-file=.env src/shift.mjs run-once --type pr --number <N>
   node --env-file=.env src/shift.mjs run-once --type issue --number <N>
   node --env-file=.env src/shift.mjs night-shift --tick
   node --env-file=.env src/shift.mjs resume <run-id>
   ```
   Or mirror real upstream items to trigger workflows:
   ```bash
   bash scripts/mirror_pr.sh <your-user> <PR_NUMBER> "<Title>"
   GITHUB_TOKEN=... python3 scripts/mirror_issue.py --repo <your-user>/flask --upstream-issue <N> --label explain
   ```
5. Build the daily site locally:
   ```bash
   node src/site/build.mjs --out _site
   ```

---

## Verified live demo state (on `forkedroads/flask`)

- **PR review:** PR #1 — green `pr-review-video` + SonarCloud checks, comment + `pr-1-review.mp4`.
- **Issue auto-fixes:** issue #4 → Draft PR #5 (`src/flask/config.py` + regression test), issue #2 → Draft PR #6 (Cloudflare docs link), issue #3 → Draft PR #7 (docstring clarification), issue #9 → Draft PR #10, and **issue #12 → Draft PR #13 via the Omega agent team + Tirion** (triage → fix → SonarQube gate passed → comment + video + activity) — tests ✅, Sonar gate ✅.
- **Escalation path:** issue #8 (SESSION_COOKIE_SAMESITE policy change) → `escalate_human`, concise triage video, no Draft PR.
- **Crash drill:** `PAUSE_FOR_DRILL=1` pause after Step 2, `resume drill` skips collect/triage and completes locally.
- **Night Shift:** scheduled ticks persist state/log to fork `main`; morning report + briefing generated and shown on the site.
- **Daily site:** https://forkedroads.github.io/flask/ — days `2026-12-19`, `2026-12-20`, `2026-12-21` with inline `video/mp4` playback.

See [`RUNNING_LOG.md`](RUNNING_LOG.md) for the full chronology, and [`docs/nightshift-e2e.html`](docs/nightshift-e2e.html) for the step-by-step walkthrough and prerequisites.

## Notes

- The fork's Night Shift cron runs every 45 minutes and commits `checkpoints/`, `runs/`, `reports/` to `main`; pull/rebase before pushing and disable the cron during clean demo prep if desired.
- OpenRouter model tiers have daily request limits; workflows use lean/direct requests and working fallback chains.
- Morning reports are historical shift snapshots — later issue/PR runs may supersede outcomes shown in the snapshot; current outcomes are always in the activity sections above.

## License

[MIT](LICENSE) © 2026 forkedroads.
