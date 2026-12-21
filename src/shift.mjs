import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig } from "./config.mjs";
import { collectContext } from "./context.mjs";
import { isStepDone, loadCheckpoint, markStep, saveCheckpoint } from "./checkpoint.mjs";
import { createGatekeeper } from "./gatekeeper.mjs";
import { createGitHubClient } from "./github.mjs";
import { createLLM } from "./llm/index.mjs";
import { createLogger } from "./logger.mjs";
import {
  buildNightShiftActivityEntry,
  buildPipelineActivityEntry,
  loadDay,
  recordActivity,
  utcDateKey,
} from "./activity.mjs";
import { createProvider } from "./providers/index.mjs";
import { publishPipelineResult, uploadVideo } from "./publishers/github.mjs";
import { generateMorningReport, stateFromActivityDay } from "./reporter.mjs";
import { runTriage } from "./triage.mjs";
import { renderVideo } from "./video/hyperframes.mjs";

const SHIFT_STATE_RUN_ID = "night-shift-state";
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createDefaultDeps({ config, logger, env = process.env, cwd = process.cwd() }) {
  const github = createGitHubClient({
    token: config.secrets.githubToken,
    repo: config.targetRepo,
    apiUrl: config.githubApiUrl,
    uploadsUrl: config.githubUploadsUrl,
  });
  const llm = createLLM({ config, logger });
  const provider = createProvider({ config, logger, deps: { github, workdir: cwd, env } });
  const gatekeeper = createGatekeeper({ config, logger });
  return {
    github,
    llm,
    provider,
    gatekeeper,
    collectContext,
    runTriage,
    publishPipelineResult,
    recordActivity,
    renderVideoImpl: renderVideo,
    fsImpl: undefined,
  };
}

async function generateReportAndRecord({ config, logger, state, deps, dateKey, now }) {
  const report = await generateMorningReport({
    config,
    logger,
    state,
    date: dateKey,
    renderVideoImpl: deps.renderVideoImpl,
    fsImpl: deps.fsImpl,
  });
  let uploaded = null;
  try {
    uploaded = await uploadVideo({
      config,
      github: deps.github,
      logger,
      filePath: report.videoPath,
      assetName: `morning-briefing-${dateKey}.mp4`,
      fsImpl: deps.fsImpl,
    });
  } catch (err) {
    logger.warn(`Morning briefing upload failed: ${err.message}`);
  }
  try {
    const entry = buildNightShiftActivityEntry({
      repo: config.targetRepo,
      date: dateKey,
      shiftId: state.shiftId,
      state,
      reportPath: report.reportPath,
      videoAssetName: uploaded?.assetName,
      videoPath: report.videoPath,
      videoUrl: uploaded?.url,
      timestamp: now().toISOString(),
    });
    await deps.recordActivity({ config, logger, entry });
  } catch (err) {
    logger.warn(`Night shift activity recording failed: ${err.message}`);
  }
  return { ...report, uploaded };
}

async function runGateStep({ logger, state, context, result, gatekeeper, provider }) {
  if (state.type === "pr") {
    const gate = await gatekeeper.check({ pullRequestNumber: state.number, branch: context.headRef });
    return { result, gate, retryAttempted: false, outcome: "completed" };
  }

  async function evaluate() {
    if (result.testPassed === false) {
      return {
        status: "failed",
        gateStatus: "PYTEST_FAILED",
        failureOutput: `pytest failed:\n${result.testOutput || "(no output)"}`,
      };
    }
    return gatekeeper.check({ pullRequestNumber: result.draftPrNumber, branch: result.branch });
  }

  let gate = await evaluate();
  let retryAttempted = false;
  if (gate.status === "failed") {
    retryAttempted = true;
    logger.warn(
      `Gate failed (${gate.gateStatus || gate.status}); feeding exact failure output back to the coding agent for 1 retry: ${String(gate.failureOutput || gate.message || "").slice(0, 500)}`,
    );
    try {
      result = await provider.solveIssue(context, {
        retry: { feedback: gate.failureOutput || gate.message || "Quality gate failed.", previous: result },
      });
      gate = await evaluate();
    } catch (err) {
      logger.error(`Retry attempt failed: ${err.message}`);
      gate = {
        ...gate,
        status: "failed",
        failureOutput: `${gate.failureOutput || gate.message || ""}\nRetry error: ${err.message}`.trim(),
      };
    }
  }
  const outcome = gate.status === "failed" ? "aborted_gate_failed" : "completed";
  return { result, gate, retryAttempted, outcome };
}

