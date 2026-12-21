import { createCodingProvider } from "./agent.mjs";

export function createOpenCodeProvider({ config, logger, deps = {} }) {
  return createCodingProvider({ kind: "opencode", config, logger, deps });
}
