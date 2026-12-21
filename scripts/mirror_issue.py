#!/usr/bin/env python3
"""
Safely mirrors a real open issue from upstream pallets/flask onto your personal fork
to trigger .github/workflows/issue-fix-video.yml.
Uses Python 3 standard library only (zero pip dependencies).

Usage:
  GITHUB_TOKEN=<your_pat> python3 scripts/mirror_issue.py \
    --repo <your-username>/flask --upstream-issue 5645 --label explain
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request


def github_request(method: str, path: str, token: str | None = None, payload: dict | None = None) -> dict:
    url = f"https://api.github.com{path}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "nightshift-unified-mirror",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if data is not None:
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"GitHub API {method} {path} failed ({exc.code}): {body}") from exc


def main() -> int:
    parser = argparse.ArgumentParser(description="Mirror a real upstream pallets/flask issue onto your fork.")
    parser.add_argument("--repo", required=True, help="Target fork, e.g. your-username/flask")
    parser.add_argument("--upstream", default="pallets/flask", help="Upstream repo (default: pallets/flask)")
    parser.add_argument("--upstream-issue", type=int, required=True, help="Upstream issue number to mirror")
    parser.add_argument("--label", default="explain", help="Label to apply on fork (triggers issue-fix-video.yml)")
    parser.add_argument("--dry-run", action="store_true", help="Print payload without creating issue")
    args = parser.parse_args()

    if args.repo.lower().startswith("pallets/"):
        print("SAFETY ABORT: Never target upstream 'pallets/*'. Pass your own fork.", file=sys.stderr)
        return 1

    token = os.environ.get("GITHUB_TOKEN", "").strip()
    if not args.dry_run and not token:
        print("ERROR: Set GITHUB_TOKEN in your environment.", file=sys.stderr)
        return 1

    upstream_issue = github_request("GET", f"/repos/{args.upstream}/issues/{args.upstream_issue}", token or None)
    if "pull_request" in upstream_issue:
        print(f"ERROR: #{args.upstream_issue} is a Pull Request, not an Issue. Use scripts/mirror_pr.sh instead.", file=sys.stderr)
        return 1

    title = f"[Demo Replay #{args.upstream_issue}] {upstream_issue['title']}"
    body = (
        f"Mirrored from `{args.upstream}#{args.upstream_issue}` on personal fork `{args.repo}` "
        f"for automated issue triage, Draft PR, and HyperFrames video overview demo.\n\n---\n\n"
        f"{upstream_issue.get('body') or '(no description)'}"
    )

    if args.dry_run:
        print(f"[DRY-RUN] Would create issue on {args.repo} with label '{args.label}':\n  {title}")
        return 0

    created = github_request(
        "POST",
        f"/repos/{args.repo}/issues",
        token,
        {"title": title, "body": body, "labels": [args.label]},
    )
    print(f"Created mirrored issue: {created['html_url']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
