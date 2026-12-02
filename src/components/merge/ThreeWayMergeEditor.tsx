import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo } from "react";
import { parseConflictChunks } from "@/lib/merge";
import { useMergeStore } from "@/stores/mergeStore";

interface ThreeWayMergeEditorProps {
  repoPath: string;
}

function StageCodePane({
  title,
  accentColor,
  content,
  emptyLabel,
}: {
  title: string;
  accentColor: string;
  content: string | null;
  emptyLabel: string;
}) {
  const lines = useMemo(
    () => (content !== null ? content.replace(/\r\n/g, "\n").split("\n") : null),
    [content],
  );

  return (
    <div
      className="flex min-w-0 flex-1 flex-col overflow-hidden border-r last:border-r-0"
      style={{ borderColor: "var(--border-hairline)" }}
    >
      <div
        className="flex h-7 shrink-0 items-center gap-2 border-b px-2.5 text-[11px] font-semibold select-none"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
          color: "var(--ink-primary)",
        }}
      >
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: accentColor }}
        />
        <span className="truncate">{title}</span>
      </div>

      <div className="font-mono-tabular flex-1 overflow-auto text-[12px] leading-[1.5]">
        {lines === null ? (
          <div className="p-4 text-xs" style={{ color: "var(--ink-muted)" }}>
            {emptyLabel}
          </div>
        ) : (
          <div className="min-w-full py-1">
            {lines.map((line, idx) => (
              <div key={idx} className="flex">
                <span
                  className="w-10 shrink-0 border-r px-1.5 text-right select-none"
                  style={{
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-muted)",
                  }}
                >
                  {idx + 1}
                </span>
                <pre className="flex-1 px-2 whitespace-pre" style={{ color: "var(--ink-primary)" }}>
                  {line}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ThreeWayMergeEditor({ repoPath }: ThreeWayMergeEditorProps) {
  const {
    fileContent,
    resultText,
    activeBlockIndex,
    showBase,
    editorMode,
    loadingFile,
    setResultText,
    applyResolutionChoice,
    setActiveBlockIndex,
    toggleShowBase,
    setEditorMode,
    markCurrentResolved,
    resolveWithSide,
  } = useMergeStore();

  const chunks = useMemo(() => parseConflictChunks(resultText), [resultText]);
  const conflictChunks = useMemo(
    () => chunks.filter((c) => c.kind === "conflict"),
    [chunks],
  );
  const remainingCount = conflictChunks.length;

  // Keyboard shortcuts in Merge view: Alt+1 Ours, Alt+2 Theirs, Alt+3 Both, Alt+Up/Down block nav
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || remainingCount === 0) return;
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === "TEXTAREA") return;

      if (e.key === "1") {
        e.preventDefault();
        applyResolutionChoice(activeBlockIndex, "ours");
      } else if (e.key === "2") {
        e.preventDefault();
        applyResolutionChoice(activeBlockIndex, "theirs");
      } else if (e.key === "3") {
        e.preventDefault();
        applyResolutionChoice(activeBlockIndex, "both-ours");
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveBlockIndex(Math.min(activeBlockIndex + 1, remainingCount - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveBlockIndex(Math.max(activeBlockIndex - 1, 0));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeBlockIndex, applyResolutionChoice, remainingCount, setActiveBlockIndex]);

  if (loadingFile) {
    return (
      <div className="flex flex-1 items-center justify-center text-xs" style={{ color: "var(--ink-muted)" }}>
        Loading conflict stages…
      </div>
    );
  }

  if (!fileContent) {
    return (
      <div className="flex flex-1 items-center justify-center text-xs" style={{ color: "var(--ink-muted)" }}>
        Select a conflicted file from the list to begin resolving.
      </div>
    );
  }

  // Binary or missing-side delete/modify conflict fallback
  if (fileContent.isBinary || !fileContent.hasOurs || !fileContent.hasTheirs) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
        <div className="max-w-md space-y-2 text-center">
          <h2 className="text-sm font-semibold" style={{ color: "var(--ink-primary)" }}>
            {fileContent.isBinary
              ? `Binary conflict: ${fileContent.path}`
              : `Delete / modify conflict: ${fileContent.path}`}
          </h2>
          <p className="text-xs" style={{ color: "var(--ink-secondary)" }}>
            {fileContent.isBinary
              ? "Binary files cannot be merged line-by-line. Choose which version to keep."
              : "This file was deleted on one side and modified on the other. Choose how to resolve it."}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {fileContent.hasOurs && (
            <button
              type="button"
              onClick={() => void resolveWithSide(repoPath, fileContent.path, "ours")}
              className="rounded-[4px] border px-3 py-1.5 text-xs font-medium"
              style={{
                borderColor: "var(--accent-primary)",
                backgroundColor: "var(--accent-subtle)",
                color: "var(--ink-primary)",
              }}
            >
              Keep Ours ({fileContent.oursLabel})
            </button>
          )}
          {fileContent.hasTheirs && (
            <button
              type="button"
              onClick={() => void resolveWithSide(repoPath, fileContent.path, "theirs")}
              className="rounded-[4px] border px-3 py-1.5 text-xs font-medium"
              style={{
                borderColor: "var(--sem-warn)",
                backgroundColor: "var(--sem-warn-subtle)",
                color: "var(--ink-primary)",
              }}
            >
              Keep Theirs ({fileContent.theirsLabel})
            </button>
          )}
          <button
            type="button"
            onClick={() => void markCurrentResolved(repoPath, true)}
            className="rounded-[4px] border px-3 py-1.5 text-xs font-medium"
            style={{
              borderColor: "var(--sem-removed)",
              color: "var(--sem-removed)",
            }}
          >
            Delete file
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden" style={{ backgroundColor: "var(--bg-canvas)" }}>
      {/* File toolbar */}
      <div
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3 text-xs select-none"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono-tabular truncate font-medium" style={{ color: "var(--ink-primary)" }}>
            {fileContent.path}
          </span>
          <button
            type="button"
            onClick={toggleShowBase}
            className="rounded-[4px] border px-2 py-0.5 text-[11px]"
            style={{
              backgroundColor: showBase ? "var(--accent-subtle)" : "transparent",
              borderColor: showBase ? "var(--accent-primary)" : "var(--border-hairline)",
              color: showBase ? "var(--ink-primary)" : "var(--ink-secondary)",
            }}
          >
            {showBase ? "Hide Base" : "Show Base"}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-1">
            <span className="font-mono-tabular text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              {remainingCount === 0
                ? "0 conflicts left"
                : `Conflict ${activeBlockIndex + 1} of ${remainingCount}`}
            </span>
            <button
              type="button"
              aria-label="Previous conflict"
              disabled={remainingCount === 0 || activeBlockIndex === 0}
              onClick={() => setActiveBlockIndex(Math.max(activeBlockIndex - 1, 0))}
              className="rounded border p-0.5 disabled:opacity-35"
              style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Next conflict"
              disabled={remainingCount === 0 || activeBlockIndex >= remainingCount - 1}
              onClick={() =>
                setActiveBlockIndex(Math.min(activeBlockIndex + 1, remainingCount - 1))
              }
              className="rounded border p-0.5 disabled:opacity-35"
              style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div
            className="flex overflow-hidden rounded-[4px] border text-[11px]"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            <button
              type="button"
              onClick={() => setEditorMode("guided")}
              className="px-2 py-0.5"
              style={{
                backgroundColor: editorMode === "guided" ? "var(--bg-elevated)" : "transparent",
                color: editorMode === "guided" ? "var(--ink-primary)" : "var(--ink-secondary)",
              }}
            >
              Guided
            </button>
            <button
              type="button"
              onClick={() => setEditorMode("raw")}
              className="border-l px-2 py-0.5"
              style={{
                borderColor: "var(--border-hairline)",
                backgroundColor: editorMode === "raw" ? "var(--bg-elevated)" : "transparent",
                color: editorMode === "raw" ? "var(--ink-primary)" : "var(--ink-secondary)",
              }}
            >
              Raw
            </button>
          </div>

          <button
            type="button"
            disabled={remainingCount > 0}
            onClick={() => void markCurrentResolved(repoPath, false)}
            title={
              remainingCount > 0
                ? `${remainingCount} unresolved conflict block(s) remaining`
                : "Write file and stage as resolved (git add)"
            }
            className="rounded-[4px] px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-45"
            style={{ backgroundColor: "var(--sem-added)" }}
          >
            Mark Resolved
          </button>
        </div>
      </div>

      {/* Top comparison panes: Ours | (Base) | Theirs */}
      <div
        className="flex h-[44%] min-h-[160px] shrink-0 overflow-hidden border-b"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <StageCodePane
          title={`OURS (${fileContent.oursLabel})`}
          accentColor="var(--accent-primary)"
          content={fileContent.oursContent}
          emptyLabel="File did not exist on Ours."
        />
        {showBase && (
          <StageCodePane
            title="BASE (Common ancestor)"
            accentColor="var(--ink-secondary)"
            content={fileContent.baseContent}
            emptyLabel="File did not exist in common ancestor."
          />
        )}
        <StageCodePane
          title={`THEIRS (${fileContent.theirsLabel})`}
          accentColor="var(--sem-warn)"
          content={fileContent.theirsContent}
          emptyLabel="File did not exist on Theirs."
        />
      </div>

      {/* Bottom Result pane */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          className="flex h-8 shrink-0 items-center justify-between border-b px-3 text-[11px] select-none"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <span className="font-semibold" style={{ color: "var(--ink-primary)" }}>
            RESULT {editorMode === "raw" ? "(Editable)" : "(Interactive)"}
          </span>

          {remainingCount > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => applyResolutionChoice(activeBlockIndex, "ours")}
                title="Accept Ours for active block (Alt+1)"
                className="rounded border px-2 py-0.5 hover:bg-white/10"
                style={{
                  borderColor: "var(--accent-primary)",
                  color: "var(--ink-primary)",
                }}
              >
                Accept Ours
              </button>
              <button
                type="button"
                onClick={() => applyResolutionChoice(activeBlockIndex, "theirs")}
                title="Accept Theirs for active block (Alt+2)"
                className="rounded border px-2 py-0.5 hover:bg-white/10"
                style={{
                  borderColor: "var(--sem-warn)",
                  color: "var(--ink-primary)",
                }}
              >
                Accept Theirs
              </button>
              <button
                type="button"
                onClick={() => applyResolutionChoice(activeBlockIndex, "both-ours")}
                title="Accept Both Ours then Theirs (Alt+3)"
                className="rounded border px-2 py-0.5 hover:bg-white/10"
                style={{
                  borderColor: "var(--sem-added)",
                  color: "var(--ink-primary)",
                }}
              >
                Accept Both
              </button>
            </div>
          )}
        </div>

        {editorMode === "raw" ? (
          <textarea
            aria-label="Merged result editor"
            value={resultText}
            onChange={(e) => setResultText(e.target.value)}
            spellCheck={false}
            className="font-mono-tabular flex-1 resize-none border-0 p-3 text-[12px] leading-[1.55] outline-none"
            style={{
              backgroundColor: "var(--bg-canvas)",
              color: "var(--ink-primary)",
            }}
          />
        ) : (
          <div className="font-mono-tabular flex-1 overflow-auto p-2 text-[12px] leading-[1.5]">
            {chunks.map((chunk, idx) => {
              if (chunk.kind === "common") {
                return (
                  <div key={`common-${idx}`} className="py-0.5">
                    {chunk.lines.map((line, lIdx) => (
                      <div key={lIdx} className="flex">
                        <span
                          className="w-10 shrink-0 px-1.5 text-right select-none"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          {chunk.startLine + lIdx}
                        </span>
                        <pre className="flex-1 px-2 whitespace-pre" style={{ color: "var(--ink-primary)" }}>
                          {line}
                        </pre>
                      </div>
                    ))}
                  </div>
                );
              }

              const isActive = chunk.index === activeBlockIndex;
              return (
                <div
                  key={`conflict-${chunk.index}`}
                  onClick={() => setActiveBlockIndex(chunk.index)}
                  className="my-1.5 overflow-hidden rounded-[5px] border"
                  style={{
                    borderColor: isActive ? "var(--accent-primary)" : "var(--sem-removed)",
                    backgroundColor: "var(--bg-surface)",
                  }}
                >
                  <div
                    className="flex items-center justify-between gap-2 border-b px-2.5 py-1 text-[11px] select-none"
                    style={{
                      backgroundColor: "var(--sem-removed-subtle)",
                      borderColor: "var(--border-hairline)",
                    }}
                  >
                    <span style={{ color: "var(--ink-primary)" }}>
                      Conflict #{chunk.index + 1} (lines {chunk.startLine}–{chunk.endLine})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          applyResolutionChoice(chunk.index, "ours");
                        }}
                        className="rounded border px-2 py-0.5 hover:bg-white/10"
                        style={{ borderColor: "var(--accent-primary)", color: "var(--ink-primary)" }}
                      >
                        Accept Ours
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          applyResolutionChoice(chunk.index, "theirs");
                        }}
                        className="rounded border px-2 py-0.5 hover:bg-white/10"
                        style={{ borderColor: "var(--sem-warn)", color: "var(--ink-primary)" }}
                      >
                        Accept Theirs
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          applyResolutionChoice(chunk.index, "both-ours");
                        }}
                        className="rounded border px-2 py-0.5 hover:bg-white/10"
                        style={{ borderColor: "var(--sem-added)", color: "var(--ink-primary)" }}
                      >
                        Accept Both
                      </button>
                    </div>
                  </div>

                  <div className="divide-y" style={{ borderColor: "var(--border-hairline)" }}>
                    <div className="px-3 py-1.5" style={{ backgroundColor: "var(--accent-subtle)" }}>
                      <div className="mb-0.5 text-[10px] font-semibold" style={{ color: "var(--accent-primary)" }}>
                        OURS ({chunk.oursLabel || fileContent.oursLabel})
                      </div>
                      <pre className="whitespace-pre" style={{ color: "var(--ink-primary)" }}>
                        {chunk.oursLines.join("\n")}
                      </pre>
                    </div>

                    {showBase && chunk.baseLines !== null && (
                      <div className="px-3 py-1.5" style={{ backgroundColor: "var(--bg-elevated)" }}>
                        <div className="mb-0.5 text-[10px] font-semibold" style={{ color: "var(--ink-secondary)" }}>
                          BASE
                        </div>
                        <pre className="whitespace-pre" style={{ color: "var(--ink-secondary)" }}>
                          {chunk.baseLines.join("\n")}
                        </pre>
                      </div>
                    )}

                    <div className="px-3 py-1.5" style={{ backgroundColor: "var(--sem-warn-subtle)" }}>
                      <div className="mb-0.5 text-[10px] font-semibold" style={{ color: "var(--sem-warn)" }}>
                        THEIRS ({chunk.theirsLabel || fileContent.theirsLabel})
                      </div>
                      <pre className="whitespace-pre" style={{ color: "var(--ink-primary)" }}>
                        {chunk.theirsLines.join("\n")}
                      </pre>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