export async function runMorningBriefing({ config, logger, deps = {}, date, now = () => new Date() }) {
  const briefingDate = date || utcDateKey(new Date(now().getTime() - 24 * 3600 * 1000));
  if (config.shift.briefingEndDate && briefingDate > config.shift.briefingEndDate) {
    logger.info(`Morning briefing skipped: ${briefingDate} is after ${config.shift.briefingEndDate}.`);
    return { skipped: true, date: briefingDate };
  }
  const fullDeps = { ...createDefaultDeps({ config, logger }), ...deps };
  const activityDir = config.activity?.dir || "activity";
  const day = loadDay(activityDir, briefingDate);
  const state = stateFromActivityDay(day, { date: briefingDate, maxFixesPerShift: config.shift.maxFixesPerShift });
  const report = await generateMorningReport({
    config,
    logger,
    state,
    date: briefingDate,
    renderVideoImpl: fullDeps.renderVideoImpl,
    fsImpl: fullDeps.fsImpl,
  });
  let uploaded = null;
  try {
    uploaded = await uploadVideo({
      config,
      github: fullDeps.github,
      logger,
      filePath: report.videoPath,
      assetName: `morning-briefing-${briefingDate}.mp4`,
      fsImpl: fullDeps.fsImpl,
    });
  } catch (err) {
    logger.warn(`Morning briefing upload failed: ${err.message}`);
  }
  try {
    const entry = buildNightShiftActivityEntry({
      repo: config.targetRepo,
      date: briefingDate,
      shiftId: state.shiftId,
      state,
      reportPath: report.reportPath,
      videoAssetName: uploaded?.assetName,
      videoPath: report.videoPath,
      videoUrl: uploaded?.url,
      timestamp: `${briefingDate}T23:59:59.000Z`,
    });
    await fullDeps.recordActivity({ config, logger, entry, date: briefingDate });
  } catch (err) {
    logger.warn(`Morning briefing activity recording failed: ${err.message}`);
  }
  logger.info(`Morning briefing for ${briefingDate} created: ${report.reportPath}`);
  return { skipped: false, date: briefingDate, ...report, uploaded };
}

