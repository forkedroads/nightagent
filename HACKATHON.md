# Night Shift Hackathon submission — WeMakeDevs × Sonar × Future AGI

Event: **Night Shift — Build AI agents that work while you sleep** (Dec 17–23, 2026)
Project: **NightShift Unified** — an overnight team of AI agents that triages GitHub issues, hands safe fixes to **Tirion**, checks the result with **SonarQube**, opens Draft PRs, and leaves a morning report and daily activity page.

## Submission checklist (rules mapped to this repo)

| Rule | Status | Where to verify |
| --- | --- | --- |
| Public GitHub repo, started during the hackathon | ✅ | https://github.com/forkedroads/nightagent (public, created 2026-12-21; first commits Dec 19–21, inside the Dec 17–23 window) |
| Open-source license | ✅ | [`LICENSE`](LICENSE) (MIT for the NightShift project in `forkedroads/nightagent`; the `forkedroads/flask` target fork keeps Flask's upstream BSD-3-Clause license) |
| README explains what the agents do and how to run them | ✅ | [`README.md`](README.md) + this file |
| No secrets committed | ✅ | `.env`, `keys/`, `.DS_Store`, `_site/`, `node_modules/`, `*.mp4` are gitignored and absent from the tree; secret-value and pattern scans passed before every push |
| Built with **Tirion** | ✅ | `src/providers/tirion.mjs`, `nightshift.config.json` (`providers.tirion`), `.github/workflows/issue-fix-video.yml` and `.github/workflows/night-shift-cron.yml` install the Tirion CLI, run `tirion auth set openrouter`, and use `AGENT_PROVIDER=tirion` for every issue fix / Night Shift coding task. Tirion also authored [`tests/errors.test.mjs`](tests/errors.test.mjs) in a live headless session (`runs/tirion-build.log`, session `sess_962806532aad4932`) |
| Agents run on **Omega** | ✅ | [`src/omega/night-shift-team.mjs`](src/omega/night-shift-team.mjs) uses `@future-agi/omega-core`: `defineWorkflow` + `AgentWorkflowRunner` + `OmegaRuntime` + `ToolRegistry` + `ProviderRegistry`, with a 4-agent team (triage → fixer → verifier → reporter) |
| SonarQube Cloud project linked; quality gate passes on `main` | ✅ | https://sonarcloud.io/dashboard?id=forkedroads_nightagent — gate **OK** on `main`, 0 open issues, new-code coverage **83.8%**, reliability/security/maintainability ratings **1.0**; scan runs on every push/PR via `.github/workflows/sonar.yml` |
| Agents read SonarQube results and act on them | ✅ | `verifier-agent` calls `check_sonar_gate`; on a failed gate it calls `retry_issue_with_tirion` once with the exact failure output, then re-checks the gate. `src/gatekeeper.mjs` polls SonarQube Cloud; honest `aborted_gate_failed` if still red |
| Unattended run for at least 6 hours, with a log in `runs/` | ✅ | `.github/workflows/night-shift-cron.yml` runs every 45 min (plus 01:00 UTC daily briefing) on the live target fork `forkedroads/flask`, commits `runs/` and `checkpoints/`; [`runs/night-shift.log`](runs/night-shift.log) spans **2026-12-20T01:26Z → 2026-12-21T18:55Z (>41 hours)** during the hackathon, and [`runs/omega-night-shift.log`](runs/omega-night-shift.log) shows the live Omega agent-team run |
| Pull-the-plug test | ✅ | `node scripts/pull-the-plug-drill.mjs --number <issue>` kills the Omega workflow with `SIGKILL` during the fix step, then resumes in a fresh process from `checkpoints/omega-drill-checkpoint.json`; completed nodes (`scan`, `collect`, `triage`, `route`) are not re-run (also covered by `tests/pipeline.test.mjs` → “resumes from the saved checkpoint without repeating completed steps”) |
| Demo video ≤ 3 minutes showing Tirion, agents at work, and pull-the-plug test | ✅ | https://youtu.be/1q7LqKnrIkM (2:53, Gemini TTS voiceover; storyboard and commands below) |
| Feedback form on Tirion and Omega | ⬜ to submit | Fill in on the WeMakeDevs project page when submitting |
| Bonus: best morning report | ✅/⬜ | Automatic 01:00 UTC `morning-briefing` on the daily activity site (honest outcomes, refused/escalated section, $0 cost); see https://forkedroads.github.io/flask/ |
| Bonus: social posts (X + LinkedIn tagging Sonar, Future AGI, WeMakeDevs) | ⬜ to post | Add links on the submission form |

> The live agents work on the public target repo **`forkedroads/flask`** (a fork of `pallets/flask`); this project repo (`forkedroads/nightagent`) is the source of truth, the SonarQube-connected project, and the submission repo. Both are public.

## How the two tools work together

```text
GitHub Actions (mirror drip / issue label / 45-min cron)
  → Omega AgentWorkflowRunner (crash-safe superstep checkpoints to checkpoints/omega-*.json)
      scan_issue → collect_issue → triage-agent
          → read_triage_decision
              ├─ proceed → fixer-agent → solve_issue_with_tirion (Tirion CLI edits + pytest + Draft PR)
              │              → verifier-agent → check_sonar_gate (SonarQube Cloud)
              │                    └─ failed → retry_issue_with_tirion (once) → check_sonar_gate again
              └─ escalate/refuse → skip fix/verify
          → reporter-agent → publish_result (comment + HyperFrames MP4 + activity entry)
  → 01:00 UTC morning-briefing → reports/morning-report-<date>.md + morning-briefing-<date>.mp4
```

### Omega team roles (`src/omega/night-shift-team.mjs`)

- **`triage-agent`** — calls `triage_issue` (Fast Screener + Advocate/Skeptic) and reports the decision.
- **`fixer-agent`** — hands the issue to **Tirion** via `solve_issue_with_tirion`.
- **`verifier-agent`** — reads **SonarQube** via `check_sonar_gate`; if red, sends the exact failure output back to Tirion once (`retry_issue_with_tirion`) and re-checks.
- **`reporter-agent`** — calls `publish_result` to upsert the marked comment, upload the video, record activity, and update Night Shift state.

**Live verified run (2026-12-21):** Night Shift cron tick on `forkedroads/flask` selected issue #12 → `triage-agent` decided proceed → `fixer-agent`/Tirion opened Draft PR #13 (tests passed, risk low) → `verifier-agent` checked SonarQube gate (`passed`, `OK`) → `reporter-agent` published the comment + video and recorded activity. Log: [`runs/omega-night-shift.log`](runs/omega-night-shift.log); Draft PR: https://github.com/forkedroads/flask/pull/13

Every superstep writes an Omega checkpoint atomically (`checkpoints/omega-*.json`); every event is logged to `runs/omega-night-shift.log` (raw JSONL events are also written alongside at runtime). Stage-level checkpoints (`checkpoints/omega-issue-<N>.json`) also make repeated tool calls idempotent.

## Run it

```bash
npm install
npm test                         # 56 tests
npm run test:coverage            # coverage/lcov.info (used by SonarQube)

# Local env (copy .env.example to .env; never commit .env or keys/)
node --env-file=.env src/shift.mjs omega-issue --number <N>
node --env-file=.env src/shift.mjs omega-night-shift --tick
node --env-file=.env src/shift.mjs omega-resume --checkpoint checkpoints/omega-issue-<N>-checkpoint.json

# Pull-the-plug drill (kills during fix, resumes in a fresh process)
node --env-file=.env scripts/pull-the-plug-drill.mjs --number <N>
```

GitHub Actions on `forkedroads/flask` runs the same Omega team:

- `issue-fix-video.yml` → `node src/shift.mjs omega-issue --number "$ISSUE_NUMBER"` on label `explain`, `/explain-video`, or `mirror-issue` dispatch.
- `night-shift-cron.yml` → `node src/shift.mjs omega-night-shift --tick` every 45 min (scans label `nightshift`), plus `morning-briefing` at 01:00 UTC through 2026-12-28.
- `pr-review-video.yml` → PR review + video (OpenCode event-driven pipeline).

## Demo video storyboard (≤ 3:00)

**Published demo video (2:53):** https://youtu.be/1q7LqKnrIkM

1. **0:00–0:20 — What it does.** Show README/HACKATHON diagram: overnight issue triage, Tirion fix, SonarQube gate, morning report.
2. **0:20–0:50 — Built with Tirion.** Show Tirion working on the project (terminal or desktop): e.g. `tirion --prompt ... --format result-json` or the recorded Tirion build log `runs/tirion-build.log`; point at `nightshift.config.json` `providers.tirion` and the workflows running `tirion auth set openrouter`.
3. **0:50–1:40 — Agents at work on Omega.** Open Actions run for `issue-fix-video.yml` or `night-shift-cron.yml`; show `runs/omega-night-shift.log` lines: `step triage started`, `step fix started`, `step verify`, `checkpoint after_superstep completed=[...]`, `step report`, and the SonarQube gate check (`check_sonar_gate` → `passed`/retry). Show the resulting comment + Draft PR + video on the fork.
4. **1:40–2:20 — Pull-the-plug test.** Run `node --env-file=.env scripts/pull-the-plug-drill.mjs --number <N>`; show the kill message (`killed during fix; saved checkpoint ... completed=[input, scan, collect, triage, route]`) and the fresh process resuming without repeating `collect`/`triage`; show `runs/omega-night-shift.log` resume line.
5. **2:20–2:50 — Morning report & SonarQube.** Show https://forkedroads.github.io/flask/ day page with Night Shift summary + Morning Report snapshot, and https://sonarcloud.io/dashboard?id=forkedroads_nightagent with quality gate **Passed** on `main`.
6. **2:50–3:00 — Close.** Public repo + license + logs + $0 cost.

## Notes for the submission form

- Repo: https://github.com/forkedroads/nightagent
- SonarQube Cloud project: https://sonarcloud.io/dashboard?id=forkedroads_nightagent
- 6-hour run log: `runs/night-shift.log` and `runs/omega-night-shift.log` in this repo (also committed on `forkedroads/flask`)
- Live daily activity site: https://forkedroads.github.io/flask/
- Project docs: https://forkedroads.github.io/nightagent/
- Feedback form: fill in on the WeMakeDevs project page.
