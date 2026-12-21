import { createOpenCodeProvider } from "./opencode.mjs";
import { createTirionProvider } from "./tirion.mjs";

const PROVIDER_FACTORIES = {
  opencode: createOpenCodeProvider,
  tirion: createTirionProvider,
};

export function createProvider({ config, logger, deps = {} }) {
  const factory = PROVIDER_FACTORIES[config.provider];
  if (!factory) throw new Error(`Unknown AGENT_PROVIDER '${config.provider}'.`);
  return factory({ config, logger, deps });
}
