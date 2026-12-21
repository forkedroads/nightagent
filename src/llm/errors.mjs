export class LLMError extends Error {
  constructor(message, { status = null, retryable = false, model = null, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = "LLMError";
    this.status = status;
    this.retryable = retryable;
    this.model = model;
  }
}

export function isRetryableStatus(status) {
  return status === 429 || status === 402 || status === 404;
}

export function classifyCliError(output, exitCode, model) {
  const text = String(output || "").replace(/\u001b\[[0-9;]*m/g, "");
  const statusMatch = text.match(/\b(429|402|404|408|500|502|503|504)\b/);
  if (statusMatch) {
    const status = Number(statusMatch[1]);
    return new LLMError(`CLI returned HTTP ${status}: ${text.slice(0, 500)}`, { status, retryable: true, model });
  }
  if (
    /rate.?limit|too many requests|quota exceeded|free usage limit|usage limit reached|free-limit|model.*not found|no endpoints found|model.*unavailable|temporarily|overloaded|unavailable|provider returned error|timed? ?out|ECONNRESET|ETIMEDOUT|no user-visible content|returned no.*content|empty content|provider ended|model provider/i.test(
      text,
    )
  ) {
    return new LLMError(`CLI model unavailable: ${text.slice(0, 500)}`, { status: 429, retryable: true, model });
  }
  return new LLMError(`CLI exited with code ${exitCode}: ${text.slice(0, 500)}`, {
    status: null,
    retryable: false,
    model,
  });
}