export async function runPipeline({
  config,
  type,
  number,
  runId,
  resume = false,
  logger,
  deps = {},
  now = () => new Date(),
  options = {},
}) {
  const checkpointDir = config.paths.checkpoints;
  const fullDeps = { ...createDefaultDeps({ config, logger }), ...deps };
  let state = resume ? loadCheckpoint(runId, { dir: checkpointDir }) : null;
  if (resume && !state) throw new Error(`No checkpoint found for run '${runId}'.`);
  if (!state) {
    state = {
      runId,
      type,
      number: Number(number),
      status: "running",
      steps: {},
      startedAt: now().toISOString(),
      updatedAt: now().toISOString(),
    };
  }
  if (resume && state.status === "completed") {
    logger.info(`Run '${runId}' already completed; nothing to do.`);
    return state;
  }
  const itemType = state.type;
  const itemNumber = state.number;
  const save = (next) => {
    state = saveCheckpoint(runId, next, { dir: checkpointDir });
    return state;
  };

  if (!isStepDone(state, "collect")) {
    logger.info("Step 1: collecting context...");
    const context = await fullDeps.collectContext({
      config,
      github: fullDeps.github,
      type: itemType,
      number: itemNumber,
      logger,
    });
    state = save(markStep(state, "collect", "done", { output: context }));
  } else {
    logger.info("[SKIP] collect");
  }
  const context = state.steps.collect.output;

  if (!isStepDone(state, "triage")) {
    logger.info("Step 2: triaging item...");
    const triage = await fullDeps.runTriage({ type: itemType, context, llm: fullDeps.llm, logger });
    state = save(markStep(state, "triage", "done", { output: triage }));
    if (config.drillPause) {
      logger.warn("PAUSE_FOR_DRILL=1: paused after Step 2 checkpoint. Resume with: node src/shift.mjs resume <run-id>");
      state = save({ ...state, status: "paused_after_triage" });
      return state;
    }
  } else {
    logger.info("[SKIP] triage");
  }
  const triage = state.steps.triage.output;

  let finalStatus = "completed";
  let result = null;
  let gate = null;

  if (!triage.proceed) {
    logger.info(`Triage decision '${triage.decision}': skipping Steps 3-4 and jumping to publish.`);
    if (!state.steps.agent) state = markStep(state, "agent", "skipped", { reason: `triage:${triage.decision}` });
    if (!state.steps.gate) state = markStep(state, "gate", "skipped", { reason: `triage:${triage.decision}` });
    state = save(state);
  } else {
    if (options.budget && !options.budget.canFix()) {
      logger.warn("MAX_FIXES_PER_SHIFT budget exhausted; skipping issue fix for this tick.");
      state = save({ ...state, status: "skipped_budget" });
      return state;
    }

    if (!isStepDone(state, "agent")) {
      logger.info(`Step 3: running coding agent provider '${config.provider}'...`);
      try {
        const agentResult =
          itemType === "pr"
            ? await fullDeps.provider.reviewPullRequest(context)
            : await fullDeps.provider.solveIssue(context);
        result = agentResult;
        state = save(markStep(state, "agent", "done", { output: agentResult }));
      } catch (err) {
        state = save({ ...markStep(state, "agent", "error", { error: err.message }), status: "failed_agent" });
        throw err;
      }
    } else {
      logger.info("[SKIP] agent");
      result = state.steps.agent.output;
    }

    if (!isStepDone(state, "gate")) {
      logger.info("Step 4: checking quality gate...");
      const gateStep = await runGateStep({
        logger,
        state,
        context,
        result,
        gatekeeper: fullDeps.gatekeeper,
        provider: fullDeps.provider,
      });
      result = gateStep.result;
      gate = gateStep.gate;
      finalStatus = gateStep.outcome;
      if (gateStep.retryAttempted) {
        state = markStep(state, "agent", "done", { output: result });
      }
      state = save(
        markStep({ ...state, status: finalStatus }, "gate", "done", {
          output: { gate, retryAttempted: gateStep.retryAttempted, outcome: finalStatus },
        }),
      );
    } else {
      logger.info("[SKIP] gate");
      gate = state.steps.gate.output.gate;
      finalStatus = state.steps.gate.output.outcome || "completed";
    }
  }

  let publishExecuted = false;
  if (!isStepDone(state, "publish")) {
    logger.info("Step 5: rendering HyperFrames video and publishing comment...");
    const publish = await fullDeps.publishPipelineResult({
      config,
      github: fullDeps.github,
      logger,
      type: itemType,
      number: itemNumber,
      context,
      triage,
      result,
      gate,
      pipelineStatus: finalStatus,
      renderVideoImpl: fullDeps.renderVideoImpl,
      fsImpl: fullDeps.fsImpl,
    });
    state = save(markStep({ ...state, status: finalStatus }, "publish", "done", { output: publish }));
    publishExecuted = true;
  } else {
    logger.info("[SKIP] publish");
    if (state.status !== finalStatus) state = save({ ...state, status: finalStatus });
  }

  if (publishExecuted) {
    try {
      const entry = buildPipelineActivityEntry({
        repo: config.targetRepo,
        type: itemType,
        number: itemNumber,
        context,
        triage,
        result,
        gate,
        pipelineStatus: finalStatus,
        publish: state.steps.publish.output,
        timestamp: now().toISOString(),
      });
      await fullDeps.recordActivity({ config, logger, entry });
    } catch (err) {
      logger.warn(`Activity recording failed: ${err.message}`);
    }
  }

  logger.info(`Run '${runId}' finished with status '${finalStatus}'.`);
  return state;
}

