function tryParse(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

function findMatching(text, start) {
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === open) {
      depth += 1;
    } else if (ch === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractFence(text) {
  const start = text.indexOf("```");
  if (start === -1) return null;
  let pos = start + 3;
  if (text.slice(pos, pos + 4).toLowerCase() === "json") pos += 4;
  while (pos < text.length && isWhitespace(text[pos])) pos += 1;
  const end = text.indexOf("```", pos);
  if (end === -1) return null;
  return text.slice(pos, end);
}

function isWhitespace(ch) {
  return ch === " " || ch === "\n" || ch === "\r" || ch === "\t";
}

export function extractJson(text) {
  if (typeof text !== "string") throw new Error("Expected string output to parse as JSON.");
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Empty model output; expected JSON.");

  const direct = tryParse(trimmed);
  if (direct.ok) return direct.value;

  const fencedText = extractFence(trimmed);
  if (fencedText !== null) {
    const fenced = tryParse(fencedText.trim());
    if (fenced.ok) return fenced.value;
  }

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch !== "{" && ch !== "[") continue;
    const end = findMatching(trimmed, i);
    if (end === -1) continue;
    const candidate = tryParse(trimmed.slice(i, end + 1));
    if (candidate.ok) return candidate.value;
  }

  throw new Error("No valid JSON object found in output.");
}
