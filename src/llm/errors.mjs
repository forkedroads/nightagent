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

function excerpt(text, maxChars = 800) {
  if (text.length <= maxChars) return text;
  const half = Math.floor((maxChars - 20) / 2);
  return `${text.slice(0, half)}\n...[truncated]...\n${text.slice(-half)}`;
}

export function classifyCliError(output, exitCode, model) {
  const text = String(output || "").replace(/\u001b\[[0-9;]*m/g, "");
  const statusMatch = text.match(/\b(429|402|404|408|500|502|503|504)\b/);
  if (statusMatch) {
    const status = Number(statusMatch[1]);
    return new LLMError(`CLI returned HTTP ${status}: ${excerpt(text)}`, { status, retryable: true, model });
  }
  if (
    /rate.?limit|too many requests|quota exceeded|free usage limit|usage limit reached|free-limit|model.*not found|no endpoints found|model.*unavailable|temporarily|overloaded|unavailable|provider returned error|timed? ?out|ECONNRESET|ETIMEDOUT|no user-visible content|returned no.*content|empty content|provider ended|model provider/i.test(
      text,
    )
  ) {
    return new LLMError(`CLI model unavailable: ${excerpt(text)}`, { status: 429, retryable: true, model });
  }
  return new LLMError(`CLI exited with code ${exitCode}: ${excerpt(text)}`, {
    status: null,
    retryable: false,
    model,
  });
}
