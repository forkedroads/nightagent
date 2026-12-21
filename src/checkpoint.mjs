import fs from "node:fs";
import path from "node:path";

const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function assertRunId(runId) {
  const value = String(runId || "");
  if (!RUN_ID_PATTERN.test(value) || value.includes("..")) {
    throw new Error(`Invalid run id '${runId}'. Use letters, numbers, dots, dashes or underscores.`);
  }
  return value;
}

export function checkpointPath(runId, dir = "checkpoints") {
  return path.join(dir, `${assertRunId(runId)}.json`);
}

export function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  const payload = `${JSON.stringify(data, null, 2)}\n`;
  try {
    fs.writeFileSync(tmpPath, payload, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Best-effort cleanup only.
    }
    throw err;
  }
}

export function saveCheckpoint(runId, state, { dir = "checkpoints" } = {}) {
  const file = checkpointPath(runId, dir);
  const nextState = { ...state, runId: assertRunId(runId), updatedAt: new Date().toISOString() };
  atomicWriteJson(file, nextState);
  return nextState;
}

export function loadCheckpoint(runId, { dir = "checkpoints" } = {}) {
  const file = checkpointPath(runId, dir);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function isStepDone(state, stepName) {
  return state?.steps?.[stepName]?.status === "done";
}

export function markStep(state, stepName, status, payload = {}) {
  return {
    ...state,
    steps: {
      ...state.steps,
      [stepName]: { status, ...payload },
    },
  };
}
