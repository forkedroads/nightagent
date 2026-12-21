export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isWhitespace(ch) {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function renderEmphasis(escaped) {
  let out = "";
  let i = 0;
  while (i < escaped.length) {
    const start = escaped.indexOf("**", i);
    if (start === -1) {
      out += escaped.slice(i);
      break;
    }
    const end = escaped.indexOf("**", start + 2);
    if (end === -1 || end === start + 2) {
      out += escaped.slice(i, start + 2);
      i = start + 2;
      continue;
    }
    out += `${escaped.slice(i, start)}<strong>${escaped.slice(start + 2, end)}</strong>`;
    i = end + 2;
  }
  return out;
}

function renderLinks(escaped) {
  let out = "";
  let i = 0;
  while (i < escaped.length) {
    const start = escaped.indexOf("[", i);
    if (start === -1) {
      out += escaped.slice(i);
      break;
    }
    const closeBracket = escaped.indexOf("]", start + 1);
    if (closeBracket === -1 || escaped[closeBracket + 1] !== "(") {
      out += escaped.slice(i, start + 1);
      i = start + 1;
      continue;
    }
    const closeParen = escaped.indexOf(")", closeBracket + 2);
    if (closeParen === -1) {
      out += escaped.slice(i);
      break;
    }
    const label = escaped.slice(start + 1, closeBracket);
    const url = escaped.slice(closeBracket + 2, closeParen);
    const validUrl =
      (url.startsWith("https://") || url.startsWith("http://")) && !Array.from(url).some((ch) => isWhitespace(ch));
    if (!validUrl) {
      out += escaped.slice(i, closeParen + 1);
      i = closeParen + 1;
      continue;
    }
    out += `${escaped.slice(i, start)}<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
    i = closeParen + 1;
  }
  return out;
}

export function renderInline(text) {
  const raw = String(text ?? "");
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const start = raw.indexOf("`", i);
    if (start === -1) {
      out += renderLinks(renderEmphasis(escapeHtml(raw.slice(i))));
      break;
    }
    const end = raw.indexOf("`", start + 1);
    if (end === -1) {
      out += renderLinks(renderEmphasis(escapeHtml(raw.slice(i))));
      break;
    }
    const before = raw.slice(i, start);
    if (before) out += renderLinks(renderEmphasis(escapeHtml(before)));
    out += `<code>${escapeHtml(raw.slice(start + 1, end))}</code>`;
    i = end + 1;
  }
  return out;
}

function parseHeading(line) {
  let count = 0;
  while (count < line.length && count < 7 && line[count] === "#") count += 1;
  if (count === 0 || count > 6) return null;
  if (count >= line.length || !isWhitespace(line[count])) return null;
  let pos = count;
  while (pos < line.length && isWhitespace(line[pos])) pos += 1;
  return { level: Math.min(count + 1, 6), text: line.slice(pos).trim() };
}

function isHorizontalRule(line) {
  const trimmed = line.trim();
  if (trimmed.length < 3) return false;
  for (const ch of trimmed) if (ch !== "-") return false;
  return true;
}

function parseBullet(line) {
  const trimmed = line.trimStart();
  if (trimmed.length < 2) return null;
  if (trimmed[0] !== "-" && trimmed[0] !== "*") return null;
  if (!isWhitespace(trimmed[1])) return null;
  let pos = 1;
  while (pos < trimmed.length && isWhitespace(trimmed[pos])) pos += 1;
  return trimmed.slice(pos);
}

function parseNumbered(line) {
  const trimmed = line.trimStart();
  let pos = 0;
  while (pos < trimmed.length && trimmed[pos] >= "0" && trimmed[pos] <= "9") pos += 1;
  if (pos === 0 || trimmed[pos] !== ".") return null;
  pos += 1;
  if (pos >= trimmed.length || !isWhitespace(trimmed[pos])) return null;
  while (pos < trimmed.length && isWhitespace(trimmed[pos])) pos += 1;
  return trimmed.slice(pos);
}

export function renderMarkdown(markdown) {
  const lines = String(markdown ?? "").split("\r\n").join("\n").split("\n");
  const html = [];
  let paragraph = [];
  let listType = null;
  let inCode = false;
  let codeLines = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      html.push(`<p>${renderInline(paragraph.join(" "))}</p>`);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      flushParagraph();
      flushList();
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const heading = parseHeading(line);
    if (heading) {
      flushParagraph();
      flushList();
      html.push(`<h${heading.level}>${renderInline(heading.text)}</h${heading.level}>`);
      continue;
    }
    if (isHorizontalRule(line)) {
      flushParagraph();
      flushList();
      continue;
    }
    const bullet = parseBullet(line);
    if (bullet !== null) {
      flushParagraph();
      if (listType !== "ul") {
        flushList();
        html.push("<ul>");
        listType = "ul";
      }
      html.push(`<li>${renderInline(bullet)}</li>`);
      continue;
    }
    const numbered = parseNumbered(line);
    if (numbered !== null) {
      flushParagraph();
      if (listType !== "ol") {
        flushList();
        html.push("<ol>");
        listType = "ol";
      }
      html.push(`<li>${renderInline(numbered)}</li>`);
      continue;
    }
    if (line.trim() === "") {
      flushParagraph();
      flushList();
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();
  if (inCode) html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  return html.join("\n");
}

function isDateKey(text) {
  if (text.length !== 10) return false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (i === 4 || i === 7) {
      if (ch !== "-") return false;
    } else if (ch < "0" || ch > "9") {
      return false;
    }
  }
  return true;
}

function parseLogHeading(line) {
  if (!line.startsWith("###") || !isWhitespace(line[3] ?? "")) return null;
  let pos = 3;
  while (pos < line.length && isWhitespace(line[pos])) pos += 1;
  const date = line.slice(pos, pos + 10);
  if (!isDateKey(date)) return null;
  pos += 10;
  while (pos < line.length && isWhitespace(line[pos])) pos += 1;
  if (line[pos] !== "—" && line[pos] !== "-") return null;
  pos += 1;
  const title = line.slice(pos).trim();
  if (!title) return null;
  return { date, title };
}

export function parseRunningLog(markdown) {
  const map = new Map();
  const lines = String(markdown ?? "").split("\r\n").join("\n").split("\n");
  let currentDate = null;
  let currentTitle = null;
  let buffer = [];
  const flush = () => {
    if (!currentDate) return;
    const bodyLines = buffer.slice();
    while (bodyLines.length > 1 && isHorizontalRule(bodyLines[bodyLines.length - 1])) bodyLines.pop();
    const body = bodyLines.join("\n").trim();
    if (!map.has(currentDate)) map.set(currentDate, []);
    map.get(currentDate).push({ title: currentTitle, body });
    currentDate = null;
    currentTitle = null;
    buffer = [];
  };
  for (const line of lines) {
    const heading = parseLogHeading(line);
    if (heading) {
      flush();
      currentDate = heading.date;
      currentTitle = heading.title;
      buffer = [];
      continue;
    }
    if (currentDate && line.startsWith("##") && isWhitespace(line[2] ?? "")) {
      flush();
      continue;
    }
    if (currentDate) buffer.push(line);
  }
  flush();
  return map;
}
