import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ipc, isTauriRuntime } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import type { RebaseAction, RebaseCommitItem } from "@/types/ipc";

interface RebaseDraftStep extends RebaseCommitItem {
  action: RebaseAction;
  editedMessage: string;
}

interface InteractiveRebaseModalProps {
  repoPath: string;
  baseOid: string;
  baseShortOid: string;
  initialCommits?: RebaseCommitItem[];
  onClose: () => void;
}

export function InteractiveRebaseModal({
  repoPath,
  baseOid,
  baseShortOid,
  initialCommits,
  onClose,
}: InteractiveRebaseModalProps) {
  const { runRepoMutation } = useGitDataStore();
  const [steps, setSteps] = useState<RebaseDraftStep[]>(() =>
    (initialCommits ?? []).map((c) => ({
      ...c,
      action: "pick",
      editedMessage: c.message,
    })),
  );
  const [loading, setLoading] = useState(!initialCommits);

  useEffect(() => {
    if (initialCommits || !isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void ipc
      .getRebaseCommits(repoPath, baseOid)
      .then((items) => {
        setSteps(
          items.map((c) => ({
            ...c,
            action: "pick",
            editedMessage: c.message,
          })),
        );
      })
      .finally(() => setLoading(false));
  }, [baseOid, initialCommits, repoPath]);

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const updateAction = (index: number, action: RebaseAction) => {
    setSteps((prev) =>
      prev.map((s, idx) => (idx === index ? { ...s, action } : s)),
    );
  };

  const updateMessage = (index: number, editedMessage: string) => {
    setSteps((prev) =>
      prev.map((s, idx) => (idx === index ? { ...s, editedMessage } : s)),
    );
  };

  const handleExecute = async () => {
    if (steps.length === 0) return;
    const payload = steps.map((s) => ({
      oid: s.oid,
      action: s.action,
      message:
        s.action === "reword" || s.action === "squash" ? s.editedMessage : null,
    }));

    const ok = await runRepoMutation(repoPath, "Running interactive rebase…", () =>
      ipc.runInteractiveRebase(repoPath, baseOid, payload),
    );
    if (!ok) return;
    // A conflict leaves the rebase paused; take the user to where they resolve it.
    if (useRepoStore.getState().summaries[repoPath]?.inProgressState) {
      useUiStore.getState().setActiveView("merge");
    }
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Interactive rebase"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div>
            <h2 className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              Interactive rebase onto {baseShortOid}
            </h2>
            <p className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              Oldest commit is applied first from top to bottom.
            </p>
          </div>
          <button type="button" onClick={onClose} style={{ color: "var(--ink-secondary)" }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {loading ? (
            <p className="p-4 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
              Loading commits…
            </p>
          ) : steps.length === 0 ? (
            <p className="p-4 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
              No commits found between {baseShortOid} and HEAD.
            </p>
          ) : (
            <div className="space-y-2">
              {steps.map((step, idx) => (
                <div
                  key={step.oid}
                  className="rounded-[5px] border p-2.5"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    opacity: step.action === "drop" ? 0.55 : 1,
                  }}
                >
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Action for ${step.shortOid}`}
                      value={step.action}
                      onChange={(e) => updateAction(idx, e.target.value as RebaseAction)}
                      className="rounded-[4px] border px-2 py-1 text-xs"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-hairline)",
                        color: "var(--ink-primary)",
                      }}
                    >
                      <option value="pick">pick</option>
                      <option value="reword">reword</option>
                      <option value="squash">squash</option>
                      <option value="fixup">fixup</option>
                      <option value="drop">drop</option>
                    </select>

                    <span
                      className="font-mono-tabular shrink-0 text-[11px]"
                      style={{ color: "var(--accent-primary)" }}
                    >
                      {step.shortOid}
                    </span>

                    <span
                      className="min-w-0 flex-1 truncate text-xs"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      {step.summary}
                    </span>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Move ${step.shortOid} up`}
                        disabled={idx === 0}
                        onClick={() => moveStep(idx, -1)}
                        className="rounded border p-1 disabled:opacity-35"
                        style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${step.shortOid} down`}
                        disabled={idx === steps.length - 1}
                        onClick={() => moveStep(idx, 1)}
                        className="rounded border p-1 disabled:opacity-35"
                        style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {(step.action === "reword" || step.action === "squash") && (
                    <textarea
                      rows={2}
                      value={step.editedMessage}
                      onChange={(e) => updateMessage(idx, e.target.value)}
                      placeholder="New commit message…"
                      className="mt-2 w-full resize-none rounded-[4px] border p-2 text-xs"
                      style={{
                        backgroundColor: "var(--bg-input)",
                        borderColor: "var(--border-hairline)",
                        color: "var(--ink-primary)",
                      }}
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          className="flex justify-end gap-2 border-t px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <button
            type="button"
            onClick={onClose}
            className="rounded-[4px] border px-3 py-1.5 text-xs"
            style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={steps.length === 0}
            onClick={() => void handleExecute()}
            className="rounded-[4px] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-45"
            style={{ backgroundColor: "var(--accent-primary)" }}
          >
            Execute rebase
          </button>
        </div>
      </div>
    </div>
  );
}
