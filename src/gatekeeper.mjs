const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatFailure(data) {
  const projectStatus = data?.projectStatus || {};
  const failing = (projectStatus.conditions || []).filter((condition) => condition.status === "ERROR");
  const lines = [`SonarQube Quality Gate '${projectStatus.name || "default"}' failed (status ERROR).`];
  for (const condition of failing) {
    lines.push(
      `- ${condition.metricKey}: actual ${condition.actualValue} (operator ${condition.comparator}, threshold ${condition.errorThreshold})`,
    );
  }
  return lines.join("\n");
}

export function createGatekeeper({
  config,
  logger,
  fetchImpl = fetch,
  sleep = defaultSleep,
  now = () => Date.now(),
} = {}) {
  const sonar = config.sonar;

  async function fetchGate({ branch, pullRequestNumber }) {
    const params = new URLSearchParams({ projectKey: sonar.projectKey });
    if (pullRequestNumber) params.set("pullRequest", String(pullRequestNumber));
    else if (branch) params.set("branch", branch);
    const url = `${sonar.host.replace(/\/$/, "")}/api/qualitygates/project_status?${params.toString()}`;
    return fetchImpl(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${sonar.token}`,
      },
    });
  }

  async function check({ branch, pullRequestNumber } = {}) {
    if (!sonar.projectKey || !sonar.token) {
      const message = "SonarQube not configured (missing SONAR_PROJECT_KEY or SONAR_TOKEN).";
      if (sonar.required) {
        return { status: "failed", gateStatus: "NOT_CONFIGURED", failureOutput: message, message };
      }
      return { status: "skipped_not_configured", gateStatus: "NOT_CONFIGURED", message };
    }

    const startedAt = now();
    let lastError = "no analysis found";
    let polls = 0;

    while (true) {
      polls += 1;
      try {
        const res = await fetchGate({ branch, pullRequestNumber });
        if (res.status === 404) {
          lastError = "no analysis found for this branch/PR (404)";
        } else if (!res.ok) {
          const text = typeof res.text === "function" ? await res.text().catch(() => "") : "";
          if (res.status === 401 || res.status === 403) {
            return {
              status: "failed",
              gateStatus: "ERROR",
              failureOutput: `SonarQube authentication failed (${res.status}): ${String(text).slice(0, 300)}`,
              polls,
            };
          }
          lastError = `SonarQube HTTP ${res.status}: ${String(text).slice(0, 200)}`;
        } else {
          const data = await res.json();
          const projectStatus = data?.projectStatus || {};
          const gateStatus = projectStatus.status || "NONE";
          if (gateStatus === "OK" || gateStatus === "WARN") {
            return {
              status: "passed",
              gateStatus,
              conditions: projectStatus.conditions || [],
              polls,
            };
          }
          if (gateStatus === "ERROR") {
            return {
              status: "failed",
              gateStatus,
              failureOutput: formatFailure(data),
              conditions: projectStatus.conditions || [],
              polls,
            };
          }
          lastError = "SonarQube reports no analysis yet (NONE)";
        }
      } catch (err) {
        lastError = `SonarQube request error: ${err.message}`;
      }

      if (now() - startedAt >= sonar.pollTimeoutMs) break;
      await sleep(sonar.pollIntervalMs);
    }

    const message = `SonarQube analysis unavailable after ${polls} poll(s): ${lastError}`;
    logger?.warn?.(message);
    if (sonar.required) {
      return { status: "failed", gateStatus: "NONE", failureOutput: message, message, polls };
    }
    return { status: "skipped_no_analysis", gateStatus: "NONE", message, polls };
  }

  return { check };
}
