import { AlertTriangle, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ipc } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";

interface ResetConfirmModalProps {
  repoPath: string;
  oid: string;
  shortOid: string;
  summary: string;
  onClose: () => void;
}

export function ResetConfirmModal({
  repoPath,
  oid,
  shortOid,
  summary,
  onClose,
}: ResetConfirmModalProps) {
  const { runRepoMutation } = useGitDataStore();
  const [mode, setMode] = useState<"soft" | "mixed" | "hard">("mixed");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await runRepoMutation(repoPath, `Resetting (${mode}) to ${shortOid}…`, () =>
      ipc.resetToCommit(repoPath, oid, mode),
    );
    if (ok) onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Reset current branch"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <h2 className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
            Reset branch to {shortOid}
          </h2>
          <button type="button" onClick={onClose} style={{ color: "var(--ink-secondary)" }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-4">
          <div className="truncate text-xs" style={{ color: "var(--ink-secondary)" }}>
            Target: <span style={{ color: "var(--ink-primary)" }}>{summary}</span>
          </div>

          <div className="space-y-2 text-xs">
            {(
              [
                {
                  id: "soft",
                  title: "Soft (--soft)",
                  desc: "Move branch pointer only; keep index and working tree.",
                },
                {
                  id: "mixed",
                  title: "Mixed (--mixed)",
                  desc: "Move branch and reset index; keep working tree changes.",
                },
                {
                  id: "hard",
                  title: "Hard (--hard)",
                  desc: "Discard all staged and unstaged changes permanently.",
                },
              ] as const
            ).map((opt) => (
              <label
                key={opt.id}
                className="flex cursor-pointer items-start gap-2 rounded-[4px] border p-2"
                style={{
                  borderColor:
                    mode === opt.id ? "var(--accent-primary)" : "var(--border-hairline)",
                  backgroundColor: mode === opt.id ? "var(--accent-subtle)" : "transparent",
                }}
              >
                <input
                  type="radio"
                  name="reset-mode"
                  checked={mode === opt.id}
                  onChange={() => setMode(opt.id)}
                  className="mt-0.5"
                />
                <div>
                  <div className="font-medium" style={{ color: "var(--ink-primary)" }}>
                    {opt.title}
                  </div>
                  <div className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                    {opt.desc}
                  </div>
                </div>
              </label>
            ))}
          </div>

          {mode === "hard" && (
            <div
              className="flex items-center gap-2 rounded-[4px] border px-2.5 py-2 text-[11px]"
              style={{
                backgroundColor: "var(--sem-removed-subtle)",
                borderColor: "var(--sem-removed)",
                color: "var(--ink-primary)",
              }}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: "var(--sem-removed)" }} />
              <span>Uncommitted changes in your working tree will be lost permanently.</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[4px] border px-3 py-1.5 text-xs"
              style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-[4px] px-3.5 py-1.5 text-xs font-medium text-white"
              style={{
                backgroundColor:
                  mode === "hard" ? "var(--sem-removed)" : "var(--accent-primary)",
              }}
            >
              Reset branch
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
