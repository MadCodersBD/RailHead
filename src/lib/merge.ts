export type ResolutionChoice = "ours" | "theirs" | "both-ours" | "both-theirs";

export type ParsedChunk =
  | {
      kind: "common";
      lines: string[];
      startLine: number;
    }
  | {
      kind: "conflict";
      index: number;
      oursLines: string[];
      baseLines: string[] | null;
      theirsLines: string[];
      oursLabel: string;
      theirsLabel: string;
      startLine: number;
      endLine: number;
    };

function detectLineEnding(text: string): "\r\n" | "\n" {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

function splitLinesPreserve(text: string): string[] {
  return text.replace(/\r\n/g, "\n").split("\n");
}

export function parseConflictChunks(text: string): ParsedChunk[] {
  const lines = splitLinesPreserve(text);
  const chunks: ParsedChunk[] = [];
  let commonLines: string[] = [];
  let commonStart = 1;
  let conflictIndex = 0;

  const flushCommon = () => {
    if (commonLines.length > 0) {
      chunks.push({
        kind: "common",
        lines: commonLines,
        startLine: commonStart,
      });
      commonLines = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("<<<<<<<")) {
      const startLine = i + 1;
      const oursLabel = line.slice(7).trim();
      const oursLines: string[] = [];
      let baseLines: string[] | null = null;
      const theirsLines: string[] = [];
      let theirsLabel = "";
      let section: "ours" | "base" | "theirs" = "ours";
      let closed = false;
      let j = i + 1;

      while (j < lines.length) {
        const cur = lines[j];
        if (cur.startsWith("|||||||") && section === "ours") {
          section = "base";
          baseLines = [];
        } else if (cur.startsWith("=======") && (section === "ours" || section === "base")) {
          section = "theirs";
        } else if (cur.startsWith(">>>>>>>")) {
          theirsLabel = cur.slice(7).trim();
          closed = true;
          break;
        } else {
          if (section === "ours") oursLines.push(cur);
          else if (section === "base" && baseLines) baseLines.push(cur);
          else theirsLines.push(cur);
        }
        j += 1;
      }

      if (closed) {
        flushCommon();
        chunks.push({
          kind: "conflict",
          index: conflictIndex,
          oursLines,
          baseLines,
          theirsLines,
          oursLabel,
          theirsLabel,
          startLine,
          endLine: j + 1,
        });
        conflictIndex += 1;
        i = j + 1;
        commonStart = i + 1;
        continue;
      }
    }

    if (commonLines.length === 0) {
      commonStart = i + 1;
    }
    commonLines.push(line);
    i += 1;
  }

  flushCommon();
  return chunks;
}

export function countConflictMarkers(text: string): number {
  return parseConflictChunks(text).filter((c) => c.kind === "conflict").length;
}

export function resolveBlockInText(
  text: string,
  blockIndex: number,
  choice: ResolutionChoice,
): string {
  const eol = detectLineEnding(text);
  const chunks = parseConflictChunks(text);
  const outLines: string[] = [];

  for (const chunk of chunks) {
    if (chunk.kind === "common") {
      outLines.push(...chunk.lines);
      continue;
    }

    if (chunk.index !== blockIndex) {
      outLines.push(`<<<<<<< ${chunk.oursLabel}`.trimEnd());
      outLines.push(...chunk.oursLines);
      if (chunk.baseLines !== null) {
        outLines.push("|||||||");
        outLines.push(...chunk.baseLines);
      }
      outLines.push("=======");
      outLines.push(...chunk.theirsLines);
      outLines.push(`>>>>>>> ${chunk.theirsLabel}`.trimEnd());
      continue;
    }

    switch (choice) {
      case "ours":
        outLines.push(...chunk.oursLines);
        break;
      case "theirs":
        outLines.push(...chunk.theirsLines);
        break;
      case "both-ours":
        outLines.push(...chunk.oursLines, ...chunk.theirsLines);
        break;
      case "both-theirs":
        outLines.push(...chunk.theirsLines, ...chunk.oursLines);
        break;
    }
  }

  return outLines.join(eol);
}
