#!/usr/bin/env node
/**
 * Pull-the-plug drill for the Omega Night Shift agent team.
 *
 * Runs the real Omega workflow in a child process with the fixer agent paused after the triage
 * checkpoint, kills the child with SIGKILL, then resumes in a fresh process from the saved Omega
 * checkpoint. Completed steps (scan, collect, triage, route) are not repeated.
 *
 * Usage:
 *   node scripts/pull-the-plug-drill.mjs --number <issue> [--checkpoint checkpoints/omega-drill-checkpoint.json]
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

function flag(name, fallback) {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
}

const issueNumber = Number(flag("--number", process.env.ISSUE_NUMBER || "0"));
if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
  console.error("Usage: node scripts/pull-the-plug-drill.mjs --number <issue> [--checkpoint <file>]");
  process.exit(1);
}
const checkpointFile = path.resolve(ROOT, flag("--checkpoint", "checkpoints/omega-drill-checkpoint.json"));
const markerFile = path.join(ROOT, "runs", "omega-drill-fix-started.marker");
const shiftScript = path.join(ROOT, "src", "shift.mjs");

function runNode(nodeArgs, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [shiftScript, ...nodeArgs], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: "inherit",
    });
    child.on("close", (code, signal) => resolve({ code, signal }));
  });
}

function waitForFile(filePath, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (fs.existsSync(filePath)) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timed out waiting for ${filePath}`));
      }
    }, 100);
  });
}

fs.mkdirSync(path.dirname(checkpointFile), { recursive: true });
fs.mkdirSync(path.dirname(markerFile), { recursive: true });
fs.rmSync(checkpointFile, { force: true });
fs.rmSync(markerFile, { force: true });

console.log(`[drill] starting Omega workflow for issue #${issueNumber} (will kill during fix)`);
const child = spawn(
  process.execPath,
  [shiftScript, "omega-issue", "--number", String(issueNumber), "--checkpoint", checkpointFile, "--drill"],
  {
    cwd: ROOT,
    env: { ...process.env, OMEGA_DRILL_HANG: "fix", OMEGA_DRILL_MARKER: markerFile },
    stdio: "inherit",
  },
);
await waitForFile(markerFile);
child.kill("SIGKILL");
await new Promise((resolve) => child.once("close", resolve));

if (!fs.existsSync(checkpointFile)) {
  console.error(`[drill] no checkpoint written at ${checkpointFile}`);
  process.exit(1);
}
const saved = JSON.parse(fs.readFileSync(checkpointFile, "utf8"));
console.log(
  `[drill] killed during fix; saved checkpoint phase=${saved.checkpoint.phase} completed=[${(saved.checkpoint.completedNodeIds || []).join(", ")}] next=[${(saved.checkpoint.nextNodeIds || []).join(", ")}]`,
);
console.log("[drill] resuming in a fresh process...");
const resumed = await runNode(["omega-resume", "--checkpoint", checkpointFile], { OMEGA_DRILL_HANG: "" });
console.log(`[drill] resume exited ${resumed.code ?? resumed.signal}`);
process.exit(resumed.code ?? 1);