export async function runNightShiftTick({
  config,
  logger,
  deps = {},
  now = () => new Date(),
  runIdOverride,
}) {
  const checkpointDir = config.paths.checkpoints;
  const fullDeps = { ...createDefaultDeps({ config, logger }), ...deps };
  const shiftDurationMs = config.shift.durationHours * 3600 * 1000;
  const current = now();
  const dateKey = utcDateKey(current);
  let state = loadCheckpoint(SHIFT_STATE_RUN_ID, { dir: checkpointDir });
  if (!state || current.getTime() - new Date(state.startedAt).getTime() >= shiftDurationMs) {
    state = {
      runId: SHIFT_STATE_RUN_ID,
      shiftId: `shift-${current.toISOString().slice(0, 13).replaceAll(":", "")}`,
      startedAt: current.toISOString(),
      updatedAt: current.toISOString(),
      fixesUsed: 0,
      maxFixesPerShift: config.shift.maxFixesPerShift,
      processed: [],
    };
    logger.info(`Starting new Night Shift window '${state.shiftId}'.`);
  }
  function persist(next) {
    state = saveCheckpoint(SHIFT_STATE_RUN_ID, next, { dir: checkpointDir });
    return state;
  }
  state = persist(state);

  const processedNumbers = new Set((state.processed || []).map((item) => item.number));
  const issues = (await fullDeps.github.listOpenIssues({ labels: config.shift.scanLabels, perPage: 50 })) || [];
  const candidates = issues.filter((issue) => !issue.pull_request && !processedNumbers.has(issue.number));

  if (candidates.length === 0) {
    logger.info("Night shift scan found no unprocessed labeled issues.");
    if (config.generateReport) {
      await generateReportAndRecord({
        config,
        logger,
        state,
        deps: fullDeps,
        dateKey,
        now,
      });
    }
    return { state, processedItem: null };
  }

  const issue = candidates[0];
  logger.info(`Night shift selected issue #${issue.number}: ${issue.title}`);
  const itemRunId = runIdOverride || `nightshift-issue-${issue.number}-${state.shiftId}`;
  const budget = { canFix: () => state.fixesUsed < config.shift.maxFixesPerShift };

  let pipelineState;
  try {
    pipelineState = await runPipeline({
      config,
      type: "issue",
      number: issue.number,
      runId: itemRunId,
      logger,
      deps: fullDeps,
      now,
      options: { budget },
    });
  } catch (err) {
    logger.error(`Pipeline failed for issue #${issue.number}: ${err.message}`);
    pipelineState = loadCheckpoint(itemRunId, { dir: checkpointDir }) || { status: "failed_agent", steps: {} };
  }

  const triageOut = pipelineState.steps?.triage?.output;
  const agentOut = pipelineState.steps?.agent?.output;
  const publishOut = pipelineState.steps?.publish?.output;
  const reachedAgent = Boolean(agentOut);
  const entry = {
    type: "issue",
    number: issue.number,
    title: issue.title,
    url: issue.html_url || "",
    status: pipelineState.status,
    decision: triageOut?.decision || null,
    risk: agentOut?.risk || triageOut?.risk || null,
    draftPrUrl: agentOut?.draftPrUrl || null,
    videoUrl: publishOut?.videoUrl || null,
    commentUrl: publishOut?.commentUrl || null,
    processedAt: now().toISOString(),
  };

  state = persist({
    ...state,
    processed: [...(state.processed || []), entry],
    fixesUsed: (state.fixesUsed || 0) + (reachedAgent ? 1 : 0),
  });
  logger.info(`Processed issue #${issue.number}: status=${pipelineState.status}`);

  if (config.generateReport) {
    try {
      await generateReportAndRecord({
        config,
        logger,
        state,
        deps: fullDeps,
        dateKey,
        now,
      });
    } catch (err) {
      logger.error(`Morning report generation failed: ${err.message}`);
    }
  }
  return { state, processedItem: entry };
}

export async function runNightShiftLoop({ config, logger, deps = {}, now = () => new Date(), sleep = defaultSleep }) {
  const fullDeps = { ...createDefaultDeps({ config, logger }), ...deps };
  const endTime = now().getTime() + config.shift.durationHours * 3600 * 1000;
  while (now().getTime() < endTime) {
    await runNightShiftTick({ config: { ...config, generateReport: false }, logger, deps: fullDeps, now });
    if (now().getTime() >= endTime) break;
    logger.info(`Sleeping ${config.shift.intervalMinutes} minutes until next tick.`);
    await sleep(config.shift.intervalMinutes * 60000);
  }
  const state = loadCheckpoint(SHIFT_STATE_RUN_ID, { dir: config.paths.checkpoints }) || {
    processed: [],
    fixesUsed: 0,
  };
  return generateReportAndRecord({
    config,
    logger,
    state,
    deps: fullDeps,
    dateKey: utcDateKey(now()),
    now,
  });
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  const positional = [];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--tick" || arg === "--drill" || arg === "--resume" || arg === "--help") {
      flags[arg.slice(2)] = true;
    } else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const value = rest[i + 1];
      flags[key] = value;
      i += 1;
    } else {
      positional.push(arg);
    }
  }
  return { command, flags, positional };
}

