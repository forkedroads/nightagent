function truncate(value, maxChars) {
  const text = String(value ?? "");
  if (!Number.isFinite(maxChars) || maxChars <= 0 || text.length <= maxChars) {
    return { text, truncated: false };
  }
  return { text: `${text.slice(0, maxChars)}\n... [truncated ${text.length - maxChars} chars]`, truncated: true };
}

function fallbackDiffFromFiles(files) {
  return files
    .map((file) => `diff --git a/${file.filename} b/${file.filename}\n${file.patch || "(no patch available)"}`)
    .join("\n");
}

function summarizeTree(entries, maxEntries) {
  const items = Array.isArray(entries) ? entries : [];
  const lines = items.slice(0, maxEntries).map((entry) => `${entry.type === "tree" ? "dir " : "file"} ${entry.path}`);
  if (items.length > maxEntries) lines.push(`... [${items.length - maxEntries} more entries]`);
  return lines.join("\n");
}

export async function collectPullRequestContext({ config, github, number, logger }) {
  const pr = await github.getPullRequest(number);
  const files = (await github.listPullRequestFiles(number)) || [];

  let diff = "";
  try {
    diff = await github.getPullRequestDiff(number);
  } catch (err) {
    logger?.warn?.(`Could not fetch PR diff (${err.message}); reconstructing from file patches.`);
    diff = fallbackDiffFromFiles(files);
  }

  const truncated = truncate(diff, config.limits.maxDiffChars);
  const fileList = files.slice(0, config.limits.maxFiles).map((file) => ({
    filename: file.filename,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    patch: truncate(file.patch || "", config.limits.maxFilePatchChars).text,
  }));

  return {
    type: "pr",
    number: Number(number),
    title: pr.title || "",
    body: pr.body || "",
    author: pr.user?.login || "unknown",
    baseRef: pr.base?.ref || "main",
    headRef: pr.head?.ref || "",
    headSha: pr.head?.sha || "",
    htmlUrl: pr.html_url || "",
    draft: Boolean(pr.draft),
    stats: {
      changedFiles: pr.changed_files ?? files.length,
      additions: pr.additions ?? 0,
      deletions: pr.deletions ?? 0,
    },
    files: fileList,
    filesTruncated: files.length > fileList.length,
    diff: truncated.text,
    diffTruncated: truncated.truncated,
  };
}

export async function collectIssueContext({ config, github, number, logger }) {
  const issue = await github.getIssue(number);
  const comments = (await github.listIssueComments(number)) || [];

  let treeSummary = "(repository tree unavailable)";
  try {
    const repoInfo = await github.getRepo();
    const tree = await github.request(
      `/repos/${github.repo}/git/trees/${encodeURIComponent(repoInfo.default_branch || "main")}?recursive=1`,
    );
    treeSummary = summarizeTree(tree?.tree, config.limits.maxFiles);
  } catch (err) {
    logger?.warn?.(`Could not fetch repository tree: ${err.message}`);
  }

  const labels = (issue.labels || []).map((label) => (typeof label === "string" ? label : label.name)).filter(Boolean);
  const relevantComments = comments.filter((comment) => {
    const body = String(comment.body || "");
    const login = String(comment.user?.login || "").toLowerCase();
    if (/^\s*\/(explain-video|review-video)\b/i.test(body)) return false;
    if (comment.user?.type === "Bot" || login === "github-actions" || login === "github-actions[bot]") return false;
    if (body.includes("<!-- nightshift:")) return false;
    return true;
  });
  const recentComments = relevantComments.slice(-config.limits.maxComments).map((comment) => ({
    author: comment.user?.login || "unknown",
    body: truncate(comment.body || "", config.limits.maxCommentChars).text,
  }));

  return {
    type: "issue",
    number: Number(number),
    title: issue.title || "",
    body: truncate(issue.body || "", config.limits.maxIssueBodyChars).text,
    labels,
    author: issue.user?.login || "unknown",
    htmlUrl: issue.html_url || "",
    comments: recentComments,
    treeSummary,
  };
}

export async function collectContext({ config, github, type, number, logger }) {
  if (type === "pr") return collectPullRequestContext({ config, github, number, logger });
  if (type === "issue") return collectIssueContext({ config, github, number, logger });
  throw new Error(`Unsupported item type '${type}'. Expected 'pr' or 'issue'.`);
}
