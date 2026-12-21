import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { toOmegaCliModel } from "../../config.mjs";
import { extractJson } from "../../json.mjs";
import { runCommand } from "../../process.mjs";
import { classifyCliError, LLMError } from "../errors.mjs";

export function createOmegaBackend({
  config,
  spawnImpl,
  runCommandImpl = runCommand,
  fsImpl = fs,
  tmpRoot = os.tmpdir(),
} = {}) {
  return {
    name: "omega",
    async complete({ model, system, user }) {
      const slug = toOmegaCliModel(model);
      const prompt = system ? `${system}\n\n${user}` : user;
      const workDir = await fsImpl.promises.mkdtemp(path.join(tmpRoot, "nightshift-omega-"));
      try {
        const env = {
          ...process.env,
          CI: "true",
          DO_NOT_TRACK: "1",
          OMEGA_NO_UPDATE_CHECK: "1",
        };
        if (config.secrets?.openrouterApiKey) env.OPENROUTER_API_KEY = config.secrets.openrouterApiKey;
        let result;
        try {
          result = await runCommandImpl(
            config.llm.omegaBin,
            [
              "chat",
              "--backend",
              "openrouter",
              "--model",
              slug,
              "--json",
              "--lean",
              "--max-turns",
              "1",
              "--max-retries",
              "0",
              "--no-learning",
              "--no-memory-blocks",
              "--no-forge-tools",
              "--no-learned-skills",
              "--preaction-deny",
              prompt,
            ],
            {
              cwd: workDir,
              env,
              timeoutMs: config.llm.requestTimeoutMs,
              spawnImpl,
            },
          );
        } catch (err) {
          if (err?.code === "ETIMEDOUT" || /\btimed out\b/i.test(err?.message || "")) {
            throw new LLMError(
              `Omega timed out after ${config.llm.requestTimeoutMs}ms for model '${model}': ${String(err.stderr || "").trim().slice(0, 300)}`,
              { status: 408, retryable: true, model, cause: err },
            );
          }
          throw err;
        }
        if (result.code !== 0) {
          const diagnostic = `${result.stderr || ""}\n${result.stdout || ""}`
            .split("\n")
            .filter((line) => !line.includes("REDUCED (directory trust)"))
            .join("\n")
            .trim();
          throw classifyCliError(diagnostic, result.code, model);
        }
        let receipt;
        try {
          receipt = extractJson(result.stdout);
        } catch (err) {
          throw new LLMError(`Omega returned non-JSON output: ${err.message}`, { model, cause: err });
        }
        const content =
          typeof receipt === "string"
            ? receipt
            : (receipt.content ?? receipt.result ?? receipt.text ?? receipt.message);
        if (typeof content !== "string" || !content.trim()) {
          const receiptError = typeof receipt?.error === "string" ? receipt.error : "Omega returned empty content.";
          throw classifyCliError(receiptError, 1, model);
        }
        return content;
      } finally {
        await fsImpl.promises.rm(workDir, { recursive: true, force: true });
      }
    },
  };
}
