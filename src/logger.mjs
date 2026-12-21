import fs from "node:fs";
import path from "node:path";

function oneLine(value) {
  return String(value).replace(/\s*\n\s*/g, " | ");
}

export function createLogger({ file = "runs/night-shift.log", echo = true } = {}) {
  let fileReady = false;

  function writeFile(line) {
    if (!file) return;
    try {
      if (!fileReady) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fileReady = true;
      }
      fs.appendFileSync(file, `${line}\n`);
    } catch {
      // Logging must never crash the pipeline.
    }
  }

  function log(level, message) {
    const line = `[${new Date().toISOString()}] [${level}] ${oneLine(message)}`;
    writeFile(line);
    if (echo) {
      if (level === "ERROR") console.error(line);
      else console.log(line);
    }
  }

  return {
    file,
    info: (message) => log("INFO", message),
    warn: (message) => log("WARN", message),
    error: (message) => log("ERROR", message),
    log,
  };
}
