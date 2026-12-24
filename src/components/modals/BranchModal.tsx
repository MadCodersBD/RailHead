import { X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ipc } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";

interface BranchModalProps {
  repoPath: string;
  mode: "create" | "rename";
  startPoint?: string;
  oldName?: string;
  onClose: () => void;
}

export function BranchModal({
  repoPath,
  mode,
  startPoint,
  oldName,
  onClose,
}: BranchModalProps) {
  const { runRepoMutation } = useGitDataStore();
  const [name, setName] = useState(mode === "rename" ? oldName ?? "" : "");
  const [checkout, setCheckout] = useState(true);
  const [publish, setPublish] = useState(false);
  const hasRemotes = useRepoStore(
    (s) => (s.summaries[repoPath]?.remotes.length ?? 0) > 0,
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    const ok =
      mode === "create"
        ? await runRepoMutation(repoPath, `Creating branch ${trimmed}…`, () =>
            ipc.createBranch(repoPath, trimmed, startPoint ?? null, checkout),
          )
        : await runRepoMutation(repoPath, `Renaming ${oldName} → ${trimmed}…`, () =>
            ipc.renameBranch(repoPath, oldName ?? "", trimmed),
          );

    if (!ok) return;
    if (publish) {
      useUiStore.getState().setActiveModal({ type: "branch-upstream", branchName: trimmed });
    } else {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === "create" ? "Create branch" : "Rename branch"}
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
            {mode === "create" ? "Create branch" : `Rename branch "${oldName}"`}
          </h2>
          <button type="button" onClick={onClose} style={{ color: "var(--ink-secondary)" }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-4">
          {startPoint && (
            <div className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              Start point:{" "}
              <span className="font-mono-tabular" style={{ color: "var(--ink-primary)" }}>
                {/^[0-9a-f]{40}$/i.test(startPoint) ? startPoint.slice(0, 7) : startPoint}
              </span>
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-xs" style={{ color: "var(--ink-secondary)" }}>
              Branch name
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="feat/my-branch"
              className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            />
          </div>

          {mode === "create" && (
            <label className="flex cursor-pointer items-center gap-2 text-xs" style={{ color: "var(--ink-secondary)" }}>
              <input
                type="checkbox"
                checked={checkout}
                onChange={(e) => setCheckout(e.target.checked)}
              />
              <span>Switch to new branch immediately</span>
            </label>
          )}

          {mode === "create" && hasRemotes && (
            <label className="flex cursor-pointer items-center gap-2 text-xs" style={{ color: "var(--ink-secondary)" }}>
              <input
                type="checkbox"
                checked={publish}
                onChange={(e) => setPublish(e.target.checked)}
              />
              <span>Publish after creating</span>
            </label>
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
              disabled={!name.trim()}
              className="rounded-[4px] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              {mode === "create" ? "Create branch" : "Rename branch"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
