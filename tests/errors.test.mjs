import test from "node:test";
import assert from "node:assert/strict";

import { classifyCliError } from "../src/llm/errors.mjs";

const TAIL_MARKER_XYZ = "TAIL_MARKER_XYZ";

test("classifyCliError: HTTP 429 output returns retryable LLMError with status 429", () => {
  const output = "HTTP 429 Too Many Requests";
  const result = classifyCliError(output, 1);
  assert.ok(result instanceof Error);
  assert.strictEqual(result.name, "LLMError");
  assert.strictEqual(result.status, 429);
  assert.strictEqual(result.retryable, true);
});

test("classifyCliError: rate limit output returns retryable LLMError with status 429", () => {
  const output = "rate limit exceeded";
  const result = classifyCliError(output, 1);
  assert.ok(result instanceof Error);
  assert.strictEqual(result.name, "LLMError");
  assert.strictEqual(result.status, 429);
  assert.strictEqual(result.retryable, true);
});

test("classifyCliError: 'boom' exit code 2 returns non-retryable LLMError", () => {
  const output = "boom";
  const result = classifyCliError(output, 2);
  assert.ok(result instanceof Error);
  assert.strictEqual(result.name, "LLMError");
  assert.strictEqual(result.status, null);
  assert.strictEqual(result.retryable, false);
});

test("classifyCliError: long output truncates with beginning and ending preserved", () => {
  const longOutput = "START " + TAIL_MARKER_XYZ + " " + "A".repeat(800) + TAIL_MARKER_XYZ + " END";
  const result = classifyCliError(longOutput, 1);
  assert.ok(result instanceof Error);
  assert.strictEqual(result.name, "LLMError");
  // The excerpt function keeps beginning and ending when text > 800 chars
  // It should contain the beginning marker and the ending marker
  assert.match(result.message, new RegExp(`^CLI exited with code 1: START ${TAIL_MARKER_XYZ}`));
  assert.match(result.message, new RegExp(`${TAIL_MARKER_XYZ} END$`));
});