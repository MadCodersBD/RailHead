import { AlertTriangle } from "lucide-react";

interface ConflictBannerProps {
  inProgress: string | null;
  oursLabel: string;
  theirsLabel: string;
  conflictedCount: number;
  resolvedCount: number;
  compact?: boolean;
  onOpenMergeView?: () => void;
  onContinue?: () => void;
  onAbort?: () => void;
}

export function ConflictBanner({
  inProgress,
  oursLabel,
  theirsLabel,
  conflictedCount,
  resolvedCount,
  compact = false,
  onOpenMergeView,
  onContinue,
  onAbort,
}: ConflictBannerProps) {
  const totalCount = conflictedCount + resolvedCount;
  const opLabel = (inProgress ?? "Conflict").toUpperCase();
  const canContinue = conflictedCount === 0 && Boolean(inProgress);

  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs select-none"
      style={{
        backgroundColor:
          conflictedCount > 0 ? "var(--sem-removed-subtle)" : "var(--sem-warn-subtle)",
        borderColor: conflictedCount > 0 ? "var(--sem-removed)" : "var(--sem-warn)",
        color: "var(--ink-primary)",
      }}
    >
      <div className="flex min-w-0 items-center gap-2">
        <AlertTriangle
          className="h-3.5 w-3.5 shrink-0"
          style={{
            color: conflictedCount > 0 ? "var(--sem-removed)" : "var(--sem-warn)",
          }}
        />
        <span className="font-semibold">{opLabel} IN PROGRESS:</span>
        <span className="truncate" style={{ color: "var(--ink-secondary)" }}>
          merging{" "}
          <span className="font-mono-tabular" style={{ color: "var(--ink-primary)" }}>
            {theirsLabel}
          </span>{" "}
          into{" "}
          <span className="font-mono-tabular" style={{ color: "var(--ink-primary)" }}>
            {oursLabel}
          </span>
        </span>
        {totalCount > 0 && (
          <span className="font-mono-tabular shrink-0 text-[11px]" style={{ color: "var(--ink-secondary)" }}>
            — {resolvedCount} of {totalCount} files resolved
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {compact ? (
          <button
            type="button"
            onClick={onOpenMergeView}
            className="rounded-[4px] px-2.5 py-1 text-[11px] font-medium text-white"
            style={{ backgroundColor: "var(--sem-removed)" }}
          >
            Open Merge Resolver
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={!canContinue}
              onClick={onContinue}
              title={
                canContinue
                  ? "Complete operation and create commit"
                  : "Resolve all conflicted files before continuing"
              }
              className="rounded-[4px] px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-45"
              style={{ backgroundColor: "var(--sem-added)" }}
            >
              Continue
            </button>
            <button
              type="button"
              onClick={onAbort}
              className="rounded-[4px] border px-2.5 py-1 text-[11px] font-medium hover:bg-black/15"
              style={{
                borderColor: "var(--sem-removed)",
                color: "var(--ink-primary)",
              }}
            >
              Abort
            </button>
          </>
        )}
      </div>
    </div>
  );
}
