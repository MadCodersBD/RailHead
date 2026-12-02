import { History, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { FileBlameResult } from "@/types/ipc";

interface BlameModalProps {
  open: boolean;
  blame: FileBlameResult | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onJumpToCommit: (oid: string) => void;
}

const HEAT_COLORS = [
  "rgba(59, 142, 234, 0.12)",
  "rgba(59, 142, 234, 0.28)",
  "rgba(59, 142, 234, 0.48)",
  "rgba(63, 185, 120, 0.65)",
  "rgba(63, 185, 120, 0.92)",
];

function formatShortDate(unixSec: number): string {
  if (!unixSec) return "uncommitted";
  return new Date(unixSec * 1000).toLocaleDateString();
}

export function BlameModal({
  open,
  blame,
  loading,
  error,
  onClose,
  onJumpToCommit,
}: BlameModalProps) {
  const [filter, setFilter] = useState("");

  const filteredLines = useMemo(() => {
    if (!blame) return [];
    const q = filter.trim().toLowerCase();
    if (!q) return blame.lines;
    return blame.lines.filter(
      (l) =>
        l.authorName.toLowerCase().includes(q) ||
        l.shortOid.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.content.toLowerCase().includes(q),
    );
  }, [blame, filter]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Git Blame"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-[84vh] w-full max-w-5xl flex-col rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <History className="h-4 w-4 shrink-0" style={{ color: "var(--accent-primary)" }} />
            <h2 className="truncate text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              Git Blame: <span className="font-mono-tabular">{blame?.path ?? "…"}</span>
            </h2>
            {blame?.commitOid && (
              <span
                className="font-mono-tabular rounded px-1.5 py-0.5 text-[10.5px]"
                style={{
                  backgroundColor: "var(--accent-subtle)",
                  color: "var(--accent-primary)",
                }}
              >
                @ {blame.commitOid.slice(0, 7)}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              className="flex items-center gap-1.5 rounded-[4px] border px-2 py-1"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-hairline)",
              }}
            >
              <Search className="h-3 w-3" style={{ color: "var(--ink-muted)" }} />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter author, SHA, code…"
                aria-label="Filter blame lines"
                className="w-44 bg-transparent text-xs outline-none"
                style={{ color: "var(--ink-primary)" }}
              />
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close blame"
              style={{ color: "var(--ink-secondary)" }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          className="font-mono-tabular min-h-0 flex-1 overflow-auto text-[11.5px] leading-5"
          style={{ backgroundColor: "var(--bg-canvas)" }}
        >
          {loading ? (
            <div className="p-6 text-xs" style={{ color: "var(--ink-muted)" }}>
              Computing line-by-line blame attribution…
            </div>
          ) : error ? (
            <div className="p-6 text-xs" style={{ color: "var(--sem-removed)" }}>
              {error}
            </div>
          ) : filteredLines.length === 0 ? (
            <div className="p-6 text-xs" style={{ color: "var(--ink-muted)" }}>
              No matching blame lines.
            </div>
          ) : (
            <div className="min-w-max">
              {filteredLines.map((line) => {
                const heat = HEAT_COLORS[Math.min(Math.max(line.heatBucket, 0), 4)];
                const isZero = line.oid === "0000000000000000000000000000000000000000";
                return (
                  <div
                    key={line.lineNumber}
                    className="flex items-stretch border-b border-transparent hover:bg-white/[0.03]"
                    style={{
                      borderTopColor: line.isHunkStart ? "var(--border-hairline)" : "transparent",
                      borderTopWidth: line.isHunkStart ? "1px" : "0px",
                    }}
                  >
                    {/* Recency heat bar */}
                    <div className="w-1 shrink-0" style={{ backgroundColor: heat }} />

                    {/* Blame metadata gutter */}
                    <div
                      className="flex w-80 shrink-0 items-center gap-2 border-r px-2.5 select-none"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-hairline)",
                      }}
                    >
                      {line.isHunkStart ? (
                        <>
                          <button
                            type="button"
                            disabled={isZero}
                            onClick={() => onJumpToCommit(line.oid)}
                            title={line.summary || line.oid}
                            className="shrink-0 font-semibold hover:underline disabled:no-underline disabled:opacity-60"
                            style={{ color: "var(--accent-primary)" }}
                          >
                            {line.shortOid}
                          </button>
                          <span
                            className="min-w-0 flex-1 truncate text-[11px]"
                            title={line.summary}
                            style={{ color: "var(--ink-primary)" }}
                          >
                            {line.authorName}
                          </span>
                          <span
                            className="shrink-0 text-[10.5px]"
                            style={{ color: "var(--ink-muted)" }}
                          >
                            {formatShortDate(line.authorTime)}
                          </span>
                        </>
                      ) : (
                        <span className="text-[10.5px]" style={{ color: "var(--ink-muted)" }}>
                          {" "}
                        </span>
                      )}
                    </div>

                    {/* Line number */}
                    <span
                      className="w-11 shrink-0 px-2 text-right select-none"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      {line.lineNumber}
                    </span>

                    {/* Source code */}
                    <span className="pr-4 whitespace-pre" style={{ color: "var(--ink-primary)" }}>
                      {line.content}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
