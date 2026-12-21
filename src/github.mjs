export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

export function createGitHubClient({
  token,
  repo,
  apiUrl = "https://api.github.com",
  uploadsUrl = "https://uploads.github.com",
  fetchImpl = fetch,
}) {
  if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    throw new Error("GitHub client requires repo in owner/name format.");
  }
  const [owner] = repo.split("/");

  async function request(
    urlOrPath,
    { method = "GET", body, accept = "application/vnd.github+json", contentType, raw = false, baseUrl = apiUrl } = {},
  ) {
    const url = /^https?:\/\//.test(urlOrPath) ? urlOrPath : `${baseUrl}${urlOrPath}`;
    const headers = {
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "nightshift-unified",
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    let payload;
    if (body !== undefined) {
      if (Buffer.isBuffer(body) || body instanceof Uint8Array) {
        payload = body;
        headers["Content-Type"] = contentType || "application/octet-stream";
      } else {
        payload = JSON.stringify(body);
        headers["Content-Type"] = contentType || "application/json";
      }
    }

    const res = await fetchImpl(url, { method, headers, body: payload });
    const text = typeof res.text === "function" ? await res.text() : "";
    if (!res.ok) {
      throw new GitHubError(
        `GitHub API ${method} ${urlOrPath} failed (${res.status}): ${String(text).slice(0, 400)}`,
        res.status,
      );
    }
    if (res.status === 204) return null;
    if (raw) return text;
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  return {
    repo,
    owner,
    request,
    getRepo: () => request(`/repos/${repo}`),
    getIssue: (number) => request(`/repos/${repo}/issues/${number}`),
    listIssueComments: (number) => request(`/repos/${repo}/issues/${number}/comments?per_page=100`),
    createIssueComment: (number, body) =>
      request(`/repos/${repo}/issues/${number}/comments`, { method: "POST", body: { body } }),
    updateIssueComment: (commentId, body) =>
      request(`/repos/${repo}/issues/comments/${commentId}`, { method: "PATCH", body: { body } }),
    getPullRequest: (number) => request(`/repos/${repo}/pulls/${number}`),
    listPullRequestFiles: (number) => request(`/repos/${repo}/pulls/${number}/files?per_page=100`),
    getPullRequestDiff: (number) =>
      request(`/repos/${repo}/pulls/${number}`, { accept: "application/vnd.github.v3.diff", raw: true }),
    listOpenIssues: ({ labels = [], perPage = 50 } = {}) => {
      const params = new URLSearchParams({
        state: "open",
        per_page: String(perPage),
        sort: "created",
        direction: "asc",
      });
      if (labels.length > 0) params.set("labels", labels.join(","));
      return request(`/repos/${repo}/issues?${params.toString()}`);
    },
    createPullRequest: ({ title, head, base, body, draft = true }) =>
      request(`/repos/${repo}/pulls`, { method: "POST", body: { title, head, base, body, draft } }),
    findOpenPullByHead: async (branch) => {
      const params = new URLSearchParams({ state: "open", head: `${owner}:${branch}` });
      const pulls = await request(`/repos/${repo}/pulls?${params.toString()}`);
      return Array.isArray(pulls) && pulls.length > 0 ? pulls[0] : null;
    },
    getReleaseByTag: async (tag) => {
      try {
        return await request(`/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
      } catch (err) {
        if (err instanceof GitHubError && err.status === 404) return null;
        throw err;
      }
    },
    createRelease: ({ tag, name, body, target }) =>
      request(`/repos/${repo}/releases`, {
        method: "POST",
        body: { tag_name: tag, name, body, target_commitish: target },
      }),
    listReleaseAssets: (releaseId) => request(`/repos/${repo}/releases/${releaseId}/assets?per_page=100`),
    deleteReleaseAsset: (assetId) => request(`/repos/${repo}/releases/assets/${assetId}`, { method: "DELETE" }),
    uploadReleaseAsset: (releaseId, name, buffer, contentType = "video/mp4") =>
      request(`/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`, {
        method: "POST",
        body: buffer,
        contentType,
        baseUrl: uploadsUrl,
      }),
  };
}
