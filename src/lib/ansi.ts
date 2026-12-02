export interface AnsiSpan {
  text: string;
  color?: string;
  bold?: boolean;
  dim?: boolean;
}

export interface ParsedAnsiLine {
  timestamp: string | null;
  annotation: "error" | "warning" | "group" | "endgroup" | null;
  spans: AnsiSpan[];
  plainText: string;
}

const ANSI_SGR_RE = /\x1b\[([0-9;]*)m/g;
const GH_TIMESTAMP_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\s+(.*)$/;

const FG_COLOR_MAP: Record<number, string> = {
  30: "#545d68",
  31: "var(--sem-removed)",
  32: "var(--sem-added)",
  33: "var(--sem-warn)",
  34: "var(--accent-primary)",
  35: "#a78bfa",
  36: "#38b2ac",
  37: "var(--ink-primary)",
  90: "var(--ink-muted)",
  91: "#f47067",
  92: "#57ab5a",
  93: "#e3b341",
  94: "#58a6ff",
  95: "#bc8cff",
  96: "#56d4dd",
  97: "#ffffff",
};

export function stripAnsi(input: string): string {
  return input.replace(ANSI_SGR_RE, "");
}

export function isErrorLogLine(rawLine: string): boolean {
  const plain = stripAnsi(rawLine).toLowerCase();
  return (
    plain.includes("##[error]") ||
    plain.startsWith("error:") ||
    plain.includes("error[") ||
    plain.includes("failed") ||
    plain.includes("fatal:") ||
    plain.includes("panic!")
  );
}

export function parseAnsiLine(rawLine: string): ParsedAnsiLine {
  let timestamp: string | null = null;
  let body = rawLine;

  const tsMatch = GH_TIMESTAMP_RE.exec(rawLine);
  if (tsMatch) {
    timestamp = tsMatch[1].slice(11, 19); // HH:MM:SS
    body = tsMatch[2];
  }

  let annotation: ParsedAnsiLine["annotation"] = null;
  const plainProbe = stripAnsi(body);
  if (plainProbe.startsWith("##[error]")) annotation = "error";
  else if (plainProbe.startsWith("##[warning]")) annotation = "warning";
  else if (plainProbe.startsWith("##[group]")) annotation = "group";
  else if (plainProbe.startsWith("##[endgroup]")) annotation = "endgroup";

  const spans: AnsiSpan[] = [];
  let currentColor: string | undefined;
  let bold = false;
  let dim = false;
  let lastIndex = 0;

  ANSI_SGR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ANSI_SGR_RE.exec(body)) !== null) {
    if (match.index > lastIndex) {
      spans.push({
        text: body.slice(lastIndex, match.index),
        color: currentColor,
        bold,
        dim,
      });
    }

    const codes = match[1] === "" ? [0] : match[1].split(";").map((c) => Number.parseInt(c, 10));
    for (const code of codes) {
      if (Number.isNaN(code) || code === 0) {
        currentColor = undefined;
        bold = false;
        dim = false;
      } else if (code === 1) {
        bold = true;
      } else if (code === 2) {
        dim = true;
      } else if (code === 22) {
        bold = false;
        dim = false;
      } else if (code === 39) {
        currentColor = undefined;
      } else if (code in FG_COLOR_MAP) {
        currentColor = FG_COLOR_MAP[code];
      }
    }

    lastIndex = ANSI_SGR_RE.lastIndex;
  }

  if (lastIndex < body.length) {
    spans.push({
      text: body.slice(lastIndex),
      color: currentColor,
      bold,
      dim,
    });
  }

  if (spans.length === 0) {
    spans.push({ text: "" });
  }

  return {
    timestamp,
    annotation,
    spans,
    plainText: stripAnsi(body),
  };
}
