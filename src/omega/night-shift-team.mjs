import fs from "node:fs";
import path from "node:path";
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agentStep,
  createProviderFromModel,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
  workflowEdge,
} from "@future-agi/omega-core";
import { buildPipelineActivityEntry, utcDateKey } from "../activity.mjs";
import { atomicWriteJson, isStepDone, loadCheckpoint, markStep, saveCheckpoint } from "../checkpoint.mjs";
import { createDefaultDeps } from "../shift.mjs";

const SHIFT_STATE_RUN_ID = "night-shift-state";
const OMEGA_WORKFLOW_ID = "nightshift-omega-team";

function appendLine(filePath, line) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, `${line}\n`);
}

function eventLine(event) {
  switch (event.kind) {
    case "workflow.started":
      return `workflow started id=${event.workflowId} run=${event.workflowRunId}`;
    case "workflow.superstep.started":
      return `superstep ${event.superstep} nodes=[${(event.currentNodeIds || []).join(", ")}]`;
    case "workflow.step.started":
      return `step ${event.nodeId} started (${event.nodeKind})`;
    case "workflow.step.finished": {
      const status = event.step?.status || "finished";
      const attempt = event.step?.attempts ? ` attempts=${event.step.attempts}` : "";
      const content = typeof event.step?.output?.content === "string" ? event.step.output.content.trim().slice(0, 240) : "";
      return `step ${event.nodeId} ${status}${attempt}${content ? ` :: ${content}` : ""}`;
    }
    case "workflow.checkpointed":
      return `checkpoint ${event.checkpoint?.phase} superstep=${event.checkpoint?.superstep} completed=[${(event.checkpoint?.completedNodeIds || []).join(", ")}] next=[${(event.checkpoint?.nextNodeIds || []).join(", ")}]`;
    case "workflow.finished":
      return `workflow finished status=${event.status || "succeeded"} run=${event.workflowRunId}`;
    case "workflow.failed":
      return `workflow failed run=${event.workflowRunId} error=${event.error || "unknown"}`;
    default:
      return `${event.kind}${event.nodeId ? ` step=${event.nodeId}` : ""}`;
  }
}

function summaryResult(result) {
  if (!result || typeof result !== "object") return result;
  return {
    draftPrNumber: result.draftPrNumber ?? null,
    draftPrUrl: result.draftPrUrl ?? null,
    branch: result.branch ?? null,
    testPassed: result.testPassed ?? null,
    risk: result.risk ?? null,
    problemSummary: result.problemSummary ?? null,
    skipped: Boolean(result.skipped),
    reason: result.reason ?? null,
  };
}

