import { createCodingProvider } from "./agent.mjs";

export function createTirionProvider({ config, logger, deps = {} }) {
  return createCodingProvider({ kind: "tirion", config, logger, deps });
}
