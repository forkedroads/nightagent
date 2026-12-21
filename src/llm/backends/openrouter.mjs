import { toOmegaCliModel } from "../../config.mjs";
import { isRetryableStatus, LLMError } from "../errors.mjs";

export function createOpenRouterBackend({ config, fetchImpl = fetch } = {}) {
  return {
    name: "openrouter",
    async complete({ model, system, user }) {
      const slug = toOmegaCliModel(model);
      const messages = [];
      if (system) messages.push({ role: "system", content: system });
      messages.push({ role: "user", content: user });

      let res;
      try {
        res = await fetchImpl(`${config.llm.openrouterBaseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.secrets?.openrouterApiKey || ""}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "https://github.com/nightshift-unified",
            "X-Title": "NightShift Unified",
          },
          body: JSON.stringify({
            model: slug,
            messages,
            response_format: { type: "json_object" },
          }),
          signal: AbortSignal.timeout(config.llm.requestTimeoutMs),
        });
      } catch (err) {
        throw new LLMError(`OpenRouter request failed: ${err.message}`, { model, cause: err });
      }

      if (!res.ok) {
        const text = typeof res.text === "function" ? await res.text().catch(() => "") : "";
        throw new LLMError(`OpenRouter returned HTTP ${res.status}: ${String(text).slice(0, 300)}`, {
          status: res.status,
          retryable: isRetryableStatus(res.status),
          model,
        });
      }
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        throw new LLMError("OpenRouter response missing message content.", { model });
      }
      return content;
    },
  };
}
