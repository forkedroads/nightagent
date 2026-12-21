/**
 * Shared Data Contracts for NightShift Unified Pipeline.
 * Both providers/opencode.mjs and providers/tirion.mjs MUST return objects
 * conforming to these schemas so video/hyperframes.mjs and publishers/github.mjs
 * stay 100% provider-agnostic.
 */

export const VALID_VERDICTS = ["approve", "comment", "request_changes", "quarantine_slop"];
export const VALID_RISKS = ["low", "med", "high"];

/**
 * Validates a 3-to-5 scene storyboard array consumed by video/hyperframes.mjs.
 * Each scene: { title, badge, durationSec, bullets: string[], codeSnippet?: string }
 */
export function validateStoryboard(scenes) {
  if (!Array.isArray(scenes) || scenes.length < 2 || scenes.length > 6) {
    throw new Error("Storyboard must contain between 2 and 6 scenes.");
  }
  for (const [idx, scene] of scenes.entries()) {
    if (!scene?.title || typeof scene.title !== "string") {
      throw new Error(`Scene ${idx} missing string 'title'.`);
    }
    if (!Array.isArray(scene.bullets) || scene.bullets.length === 0) {
      throw new Error(`Scene ${idx} must have a non-empty 'bullets' array.`);
    }
    const dur = Number(scene.durationSec ?? 8);
    if (!Number.isFinite(dur) || dur < 3 || dur > 20) {
      throw new Error(`Scene ${idx} has invalid 'durationSec': ${scene.durationSec}`);
    }
  }
  return true;
}

/**
 * Validates PR Code Review output (Workflow 1).
 */
export function validateReviewResult(result) {
  if (!result || typeof result !== "object") {
    throw new Error("ReviewResult must be an object.");
  }
  if (!VALID_VERDICTS.includes(result.verdict)) {
    throw new Error(`Invalid verdict '${result.verdict}'. Expected one of: ${VALID_VERDICTS.join(", ")}`);
  }
  if (!VALID_RISKS.includes(result.risk)) {
    throw new Error(`Invalid risk '${result.risk}'. Expected one of: ${VALID_RISKS.join(", ")}`);
  }
  if (typeof result.summary !== "string" || result.summary.trim().length === 0) {
    throw new Error("ReviewResult requires a non-empty 'summary'.");
  }
  if (!Array.isArray(result.findings)) {
    throw new Error("ReviewResult requires a 'findings' array.");
  }
  validateStoryboard(result.storyboard);
  return result;
}

/**
 * Validates Issue Explainer + Fix + Draft PR output (Workflow 2).
 */
export function validateIssueFixResult(result) {
  if (!result || typeof result !== "object") {
    throw new Error("IssueFixResult must be an object.");
  }
  if (!VALID_RISKS.includes(result.risk)) {
    throw new Error(`Invalid risk '${result.risk}'. Expected one of: ${VALID_RISKS.join(", ")}`);
  }
  for (const field of ["problemSummary", "rootCause", "proposedSolution"]) {
    if (typeof result[field] !== "string" || result[field].trim().length === 0) {
      throw new Error(`IssueFixResult missing non-empty '${field}'.`);
    }
  }
  if (typeof result.patchApplied !== "boolean") {
    throw new Error("IssueFixResult requires boolean 'patchApplied'.");
  }
  validateStoryboard(result.storyboard);
  return result;
}