export function createOmegaNightShiftTeam({
  config,
  logger,
  deps = {},
  now = () => new Date(),
  input = {},
  checkpointFile,
  logFile,
  eventsFile,
}) {
  const fullDeps = { ...createDefaultDeps({ config, logger }), ...deps };
  const checkpointPath =
    checkpointFile ||
    path.join(
      config.paths.checkpoints,
      input.mode === "issue" && input.issueNumber ? `omega-issue-${input.issueNumber}-checkpoint.json` : "omega-night-shift-checkpoint.json",
    );
  const omegaLog = logFile || path.join(config.paths.runs, "omega-night-shift.log");
  const omegaEvents = eventsFile || path.join(config.paths.runs, "omega-night-shift-events.jsonl");
  const drillHang = Boolean(input.drill) && process.env.OMEGA_DRILL_HANG === "fix";

  const stageIdFor = (number) => `omega-issue-${Number(number)}`;

  function loadStage(number) {
    const runId = stageIdFor(number);
    return (
      loadCheckpoint(runId, { dir: config.paths.checkpoints }) || {
        runId,
        type: "issue",
        number: Number(number),
        status: "running",
        steps: {},
        startedAt: now().toISOString(),
        updatedAt: now().toISOString(),
      }
    );
  }

  function saveStage(state) {
    return saveCheckpoint(state.runId, state, { dir: config.paths.checkpoints });
  }

  function loadShiftState() {
    const current = now();
    const durationMs = config.shift.durationHours * 3600 * 1000;
    let state = loadCheckpoint(SHIFT_STATE_RUN_ID, { dir: config.paths.checkpoints });
    if (!state || current.getTime() - new Date(state.startedAt).getTime() >= durationMs) {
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
    return saveCheckpoint(SHIFT_STATE_RUN_ID, state, { dir: config.paths.checkpoints });
  }

  async function ensureCollect(number) {
    let stage = loadStage(number);
    if (isStepDone(stage, "collect")) return stage.steps.collect.output;
    logger.info("Step 1: collecting context...");
    try {
      const context = await fullDeps.collectContext({ config, github: fullDeps.github, type: "issue", number, logger });
      stage = saveStage(markStep(stage, "collect", "done", { output: context }));
      return context;
    } catch (err) {
      saveStage(markStep(stage, "collect", "error", { error: err.message }));
      throw err;
    }
  }

  async function ensureTriage(number) {
    let stage = loadStage(number);
    if (isStepDone(stage, "triage")) return stage.steps.triage.output;
    const context = await ensureCollect(number);
    stage = loadStage(number);
    logger.info("Step 2: triaging item...");
    try {
      const triage = await fullDeps.runTriage({ type: "issue", context, llm: fullDeps.llm, logger });
      stage = saveStage(markStep(stage, "triage", "done", { output: triage }));
      return triage;
    } catch (err) {
      saveStage(markStep(stage, "triage", "error", { error: err.message }));
      throw err;
    }
  }

  async function ensureSolved(number) {
    let stage = loadStage(number);
    if (isStepDone(stage, "agent")) return stage.steps.agent.output;
    if (stage.steps.agent?.status === "skipped") return stage.steps.agent.output;
    const triage = await ensureTriage(number);
    if (!triage.proceed) {
      const skipped = { skipped: true, reason: `triage:${triage.decision}` };
      stage = saveStage(markStep(stage, "agent", "skipped", { reason: skipped.reason, output: skipped }));
      return skipped;
    }
    const shiftState = loadShiftState();
    if (input.mode !== "issue" && (shiftState.fixesUsed || 0) >= config.shift.maxFixesPerShift) {
      logger.warn("MAX_FIXES_PER_SHIFT budget exhausted; skipping issue fix for this tick.");
      const skipped = { skipped: true, reason: "budget", status: "skipped_budget" };
      stage = saveStage({
        ...markStep(stage, "agent", "skipped", { reason: "budget", output: skipped }),
        status: "skipped_budget",
      });
      return skipped;
    }
    const context = stage.steps.collect.output;
    logger.info(`Step 3: running coding agent provider '${config.provider}'...`);
    try {
      const result = await fullDeps.provider.solveIssue(context);
      stage = saveStage(markStep(stage, "agent", "done", { output: result }));
      return result;
    } catch (err) {
      saveStage({ ...markStep(stage, "agent", "error", { error: err.message }), status: "failed_agent" });
      throw err;
    }
  }

  async function retrySolve(number, feedback) {
    let stage = loadStage(number);
    if (stage.retryAttempted) return { retried: false, reason: "retry already used", result: stage.steps.agent?.output || null };
    const previous = stage.steps.agent?.output;
    if (!previous) return { retried: false, reason: "no previous fix" };
    const context = stage.steps.collect.output;
    logger.warn(
      `Gate failed; feeding exact failure output back to the coding agent for 1 retry: ${String(feedback || "").slice(0, 500)}`,
    );
    const result = await fullDeps.provider.solveIssue(context, {
      retry: { feedback: feedback || "Quality gate failed.", previous },
    });
    stage = loadStage(number);
    stage = { ...markStep(stage, "agent", "done", { output: result }), retryAttempted: true };
    saveStage(stage);
    return { retried: true, result };
  }

  async function evaluateGateFor(number) {
    let stage = loadStage(number);
    const cached = stage.steps.gate?.output;
    if (cached?.finalized) return cached;
    const triage = await ensureTriage(number);
    if (!triage.proceed) {
      const out = {
        gate: { status: "skipped", gateStatus: "TRIAGE_SKIPPED" },
        retryAttempted: false,
        finalized: true,
        outcome: "completed",
      };
      stage = saveStage(markStep(stage, "gate", "skipped", { reason: `triage:${triage.decision}`, output: out }));
      return out;
    }
    const solved = await ensureSolved(number);
    if (solved?.skipped) {
      const out = {
        gate: { status: "skipped", gateStatus: "SKIPPED_BUDGET" },
        retryAttempted: false,
        finalized: true,
        outcome: "skipped_budget",
      };
      stage = saveStage(markStep(stage, "gate", "skipped", { reason: solved.reason, output: out }));
      return out;
    }
    const result = stage.steps.agent?.output || solved;
    let gate;
    if (result.testPassed === false) {
      gate = {
        status: "failed",
        gateStatus: "PYTEST_FAILED",
        failureOutput: `pytest failed:\n${result.testOutput || "(no output)"}`,
      };
    } else {
      gate = await fullDeps.gatekeeper.check({ pullRequestNumber: result.draftPrNumber, branch: result.branch });
    }
    const retryAttempted = Boolean(stage.retryAttempted);
    const finalized = gate.status !== "failed" || retryAttempted;
    const outcome = gate.status === "failed" ? "aborted_gate_failed" : "completed";
    const out = { gate, retryAttempted, finalized, outcome };
    stage = saveStage(markStep(stage, "gate", "done", { output: out }));
    return out;
  }

  async function ensurePublished(number) {
    let stage = loadStage(number);
    if (isStepDone(stage, "publish")) return stage.steps.publish.output;
    const triage = await ensureTriage(number);
    const context = stage.steps.collect.output;
    let result = null;
    let gate = null;
    let finalStatus = "completed";
    if (triage.proceed) {
      const agentStatus = stage.steps.agent?.status;
      if (agentStatus === "error" || (!stage.steps.agent?.output && agentStatus !== "skipped")) {
        finalStatus = "failed_agent";
      } else if (agentStatus === "skipped" || stage.steps.agent?.output?.skipped) {
        finalStatus = "skipped_budget";
      } else {
        result = stage.steps.agent.output;
        const gateOut = await evaluateGateFor(number);
        gate = gateOut?.gate || null;
        if (gate?.status === "failed") finalStatus = "aborted_gate_failed";
      }
    }
    let publishOutput = { skipped: true, reason: finalStatus === "completed" ? "not_published" : finalStatus };
    if (finalStatus !== "skipped_budget" && finalStatus !== "failed_agent") {
      logger.info("Step 5: rendering HyperFrames video and publishing comment...");
      const publish = await fullDeps.publishPipelineResult({
        config,
        github: fullDeps.github,
        logger,
        type: "issue",
        number,
        context,
        triage,
        result,
        gate,
        pipelineStatus: finalStatus,
        renderVideoImpl: fullDeps.renderVideoImpl,
        fsImpl: fullDeps.fsImpl,
      });
      publishOutput = publish;
      try {
        const entry = buildPipelineActivityEntry({
          repo: config.targetRepo,
          type: "issue",
          number,
          context,
          triage,
          result,
          gate,
          pipelineStatus: finalStatus,
          publish,
          timestamp: now().toISOString(),
        });
        await fullDeps.recordActivity({ config, logger, entry });
      } catch (err) {
        logger.warn(`Activity recording failed: ${err.message}`);
      }
    }
    stage = loadStage(number);
    stage = saveStage(markStep({ ...stage, status: finalStatus }, "publish", "done", { output: publishOutput }));
    const shiftState = loadShiftState();
    const reachedAgent = stage.steps.agent?.status === "done" && Boolean(stage.steps.agent?.output);
    const already = (shiftState.processed || []).some((item) => item.number === number);
    if (!already) {
      const entry = {
        type: "issue",
        number,
        title: context.title || "",
        url: context.htmlUrl || "",
        status: finalStatus,
        decision: triage?.decision || null,
        risk: result?.risk || triage?.risk || null,
        draftPrUrl: result?.draftPrUrl || null,
        videoUrl: publishOutput.videoUrl || null,
        commentUrl: publishOutput.commentUrl || null,
        processedAt: now().toISOString(),
      };
      saveCheckpoint(
        SHIFT_STATE_RUN_ID,
        {
          ...shiftState,
          processed: [...(shiftState.processed || []), entry],
          fixesUsed: (shiftState.fixesUsed || 0) + (reachedAgent && input.mode !== "issue" ? 1 : 0),
        },
        { dir: config.paths.checkpoints },
      );
    }
    return {
      status: finalStatus,
      decision: triage?.decision || null,
      draftPrUrl: result?.draftPrUrl || null,
      videoUrl: publishOutput.videoUrl || null,
      commentUrl: publishOutput.commentUrl || null,
      title: context.title || "",
      gate: gate ? { status: gate.status, gateStatus: gate.gateStatus } : null,
    };
  }

  const objectSchema = (properties, required = []) => ({
    type: "object",
    properties,
    required,
    additionalProperties: false,
  });

  function requireIssueNumber(value) {
    const number = Number(value);
    if (!Number.isInteger(number) || number <= 0) throw new Error(`Invalid issueNumber '${value}'.`);
    return number;
  }

  const scanIssueTool = tool({
    name: "scan_issue",
    description: "Start or continue a Night Shift window and select the next unprocessed issue (or a specific issue).",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string" },
        issueNumber: { type: ["number", "string", "null"] },
        date: { type: ["string", "null"] },
        drill: { type: "boolean" },
      },
      additionalProperties: true,
    },
    execute: async (args = {}) => {
      const state = loadShiftState();
      const requested = args.issueNumber;
      let issue = null;
      if (requested !== null && requested !== undefined && requested !== "") {
        issue = await fullDeps.github.getIssue(Number(requested));
      } else {
        const processedNumbers = new Set((state.processed || []).map((item) => item.number));
        const issues = (await fullDeps.github.listOpenIssues({ labels: config.shift.scanLabels, perPage: 50 })) || [];
        const candidates = issues.filter((item) => !item.pull_request && !processedNumbers.has(item.number));
        issue = candidates[0] || null;
        if (issue) logger.info(`Night shift selected issue #${issue.number}: ${issue.title}`);
        else logger.info("Night shift scan found no unprocessed labeled issues.");
      }
      return {
        shiftId: state.shiftId,
        date: args.date || utcDateKey(now()),
        fixesUsed: state.fixesUsed || 0,
        maxFixesPerShift: config.shift.maxFixesPerShift,
        issue: issue
          ? {
              number: issue.number,
              title: issue.title || "",
              htmlUrl: issue.html_url || "",
              labels: (issue.labels || []).map((label) => (typeof label === "string" ? label : label.name)).filter(Boolean),
            }
          : null,
      };
    },
  });

  const collectIssueTool = tool({
    name: "collect_issue",
    description: "Collect the issue body, comments and repository tree for an issue.",
    inputSchema: objectSchema({ issueNumber: { type: "integer" } }, ["issueNumber"]),
    execute: async ({ issueNumber }) => {
      const number = requireIssueNumber(issueNumber);
      const context = await ensureCollect(number);
      return { issueNumber: number, title: context.title, htmlUrl: context.htmlUrl, labels: context.labels };
    },
  });

  const triageIssueTool = tool({
    name: "triage_issue",
    description: "Run the Night Shift triage pipeline (Fast Screener + Advocate/Skeptic) for an issue.",
    inputSchema: objectSchema({ issueNumber: { type: "integer" } }, ["issueNumber"]),
    execute: async ({ issueNumber }) => {
      const number = requireIssueNumber(issueNumber);
      const triage = await ensureTriage(number);
      return {
        issueNumber: number,
        decision: triage.decision,
        proceed: Boolean(triage.proceed),
        risk: triage.risk || null,
        confidence: triage.confidence ?? null,
        rationale: triage.rationale || triage.reason || "",
      };
    },
  });

  const routeTool = tool({
    name: "read_triage_decision",
    description: "Read the triage decision for an issue to route the workflow.",
    inputSchema: objectSchema({ issueNumber: { type: "integer" } }, ["issueNumber"]),
    execute: async ({ issueNumber }) => {
      const number = requireIssueNumber(issueNumber);
      const triage = await ensureTriage(number);
      return { issueNumber: number, decision: triage.decision, proceed: Boolean(triage.proceed), risk: triage.risk || null };
    },
  });

  const solveIssueTool = tool({
    name: "solve_issue_with_tirion",
    description: "Hand the issue to Tirion (coding agent) to patch, test and open a Draft PR.",
    inputSchema: objectSchema({ issueNumber: { type: "integer" } }, ["issueNumber"]),
    execute: async ({ issueNumber }) => {
      const number = requireIssueNumber(issueNumber);
      await ensureTriage(number);
      if (drillHang) {
        const marker = process.env.OMEGA_DRILL_MARKER || path.join(config.paths.runs, "drill-fix-started.marker");
        fs.mkdirSync(path.dirname(marker), { recursive: true });
        fs.writeFileSync(
          marker,
          `${JSON.stringify({ issueNumber: number, checkpoint: checkpointPath, at: new Date().toISOString() })}\n`,
        );
        await new Promise(() => {
          setInterval(() => {}, 1000);
        });
      }
      const result = await ensureSolved(number);
      return summaryResult(result);
    },
  });

  const checkSonarGateTool = tool({
    name: "check_sonar_gate",
    description: "Read the SonarQube quality gate result for the Draft PR created for an issue.",
    inputSchema: objectSchema({ issueNumber: { type: "integer" } }, ["issueNumber"]),
    execute: async ({ issueNumber }) => {
      const number = requireIssueNumber(issueNumber);
      const out = await evaluateGateFor(number);
      return {
        issueNumber: number,
        status: out.gate?.status || "unknown",
        gateStatus: out.gate?.gateStatus || null,
        failureOutput: out.gate?.failureOutput || null,
        retryAttempted: out.retryAttempted,
        finalized: out.finalized,
        outcome: out.outcome,
      };
    },
  });

  const retryIssueTool = tool({
    name: "retry_issue_with_tirion",
    description: "Hand a failed quality gate back to Tirion once with the exact failure output.",
    inputSchema: objectSchema(
      { issueNumber: { type: "integer" }, feedback: { type: "string" } },
      ["issueNumber", "feedback"],
    ),
    execute: async ({ issueNumber, feedback }) => {
      const number = requireIssueNumber(issueNumber);
      const retry = await retrySolve(number, feedback);
      return { issueNumber: number, ...retry, result: summaryResult(retry.result) };
    },
  });

  const publishResultTool = tool({
    name: "publish_result",
    description: "Publish the issue comment/video, record activity, and update the Night Shift state.",
    inputSchema: objectSchema({ issueNumber: { type: "integer" } }, ["issueNumber"]),
    execute: async ({ issueNumber }) => {
      const number = requireIssueNumber(issueNumber);
      return ensurePublished(number);
    },
  });

  const idleTool = tool({
    name: "log_idle",
    description: "Record that the Night Shift scan found no unprocessed issues.",
    inputSchema: { type: "object", additionalProperties: true },
    execute: async () => ({ status: "idle", date: input.date || utcDateKey(now()) }),
  });

  const modelSpec =
    deps.omegaModel ||
    config.omega?.model ||
    config.models?.triage?.fast?.[0] ||
    "openrouter:nvidia/nemotron-3.5-lightning:free";
  const omegaProvider =
    deps.omegaProvider ||
    createProviderFromModel(modelSpec, {
      apiKey: config.secrets?.openrouterApiKey,
      env: process.env,
      timeoutMs: config.llm?.requestTimeoutMs,
      providerDefaults: false,
    });
  const modelId = omegaProvider.id || modelSpec;

  const agents = [
    {
      id: "triage-agent",
      name: "Night Shift Triage Agent",
      instructions:
        "You are the Night Shift triage agent. Call the triage_issue tool exactly once with the issueNumber from the request. After the tool returns, reply with one sentence naming the decision and whether to proceed. Do not call other tools.",
      model: modelId,
      tools: ["triage_issue"],
    },
    {
      id: "fixer-agent",
      name: "Night Shift Coding Agent",
      instructions:
        "You are the Night Shift coding agent. Call solve_issue_with_tirion with the issueNumber from the request. After the tool returns, reply with the Draft PR URL and status, or say it was skipped. Do not call other tools.",
      model: modelId,
      tools: ["solve_issue_with_tirion"],
    },
    {
      id: "verifier-agent",
      name: "Night Shift Verifier Agent",
      instructions:
        "You are the Night Shift verifier. Call check_sonar_gate with the issueNumber from the request. If the result has status 'failed' and retryAttempted false, call retry_issue_with_tirion with issueNumber and feedback set to failureOutput, then call check_sonar_gate once more. Otherwise stop. Reply with the final status and gateStatus. Do not call other tools.",
      model: modelId,
      tools: ["check_sonar_gate", "retry_issue_with_tirion"],
    },
    {
      id: "reporter-agent",
      name: "Night Shift Reporter Agent",
      instructions:
        "You are the Night Shift reporter. Call publish_result with the issueNumber from the request. Then reply with a concise honest summary: decision, status, Draft PR link if any, and whether anything needs human attention. Do not call other tools.",
      model: modelId,
      tools: ["publish_result"],
    },
  ];

  const workflow = defineWorkflow({
    id: OMEGA_WORKFLOW_ID,
    name: "NightShift Omega Agent Team",
    description:
      "Omega agent team: scan -> collect -> triage agent -> Tirion fix agent -> SonarQube verifier agent -> reporter agent, with crash-safe checkpoints.",
    steps: [
      inputStep("input"),
      toolStep("scan", scanIssueTool, {
        arguments: {
          mode: "{{input.mode}}",
          issueNumber: "{{input.issueNumber}}",
          date: "{{input.date}}",
          drill: "{{input.drill}}",
        },
      }),
      toolStep("collect", collectIssueTool, { arguments: { issueNumber: "{{nodes.scan.content.issue.number}}" } }),
      agentStep("triage", agents[0], {
        input: "Triage issue #{{nodes.scan.content.issue.number}}: {{nodes.scan.content.issue.title}}",
        retry: { maxAttempts: 2, backoffMs: 500 },
      }),
      toolStep("route", routeTool, { arguments: { issueNumber: "{{nodes.scan.content.issue.number}}" } }),
      agentStep("fix", agents[1], {
        input: "Fix issue #{{nodes.scan.content.issue.number}} using Tirion via solve_issue_with_tirion.",
        retry: { maxAttempts: 2, backoffMs: 500 },
      }),
      agentStep("verify", agents[2], {
        input: "Verify the fix for issue #{{nodes.scan.content.issue.number}} with SonarQube.",
        retry: { maxAttempts: 2, backoffMs: 500 },
      }),
      agentStep("report", agents[3], {
        input:
          "Publish and report on issue #{{nodes.scan.content.issue.number}} (triage decision: {{nodes.route.content.decision}}).",
        retry: { maxAttempts: 2, backoffMs: 500 },
      }),
      toolStep("idle", idleTool),
      outputStep("final"),
    ],
    edges: [
      workflowEdge("input", "scan"),
      workflowEdge("scan", "collect", { condition: { path: "output.content.issue.number", exists: true } }),
      workflowEdge("scan", "idle", { condition: { path: "output.content.issue.number", exists: false } }),
      workflowEdge("collect", "triage"),
      workflowEdge("triage", "route"),
      workflowEdge("route", "fix", { condition: { path: "output.content.proceed", equals: true } }),
      workflowEdge("route", "report", { condition: { path: "output.content.proceed", equals: false } }),
      workflowEdge("fix", "verify"),
      workflowEdge("verify", "report"),
      workflowEdge("report", "final"),
      workflowEdge("idle", "final"),
    ],
  }).workflow;

  const toolRegistry = new ToolRegistry();
  for (const definition of [
    scanIssueTool,
    collectIssueTool,
    triageIssueTool,
    routeTool,
    solveIssueTool,
    checkSonarGateTool,
    retryIssueTool,
    publishResultTool,
    idleTool,
  ]) {
    toolRegistry.register(definition);
  }

  function onEvent(event) {
    if (event.kind === "workflow.model.stream") return;
    const ts = new Date().toISOString();
    appendLine(omegaLog, `[${ts}] [OMEGA] ${eventLine(event)}`);
    appendLine(omegaEvents, JSON.stringify({ loggedAt: ts, ...event }));
    if (event.kind === "workflow.step.finished") {
      logger.info(`[OMEGA] step ${event.nodeId} ${event.step?.status || "finished"}`);
    } else if (event.kind === "workflow.started") {
      logger.info(`[OMEGA] workflow started run=${event.workflowRunId}`);
    } else if (event.kind === "workflow.finished" || event.kind === "workflow.failed") {
      logger.info(`[OMEGA] ${event.kind.split(".")[1]} run=${event.workflowRunId}`);
    }
    if (event.kind === "workflow.checkpointed") {
      atomicWriteJson(checkpointPath, {
        workflowRunId: event.workflowRunId,
        workflowId: event.workflowId,
        savedAt: ts,
        checkpoint: event.checkpoint,
      });
      logger.info(
        `[OMEGA] checkpoint superstep=${event.checkpoint?.superstep} completed=[${(event.checkpoint?.completedNodeIds || []).join(",")}] next=[${(event.checkpoint?.nextNodeIds || []).join(",")}]`,
      );
    }
  }

  const runtime = new OmegaRuntime({ tools: toolRegistry, providers: new ProviderRegistry().register(omegaProvider) });
  const runner = new AgentWorkflowRunner({ runtime, agents, onEvent, journal: false });

  async function run(workflowInput = input) {
    appendLine(omegaLog, `[${new Date().toISOString()}] [OMEGA] run mode=${workflowInput.mode} issue=${workflowInput.issueNumber ?? "-"} date=${workflowInput.date} model=${modelId}`);
    const out = await runner.run(workflow, { input: workflowInput, metadata: { nightshiftMode: workflowInput.mode } });
    return out;
  }

  async function resume() {
    const saved = JSON.parse(fs.readFileSync(checkpointPath, "utf8"));
    const checkpoint = saved.checkpoint;
    const workflowInput = checkpoint.state.input;
    appendLine(
      omegaLog,
      `[${new Date().toISOString()}] [OMEGA] resume checkpoint=${path.basename(checkpointPath)} completed=[${(checkpoint.completedNodeIds || []).join(",")}] next=[${(checkpoint.nextNodeIds || []).join(",")}]`,
    );
    const out = await runner.resume(workflow, { input: workflowInput, metadata: { nightshiftMode: workflowInput.mode } }, { checkpoint });
    return out;
  }

  return {
    workflow,
    runner,
    checkpointPath,
    omegaLog,
    omegaEvents,
    run,
    resume,
    tools: {
      scanIssueTool,
      collectIssueTool,
      triageIssueTool,
      routeTool,
      solveIssueTool,
      checkSonarGateTool,
      retryIssueTool,
      publishResultTool,
      idleTool,
    },
    agents,
  };
}

