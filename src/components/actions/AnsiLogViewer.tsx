import { AlertCircle, Check, Copy, Search, WrapText } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { isErrorLogLine, parseAnsiLine, stripAnsi } from "@/lib/ansi";

interface AnsiLogViewerProps {
  title: string;
  logs: string;
  loading?: boolean;
}

export function AnsiLogViewer({ title, logs, loading = false }: AnsiLogViewerProps) {
  const [search, setSearch] = useState("");
  const [wrapLines, setWrapLines] = useState(false);
  const [copied, setCopied] = useState(false);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const parsedLines = useMemo(() => {
    if (!logs) return [];
    const rawLines = logs.replace(/\r\n/g, "\n").split("\n");
    return rawLines.map((raw, idx) => ({
      lineNumber: idx + 1,
      raw,
      isError: isErrorLogLine(raw),
      parsed: parseAnsiLine(raw),
    }));
  }, [logs]);

  const queryLower = search.trim().toLowerCase();
  const matchCount = useMemo(() => {
    if (!queryLower) return 0;
    return parsedLines.filter((l) => l.parsed.plainText.toLowerCase().includes(queryLower)).length;
  }, [parsedLines, queryLower]);

  const firstErrorLine = useMemo(
    () => parsedLines.find((l) => l.isError)?.lineNumber ?? null,
    [parsedLines],
  );

  const handleJumpToError = () => {
    if (!firstErrorLine) return;
    lineRefs.current[firstErrorLine]?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const handleCopy = async () => {
    if (!logs) return;
    try {
      await navigator.clipboard.writeText(stripAnsi(logs));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Log toolbar */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-2 border-b px-3 text-xs"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <span className="truncate font-medium" style={{ color: "var(--ink-primary)" }}>
          {title}
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          <div
            className="flex items-center gap-1 rounded-[4px] border px-2 py-0.5"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <Search className="h-3 w-3" style={{ color: "var(--ink-muted)" }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search log…"
              aria-label="Search log"
              className="w-28 bg-transparent text-[11px] outline-none sm:w-36"
              style={{ color: "var(--ink-primary)" }}
            />
            {queryLower && (
              <span className="font-mono-tabular text-[10px]" style={{ color: "var(--ink-muted)" }}>
                {matchCount}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={!firstErrorLine}
            onClick={handleJumpToError}
            title="Jump to first error line"
            className="flex items-center gap-1 rounded-[4px] border px-2 py-0.5 text-[11px] disabled:opacity-40"
            style={{
              borderColor: "var(--border-hairline)",
              color: firstErrorLine ? "var(--sem-removed)" : "var(--ink-muted)",
            }}
          >
            <AlertCircle className="h-3 w-3" />
            <span>Jump to Error</span>
          </button>

          <button
            type="button"
            onClick={() => setWrapLines((v) => !v)}
            title="Toggle line wrapping"
            aria-label="Toggle line wrapping"
            className="rounded-[4px] border p-1"
            style={{
              borderColor: "var(--border-hairline)",
              backgroundColor: wrapLines ? "var(--accent-subtle)" : "transparent",
              color: wrapLines ? "var(--accent-primary)" : "var(--ink-secondary)",
            }}
          >
            <WrapText className="h-3 w-3" />
          </button>

          <button
            type="button"
            disabled={!logs}
            onClick={() => void handleCopy()}
            title="Copy plain log text"
            aria-label="Copy log"
            className="rounded-[4px] border p-1 disabled:opacity-40"
            style={{
              borderColor: "var(--border-hairline)",
              color: "var(--ink-secondary)",
            }}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          </button>
        </div>
      </div>

      {/* Log lines */}
      <div
        className="font-mono-tabular min-h-0 flex-1 overflow-auto p-2 text-[11.5px] leading-5 select-text"
        style={{ backgroundColor: "var(--bg-canvas)" }}
      >
        {loading ? (
          <div className="p-3 text-xs" style={{ color: "var(--ink-muted)" }}>
            Loading job logs…
          </div>
        ) : parsedLines.length === 0 ? (
          <div className="p-3 text-xs" style={{ color: "var(--ink-muted)" }}>
            Select a completed or running job to inspect its logs.
          </div>
        ) : (
          parsedLines.map((line) => {
            const isSearchMatch =
              queryLower.length > 0 &&
              line.parsed.plainText.toLowerCase().includes(queryLower);

            return (
              <div
                key={line.lineNumber}
                ref={(el) => {
                  lineRefs.current[line.lineNumber] = el;
                }}
                className="flex items-start gap-2 rounded-[2px] px-1.5"
                style={{
                  backgroundColor: isSearchMatch
                    ? "var(--sem-warn-subtle)"
                    : line.isError
                      ? "var(--sem-removed-subtle)"
                      : "transparent",
                }}
              >
                <span
                  className="w-9 shrink-0 text-right text-[10.5px] select-none"
                  style={{ color: "var(--ink-muted)" }}
                >
                  {line.lineNumber}
                </span>

                {line.parsed.timestamp && (
                  <span
                    className="shrink-0 text-[10.5px] select-none"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    {line.parsed.timestamp}
                  </span>
                )}

                <span
                  className={wrapLines ? "min-w-0 flex-1 whitespace-pre-wrap break-all" : "whitespace-pre"}
                  style={{
                    color:
                      line.parsed.annotation === "error"
                        ? "var(--sem-removed)"
                        : line.parsed.annotation === "warning"
                          ? "var(--sem-warn)"
                          : line.parsed.annotation === "group"
                            ? "var(--accent-primary)"
                            : "var(--ink-primary)",
                  }}
                >
                  {line.parsed.spans.map((span, idx) => (
                    <span
                      key={idx}
                      style={{
                        color: span.color,
                        fontWeight: span.bold ? 600 : undefined,
                        opacity: span.dim ? 0.7 : undefined,
                      }}
                    >
                      {span.text}
                    </span>
                  ))}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
