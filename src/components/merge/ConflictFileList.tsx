import { AlertCircle, Check } from "lucide-react";
import type { ConflictedFileSummary } from "@/types/ipc";

interface ConflictFileListProps {
  conflictedFiles: ConflictedFileSummary[];
  resolvedFiles: string[];
  selectedFilePath: string | null;
  onSelectFile: (path: string) => void;
}

export function ConflictFileList({
  conflictedFiles,
  resolvedFiles,
  selectedFilePath,
  onSelectFile,
}: ConflictFileListProps) {
  return (
    <aside
      aria-label="Merge conflict files"
      className="flex w-56 shrink-0 flex-col overflow-y-auto border-r select-none"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div className="border-b p-2" style={{ borderColor: "var(--border-hairline)" }}>
        <div
          className="px-1.5 py-1 text-[11.5px] font-medium"
          style={{ color: "var(--ink-secondary)" }}
        >
          Conflicted ({conflictedFiles.length})
        </div>
        {conflictedFiles.length === 0 ? (
          <p className="px-1.5 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            All conflicts resolved — click Continue above.
          </p>
        ) : (
          <div className="mt-1 space-y-0.5">
            {conflictedFiles.map((f) => {
              const active = f.path === selectedFilePath;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => onSelectFile(f.path)}
                  title={f.path}
                  className="flex w-full items-center justify-between gap-1.5 rounded-[4px] px-2 py-1.5 text-left text-xs"
                  style={{
                    backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                    color: active ? "var(--ink-primary)" : "var(--ink-secondary)",
                  }}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <AlertCircle
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: "var(--sem-removed)" }}
                    />
                    <span className="truncate">{f.path}</span>
                  </span>
                  <span
                    className="font-mono-tabular shrink-0 rounded px-1 text-[10.5px]"
                    style={{
                      backgroundColor: "var(--sem-removed-subtle)",
                      color: "var(--sem-removed)",
                    }}
                  >
                    {f.conflictCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="p-2">
        <div
          className="px-1.5 py-1 text-[11.5px] font-medium"
          style={{ color: "var(--ink-secondary)" }}
        >
          Resolved ({resolvedFiles.length})
        </div>
        {resolvedFiles.length === 0 ? (
          <p className="px-1.5 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            None yet
          </p>
        ) : (
          <div className="mt-1 space-y-0.5">
            {resolvedFiles.map((path) => (
              <div
                key={path}
                title={path}
                className="flex items-center gap-1.5 rounded-[4px] px-2 py-1 text-xs"
                style={{ color: "var(--ink-secondary)" }}
              >
                <Check className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--sem-added)" }} />
                <span className="truncate">{path}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
