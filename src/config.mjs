import fs from "node:fs";
import path from "node:path";

export const VALID_PROVIDERS = ["opencode", "tirion"];
export const VALID_LLM_BACKENDS = ["omega", "openrouter"];

export const DEFAULT_CONFIG = {
  provider: "opencode",
  llm: {
    backend: "omega",
    omegaBin: "omega",
    openrouterBaseUrl: "https://openrouter.ai/api/v1",
    requestTimeoutMs: 180000,
  },
  models: {
    triage: {
      fast: [
        "openrouter:nvidia/nemotron-3.5-lightning:free",
        "openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
      ],
      deep: [
        "openrouter:nvidia/nemotron-3.5-lightning:free",
        "openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
        "openrouter:recursive/flint-v1.1:free",
      ],
      skeptic: [
        "openrouter:nvidia/nemotron-3.5-lightning:free",
        "openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
        "openrouter:recursive/flint-v1.1:free",
      ],
    },
    codingAgent: ["openrouter/recursive/flint-v1.1:free"],
    fallback: "openrouter:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  },
  providers: {
    opencode: {
      bin: "opencode",
      args: ["run", "--standalone", "--auto", "--model", "{model}", "{prompt}"],
      models: ["openrouter/nvidia/nemotron-3.5-lightning:free", "openrouter/recursive/flint-v1.1:free"],
      timeoutMs: 300000,
    },
    tirion: {
      bin: "tirion",
      args: [
        "--prompt",
        "{prompt}",
        "--prompt-permission-mode",
        "fail-on-ask",
        "--format",
        "result-json",
        "--timeout",
        "300",
        "--build-base-model",
        "{model}",
      ],
      env: {
        TIRION_BUILD_PROVIDER_PROFILE: "openrouter",
      },
      models: ["openrouter/recursive/flint-v1.1:free"],
      timeoutMs: 330000,
    },
  },
  shift: {
    intervalMinutes: 45,
    durationHours: 6,
    maxFixesPerShift: 2,
    scanLabels: ["nightshift"],
    itemsPerTick: 1,
    briefingEndDate: "2026-12-28",
  },
  sonar: {
    host: "https://sonarcloud.io",
    pollIntervalMs: 10000,
    pollTimeoutMs: 180000,
    required: false,
  },
  video: {
    command: ["npx", "hyperframes"],
    targetMinSec: 30,
    targetMaxSec: 45,
    keepTemp: false,
  },
  limits: {
    maxDiffChars: 60000,
    maxIssueBodyChars: 20000,
    maxFiles: 100,
    maxFilePatchChars: 4000,
    maxComments: 10,
    maxCommentChars: 2000,
    pytestCommand: ["pytest", "-q"],
    pytestTimeoutMs: 300000,
  },
  paths: {
    checkpoints: "checkpoints",
    runs: "runs",
    reports: "reports",
  },
  activity: {
    dir: "activity",
  },
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function deepMerge(base, override) {
  if (!isPlainObject(override)) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    if (isPlainObject(value) && isPlainObject(base?.[key])) {
      out[key] = deepMerge(base[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function parseList(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value !== "string") return [];
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

export function modelSlug(model) {
  const value = String(model || "").trim();
  if (value.startsWith("openrouter:")) return value.slice("openrouter:".length);
  if (value.startsWith("openrouter/")) return value.slice("openrouter/".length);
  if (value.includes("/") && !value.startsWith("/")) return value;
  throw new Error(
    `Unsupported model id '${model}'. Expected openrouter:<provider>/<model>, openrouter/<provider>/<model>, or <provider>/<model>.`,
  );
}

export function toOmegaModel(model) {
  const value = String(model || "").trim();
  const slug = value.startsWith("openrouter:") ? value.slice("openrouter:".length) : modelSlug(value);
  if (!slug) throw new Error(`Invalid empty model slug for '${model}'.`);
  return `openrouter:${slug}`;
}

export function toOmegaCliModel(model) {
  const value = String(model || "").trim();
  if (value.startsWith("openrouter:")) return value.slice("openrouter:".length);
  if (value.startsWith("openrouter/")) return value.slice("openrouter/".length);
  return value;
}

export function toOpenCodeModel(model) {
  const value = String(model || "").trim();
  if (value.startsWith("openrouter:")) return `openrouter/${value.slice("openrouter:".length)}`;
  if (!value.includes("/") || value.startsWith("/")) {
    throw new Error(`Unsupported OpenCode model id '${model}'. Expected <provider>/<model>.`);
  }
  return value;
}

export function assertSafeTargetRepo(repo) {
  const value = String(repo || "").trim();
  if (!value) throw new Error("TARGET_REPO is required (owner/name).");
  if (!/^[^/\s]+\/[^/\s]+$/.test(value)) {
    throw new Error(`TARGET_REPO '${value}' must be in owner/name format.`);
  }
  if (/^pallets\//i.test(value)) {
    throw new Error(`SAFETY ABORT: refusing to operate on upstream repository '${value}'. Use your own fork.`);
  }
  return value;
}

function loadConfigFile(configPath) {
  if (!configPath) return {};
  const resolved = path.resolve(configPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Config file not found: ${resolved}`);
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, "utf8"));
  if (!isPlainObject(parsed)) throw new Error(`Config file must contain a JSON object: ${resolved}`);
  return parsed;
}

function boolFromEnv(value, fallback) {
  if (value === undefined || value === "") return fallback;
  return /^(1|true|yes|on)$/i.test(String(value));
}

function numberFromEnv(value, fallback) {
  if (value === undefined || value === "") return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function pickList(env, pluralKey, singularKey) {
  if (env[pluralKey] !== undefined && env[pluralKey] !== "") return parseList(env[pluralKey]);
  if (env[singularKey] !== undefined && env[singularKey] !== "") return parseList(env[singularKey]);
  return undefined;
}

function buildEnvOverrides(env) {
  const overrides = { models: { triage: {} }, providers: {}, shift: {}, sonar: {}, video: {}, paths: {}, llm: {} };

  if (env.AGENT_PROVIDER) overrides.provider = env.AGENT_PROVIDER;
  if (env.LLM_BACKEND) overrides.llm.backend = env.LLM_BACKEND;
  if (env.OMEGA_BIN) overrides.llm.omegaBin = env.OMEGA_BIN;
  if (env.OPENROUTER_BASE_URL) overrides.llm.openrouterBaseUrl = env.OPENROUTER_BASE_URL;

  const fast = pickList(env, "TRIAGE_FAST_MODELS", "TRIAGE_FAST_MODEL");
  const deep = pickList(env, "TRIAGE_DEEP_MODELS", "TRIAGE_DEEP_MODEL");
  const skeptic = pickList(env, "TRIAGE_SKEPTIC_MODELS", "TRIAGE_SKEPTIC_MODEL");
  const coding = pickList(env, "CODE_AGENT_MODELS", "CODE_AGENT_MODEL");
  if (fast) overrides.models.triage.fast = fast;
  if (deep) overrides.models.triage.deep = deep;
  if (skeptic) overrides.models.triage.skeptic = skeptic;
  if (coding) {
    overrides.models.codingAgent = coding;
    overrides.providers.opencode = { models: coding };
    overrides.providers.tirion = { models: coding };
  }
  if (env.FALLBACK_MODEL) overrides.models.fallback = env.FALLBACK_MODEL;

  if (env.MAX_FIXES_PER_SHIFT) overrides.shift.maxFixesPerShift = numberFromEnv(env.MAX_FIXES_PER_SHIFT, undefined);
  if (env.SHIFT_INTERVAL_MINUTES) overrides.shift.intervalMinutes = numberFromEnv(env.SHIFT_INTERVAL_MINUTES, undefined);
  if (env.SHIFT_DURATION_HOURS) overrides.shift.durationHours = numberFromEnv(env.SHIFT_DURATION_HOURS, undefined);
  if (env.BRIEFING_END_DATE) overrides.shift.briefingEndDate = env.BRIEFING_END_DATE;

  if (env.SONAR_HOST) overrides.sonar.host = env.SONAR_HOST;
  if (env.SONAR_POLL_INTERVAL_MS) overrides.sonar.pollIntervalMs = numberFromEnv(env.SONAR_POLL_INTERVAL_MS, undefined);
  if (env.SONAR_POLL_TIMEOUT_MS) overrides.sonar.pollTimeoutMs = numberFromEnv(env.SONAR_POLL_TIMEOUT_MS, undefined);
  if (env.SONAR_REQUIRED !== undefined) overrides.sonar.required = boolFromEnv(env.SONAR_REQUIRED, false);

  if (env.HYPERFRAMES_BIN) {
    overrides.video.command = parseList(env.HYPERFRAMES_BIN);
  }
  if (env.CHECKPOINT_DIR) overrides.paths.checkpoints = env.CHECKPOINT_DIR;
  if (env.RUNS_DIR) overrides.paths.runs = env.RUNS_DIR;
  if (env.REPORTS_DIR) overrides.paths.reports = env.REPORTS_DIR;

  return overrides;
}

function validateModelList(list, label, { requireOmegaPrefix = false } = {}) {
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error(`Config '${label}' must be a non-empty array of model ids.`);
  }
  return list.map((model) => {
    if (typeof model !== "string" || !model.trim()) {
      throw new Error(`Config '${label}' contains an invalid model id.`);
    }
    const trimmed = model.trim();
    if (requireOmegaPrefix && !trimmed.startsWith("openrouter:")) {
      throw new Error(`Config '${label}' model '${trimmed}' must use the Omega prefix 'openrouter:<provider>/<model>'.`);
    }
    modelSlug(trimmed);
    return trimmed.startsWith("openrouter/") ? toOmegaModel(trimmed) : trimmed;
  });
}

function validateConfig(config) {
  if (!VALID_PROVIDERS.includes(config.provider)) {
    throw new Error(`Invalid provider '${config.provider}'. Expected one of: ${VALID_PROVIDERS.join(", ")}.`);
  }
  if (!VALID_LLM_BACKENDS.includes(config.llm.backend)) {
    throw new Error(`Invalid llm.backend '${config.llm.backend}'. Expected one of: ${VALID_LLM_BACKENDS.join(", ")}.`);
  }
  validateModelList(config.models.triage.fast, "models.triage.fast", { requireOmegaPrefix: true });
  validateModelList(config.models.triage.deep, "models.triage.deep", { requireOmegaPrefix: true });
  validateModelList(config.models.triage.skeptic, "models.triage.skeptic", { requireOmegaPrefix: true });
  validateModelList(config.models.fallback ? [config.models.fallback] : [], "models.fallback", { requireOmegaPrefix: true });
  config.models.codingAgent = validateModelList(config.models.codingAgent, "models.codingAgent");
  config.models.fallback = config.models.fallback.trim();
  for (const providerName of VALID_PROVIDERS) {
    const providerCfg = config.providers?.[providerName];
    if (providerCfg?.models !== undefined) {
      providerCfg.models = validateModelList(providerCfg.models, `providers.${providerName}.models`);
    }
  }

  if (!Number.isFinite(config.shift.maxFixesPerShift) || config.shift.maxFixesPerShift < 0) {
    throw new Error("Config 'shift.maxFixesPerShift' must be a non-negative number.");
  }
  if (!Number.isFinite(config.shift.intervalMinutes) || config.shift.intervalMinutes <= 0) {
    throw new Error("Config 'shift.intervalMinutes' must be a positive number.");
  }
  if (!Number.isFinite(config.shift.durationHours) || config.shift.durationHours <= 0) {
    throw new Error("Config 'shift.durationHours' must be a positive number.");
  }
  if (!Array.isArray(config.video.command) || config.video.command.length === 0) {
    throw new Error("Config 'video.command' must be a non-empty array.");
  }
  return config;
}

export function loadConfig({ env = process.env, cwd = process.cwd() } = {}) {
  const configPath = env.NIGHTSHIFT_CONFIG
    ? path.resolve(cwd, env.NIGHTSHIFT_CONFIG)
    : path.resolve(cwd, "nightshift.config.json");
  const fileConfig = fs.existsSync(configPath) ? loadConfigFile(configPath) : {};
  const merged = deepMerge(deepMerge(DEFAULT_CONFIG, fileConfig), buildEnvOverrides(env));
  const config = validateConfig(merged);

  config.targetRepo = env.TARGET_REPO ? assertSafeTargetRepo(env.TARGET_REPO) : "";
  config.secrets = {
    githubToken: env.GITHUB_TOKEN || "",
    openrouterApiKey: env.OPENROUTER_API_KEY || "",
    sonarToken: env.SONAR_TOKEN || "",
  };
  config.sonar.org = env.SONAR_ORG || config.sonar.org || "";
  config.sonar.projectKey = env.SONAR_PROJECT_KEY || config.sonar.projectKey || "";
  config.sonar.token = config.secrets.sonarToken;
  config.generateReport = boolFromEnv(env.GENERATE_REPORT, false);
  config.drillPause = env.PAUSE_FOR_DRILL === "1";
  config.activity = {
    dir: env.ACTIVITY_DIR || config.activity?.dir || "activity",
    syncRemote: boolFromEnv(env.ACTIVITY_SYNC_REMOTE, env.GITHUB_ACTIONS === "true"),
  };
  config.githubApiUrl = env.GITHUB_API_URL || "https://api.github.com";
  config.githubUploadsUrl = env.GITHUB_UPLOADS_URL || "https://uploads.github.com";
  return config;
}

export function resolveRoleModels(config, role) {
  const key = String(role || "").trim();
  const map = {
    fast: config.models.triage.fast,
    "triage.fast": config.models.triage.fast,
    deep: config.models.triage.deep,
    "triage.deep": config.models.triage.deep,
    skeptic: config.models.triage.skeptic,
    "triage.skeptic": config.models.triage.skeptic,
    codingAgent: config.models.codingAgent,
    coding: config.models.codingAgent,
  };
  const base = map[key];
  if (!base) throw new Error(`Unknown model role '${role}'.`);
  const fallback = config.models.fallback;
  const chain = [...base];
  if (fallback && !chain.includes(fallback)) chain.push(fallback);
  return chain;
}
