#!/usr/bin/env bash
set -euo pipefail

# Safely mirrors an OPEN PR from upstream pallets/flask onto your personal fork
# to trigger .github/workflows/pr-review-video.yml.
# Usage: bash scripts/mirror_pr.sh <your-github-username> <PR_NUMBER> "<PR Title>"

GH_USER="${1:-}"
PR_NUM="${2:-}"
PR_TITLE="${3:-Demo Replay of pallets/flask#${PR_NUM}}"

if [[ -z "$GH_USER" || -z "$PR_NUM" ]]; then
  echo "Usage: bash scripts/mirror_pr.sh <your-github-username> <PR_NUMBER> [\"PR Title\"]"
  exit 1
fi

GH_USER_LC="$(printf '%s' "${GH_USER}" | tr '[:upper:]' '[:lower:]')"
if [[ "${GH_USER_LC}" == "pallets" ]]; then
  echo "SAFETY ABORT: Never run this against upstream 'pallets'. Pass your own GitHub username."
  exit 1
fi

if ! git remote get-url upstream >/dev/null 2>&1; then
  git remote add upstream https://github.com/pallets/flask.git
fi

BRANCH="demo-pr-${PR_NUM}"
echo "Fetching upstream pallets/flask PR #${PR_NUM} into branch ${BRANCH}..."
git fetch upstream "pull/${PR_NUM}/head:${BRANCH}"
git push -f origin "${BRANCH}"

echo "Opening PR on ${GH_USER}/flask (base: main)..."
gh pr create \
  --repo "${GH_USER}/flask" \
  --base main \
  --head "${BRANCH}" \
  --title "[Demo Replay] ${PR_TITLE}" \
  --body "Replaying \`pallets/flask#${PR_NUM}\` on personal fork \`${GH_USER}/flask\` to trigger automated code review + HyperFrames video overview."

echo "Done! Check the Actions tab on https://github.com/${GH_USER}/flask/actions"
