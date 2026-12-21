# Prerequisites & Account Setup (\$0 Cloud Stack)

Complete these steps before running the workflows or handing `SPEC.md` to your coding agent.

---

## 1. GitHub Setup (Public Repos = Unlimited Free Actions)

1. **Fork `pallets/flask`** to your personal GitHub account (`<your-username>/flask`).
2. **Enable Issues & Actions on your fork:**
   - **Settings → Features:** Check **Issues**.
   - **Actions tab:** Click **"I understand my workflows, go ahead and enable them."**
3. **Clear upstream's heavy CI workflows on your fork's `main`:**
   - Remove or disable Flask's existing `.github/workflows/*.yaml` files on your fork's `main` branch so opening demo PRs doesn't trigger 15 unrelated upstream CI jobs.
   - Copy `.github/workflows/*.yml` from this starter kit into your fork (or your separate submission repo).
4. **Create a Fine-Grained PAT (`FORK_GITHUB_TOKEN`)** if running across repos or using `scripts/mirror_issue.py`:
   - Scope **only** to `<your-username>/flask` with Read/Write on `Contents`, `Issues`, and `Pull requests`.
   - *(Inside GitHub Actions on the same repo, the built-in `GITHUB_TOKEN` already works once workflow `permissions:` are set.)*

---

## 2. OpenRouter API Key (\$0 `:free` Models)

1. Sign up at [OpenRouter](https://openrouter.ai/) and create an API key (`sk-or-...`).
2. **Enable free-tier privacy routing:** OpenRouter → **Settings → Privacy** → allow providers that may log prompts on `:free` endpoints. *(Only ever send public open-source code.)*
3. **Rate limits:**
   - Unfunded account: **20 RPM / 50 requests/day** across `:free` models.
   - Optional: Loading **\$10 once** raises the cap to **1,000 requests/day** while `:free` models still cost \$0/token.
4. Check [openrouter.ai/collections/free-models](https://openrouter.ai/collections/free-models) before running to confirm active slugs; `openrouter/free` is wired as the automatic fallback.

---

## 3. SonarQube Cloud (Free for Public Repos)

1. Sign up at [SonarQube Cloud](https://sonarcloud.io/) with GitHub.
2. Import your public repo(s) and keep the **default Quality Gate** unmodified.
3. Generate a token (**My Account → Security → Generate Tokens**) and note your `SONAR_ORG` and `SONAR_PROJECT_KEY`.

---

## 4. GitHub Actions Secrets

In your repo (**Settings → Secrets and variables → Actions → New repository secret**), add:
- `OPENROUTER_API_KEY`
- `SONAR_TOKEN`
- `SONAR_ORG`
- `SONAR_PROJECT_KEY`

---

## 5. Local / Runner Tooling Versions

Both GitHub Actions (`ubuntu-latest`) and any local/VM Night Shift run need:
- **Node.js `22.19+`** (satisfies both Omega's `>=22.18` and HyperFrames' `>=22.19` requirements)
- **Python `3.11+`** + `pytest`
- **FFmpeg + FFprobe** (`sudo apt-get install -y ffmpeg` on Ubuntu; `brew install ffmpeg` on macOS) — required for \$0 local `npx hyperframes render`
- **HyperFrames** — installed locally via `npm install` (pinned in `devDependencies`); run `npx hyperframes doctor` to verify Chrome/Chromium and FFmpeg are available
- **Omega CLI (default triage backend):** `npm i -g @future-agi/omega` — set `LLM_BACKEND=openrouter` in env to switch to the direct OpenRouter HTTP backend
- **Tirion CLI (for Night Shift mode):**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/tirioncode/tirion/main/install.sh | sh
  # Inside your repo, wire SonarQube:
  # tirion -> /config vortex
  ```
- **OpenCode CLI (for GitHub Actions mode):** installed automatically in the workflow YAML.