export async function runOmegaNightShift({
  config,
  logger,
  deps = {},
  now = () => new Date(),
  mode = "tick",
  issueNumber = null,
  date = null,
  drill = false,
  checkpointFile,
  resume = false,
}) {
  const normalizedIssue = issueNumber !== null && issueNumber !== undefined && issueNumber !== "" ? Number(issueNumber) : null;
  const checkpointPath =
    checkpointFile ||
    path.join(
      config.paths.checkpoints,
      mode === "issue" && normalizedIssue ? `omega-issue-${normalizedIssue}-checkpoint.json` : "omega-night-shift-checkpoint.json",
    );
  let workflowInput;
  if (resume) {
    if (!fs.existsSync(checkpointPath)) throw new Error(`No Omega checkpoint found at ${checkpointPath}`);
    const saved = JSON.parse(fs.readFileSync(checkpointPath, "utf8"));
    workflowInput = saved.checkpoint.state.input;
  } else {
    workflowInput = {
      mode,
      issueNumber: normalizedIssue,
      date: date || utcDateKey(now()),
      drill: Boolean(drill),
    };
    if (fs.existsSync(checkpointPath)) fs.rmSync(checkpointPath, { force: true });
  }
  const team = createOmegaNightShiftTeam({
    config,
    logger,
    deps,
    now,
    input: workflowInput,
    checkpointFile: checkpointPath,
  });
  const out = resume ? await team.resume() : await team.run(workflowInput);
  if (out.status !== "succeeded") {
    logger.error(`Omega Night Shift workflow ended with status '${out.status}'.`);
  } else {
    logger.info(`Omega Night Shift workflow finished successfully (${workflowInput.mode}${workflowInput.issueNumber ? ` #${workflowInput.issueNumber}` : ""}).`);
  }
  return { ...out, workflowInput, checkpointPath, omegaLog: team.omegaLog, omegaEvents: team.omegaEvents };
}
