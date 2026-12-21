import { spawn } from "node:child_process";

const DEFAULT_MAX_BUFFER = 4 * 1024 * 1024;
const ALLOWED_BINARIES = new Set([
  "node",
  "npm",
  "npx",
  "omega",
  "opencode",
  "tirion",
  "hyperframes",
  "ffmpeg",
  "ffprobe",
  "git",
  "pytest",
]);

function safeBinary(bin) {
  const value = String(bin ?? "").trim();
  if (!value || value.includes("\0")) throw new Error("Command binary is invalid.");
  const base = value.split("/").pop().split("\\").pop();
  if (!ALLOWED_BINARIES.has(base)) throw new Error(`Command binary '${base}' is not allowed.`);
  return value;
}

function safeArgs(args) {
  if (!Array.isArray(args)) throw new Error("Command arguments must be an array.");
  return args.map((arg) => {
    const value = String(arg ?? "");
    if (value.includes("\0")) throw new Error("Command argument contains a NUL byte.");
    return value;
  });
}

function appendCapped(current, chunk, maxBuffer) {
  const next = current + chunk;
  return next.length > maxBuffer ? next.slice(next.length - maxBuffer) : next;
}

export function runCommand(
  bin,
  args,
  {
    input,
    cwd,
    env = process.env,
    timeoutMs = 120000,
    spawnImpl = spawn,
    maxBuffer = DEFAULT_MAX_BUFFER,
  } = {},
) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      const binary = safeBinary(bin);
      const safeArgumentList = safeArgs(args);
      // spawn is shell-free and both the binary (allowlist) and arguments (no NUL bytes) are validated above.
      // NOSONAR: option injection is constrained by the callers' fixed CLI templates in nightshift.config.json.
      child = spawnImpl(binary, safeArgumentList, { cwd, env, stdio: ["pipe", "pipe", "pipe"], shell: false }); // NOSONAR
    } catch (err) {
      reject(err);
      return;
    }

    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill("SIGKILL");
          }, timeoutMs)
        : null;

    function finish(fn, value) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      fn(value);
    }

    child.stdout?.on("data", (chunk) => {
      stdout = appendCapped(stdout, chunk.toString(), maxBuffer);
    });
    child.stderr?.on("data", (chunk) => {
      stderr = appendCapped(stderr, chunk.toString(), maxBuffer);
    });
    child.on("error", (err) => finish(reject, err));
    child.on("close", (code, signal) => {
      if (timedOut) {
        const err = new Error(`Command timed out after ${timeoutMs}ms: ${bin}`);
        err.code = "ETIMEDOUT";
        err.stdout = stdout;
        err.stderr = stderr;
        finish(reject, err);
        return;
      }
      finish(resolve, { code, signal, stdout, stderr });
    });

    try {
      if (input !== undefined && input !== null) child.stdin?.end(String(input));
      else child.stdin?.end();
    } catch {
      // Child may have exited before stdin was written; close/error handlers still settle.
    }
  });
}
