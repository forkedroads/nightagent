import { resolveRoleModels } from "../config.mjs";
import { extractJson } from "../json.mjs";
import { createOmegaBackend } from "./backends/omega.mjs";
import { createOpenRouterBackend } from "./backends/openrouter.mjs";
import { LLMError } from "./errors.mjs";

const BACKEND_FACTORIES = {
  omega: createOmegaBackend,
  openrouter: createOpenRouterBackend,
};

function toLLMError(err, model) {
  if (err instanceof LLMError) {
    if (!err.model) err.model = model;
    return err;
  }
  const timedOut = err?.code === "ETIMEDOUT" || /\btimed out\b/i.test(err?.message || "");
  const stderr = typeof err?.stderr === "string" && err.stderr.trim() ? ` | stderr: ${err.stderr.trim().slice(0, 300)}` : "";
  return new LLMError(`${err?.message || String(err)}${stderr}`, {
    status: timedOut ? 408 : null,
    retryable: timedOut,
    model,
    cause: err,
  });
}

export function createLLM({ config, logger, deps = {} } = {}) {
  const backendName = config.llm.backend;
  const factory = deps.backends?.[backendName] || BACKEND_FACTORIES[backendName];
  if (!factory) throw new Error(`Unknown LLM backend '${backendName}'.`);
  const backend = factory({ config, logger, ...deps });

  async function completeText({ role, system, user }) {
    const chain = resolveRoleModels(config, role);
    let lastError = null;

    for (let index = 0; index < chain.length; index += 1) {
      const model = chain[index];
      try {
        const text = await backend.complete({ model, system, user });
        return { text, model };
      } catch (err) {
        const llmError = toLLMError(err, model);
        lastError = llmError;
        const next = chain[index + 1];
        if (!llmError.retryable || !next) throw llmError;
        logger?.warn?.(`[FALLBACK] ${model} -> ${next} (${llmError.message})`);
      }
    }
    throw lastError || new LLMError(`No models configured for role '${role}'.`);
  }

  async function completeJSON({ role, system, user }) {
    const { text, model } = await completeText({ role, system, user });
    let data;
    try {
      data = extractJson(text);
    } catch (err) {
      throw new LLMError(`Model '${model}' returned invalid JSON: ${err.message}`, { model, cause: err });
    }
    return { data, model, raw: text };
  }

  return { backend: backendName, completeText, completeJSON };
}