const USAGE = [
  "Usage:",
  "  node src/shift.mjs run-once --type pr|issue --number <N> [--run-id <id>]",
  "  node src/shift.mjs night-shift [--tick]",
  "  node src/shift.mjs omega-night-shift --tick [--date YYYY-MM-DD] [--checkpoint <file>]",
  "  node src/shift.mjs omega-issue --number <N> [--checkpoint <file>]",
  "  node src/shift.mjs omega-resume --checkpoint <file>",
  "  node src/shift.mjs morning-briefing [--date YYYY-MM-DD]",
  "  node src/shift.mjs resume <run-id>",
].join("\n");

export async function main(argv = process.argv.slice(2), { env = process.env, cwd = process.cwd() } = {}) {
  const { command, flags, positional } = parseArgs(argv);
  if (!command || command === "help" || flags.help) {
    console.log(USAGE);
    return 0;
  }
  const config = loadConfig({ env, cwd });
  const logger = createLogger({ file: path.join(config.paths.runs, "night-shift.log") });

  if (command === "run-once") {
    const type = flags.type;
    const number = Number(flags.number);
    if (!["pr", "issue"].includes(type) || !Number.isInteger(number) || number <= 0) {
      console.error(USAGE);
      return 1;
    }
    const runId = flags["run-id"] || `${type}-${number}`;
    await runPipeline({ config, type, number, runId, logger });
    return 0;
  }

  if (command === "resume") {
    const runId = positional[0];
    if (!runId) {
      console.error(USAGE);
      return 1;
    }
    const state = loadCheckpoint(runId, { dir: config.paths.checkpoints });
    if (!state) {
      console.error(`No checkpoint found for run '${runId}' in ${config.paths.checkpoints}/`);
      return 1;
    }
    await runPipeline({ config, type: state.type, number: state.number, runId, resume: true, logger });
    return 0;
  }

  if (command === "night-shift") {
    if (flags.tick) {
      await runNightShiftTick({ config, logger });
    } else {
      await runNightShiftLoop({ config, logger });
    }
    return 0;
  }

  if (command === "omega-night-shift") {
    const { runOmegaNightShift } = await import("./omega/night-shift-team.mjs");
    const result = await runOmegaNightShift({
      config,
      logger,
      mode: "tick",
      date: flags.date,
      checkpointFile: flags.checkpoint,
      resume: Boolean(flags.resume),
    });
    if (config.generateReport && result.status === "succeeded" && !flags.resume) {
      await runMorningBriefing({ config, logger, date: result.workflowInput?.date, now: () => new Date() });
    }
    return result.status === "succeeded" ? 0 : 1;
  }

  if (command === "omega-issue") {
    const number = Number(flags.number ?? positional[0]);
    if (!Number.isInteger(number) || number <= 0) {
      console.error(USAGE);
      return 1;
    }
    const { runOmegaNightShift } = await import("./omega/night-shift-team.mjs");
    const result = await runOmegaNightShift({
      config,
      logger,
      mode: "issue",
      issueNumber: number,
      drill: Boolean(flags.drill),
      checkpointFile: flags.checkpoint,
    });
    return result.status === "succeeded" ? 0 : 1;
  }

  if (command === "omega-resume") {
    const checkpointFile = flags.checkpoint;
    if (!checkpointFile) {
      console.error(USAGE);
      return 1;
    }
    const { runOmegaNightShift } = await import("./omega/night-shift-team.mjs");
    const result = await runOmegaNightShift({
      config,
      logger,
      checkpointFile,
      resume: true,
    });
    return result.status === "succeeded" ? 0 : 1;
  }

  if (command === "morning-briefing") {
    await runMorningBriefing({ config, logger, date: flags.date });
    return 0;
  }

  console.error(USAGE);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => {
      process.exitCode = code ?? 0;
    },
    (err) => {
      console.error(err?.stack || String(err));
      process.exitCode = 1;
    },
  );
}
