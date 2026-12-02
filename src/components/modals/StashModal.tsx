import { X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { DiffViewer } from "@/components/diff/DiffViewer";
import { ipc, isTauriRuntime } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import type { FileDiff } from "@/types/ipc";

interface StashCreateModalProps {
  repoPath: string;
  onClose: () => void;
}

export function StashCreateModal({ repoPath, onClose }: StashCreateModalProps) {
  const { runRepoMutation } = useGitDataStore();
  const [message, setMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [stagedOnly, setStagedOnly] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await runRepoMutation(repoPath, "Creating stash…", () =>
      ipc.createStash(repoPath, message.trim() || null, includeUntracked, stagedOnly),
    );
    if (ok) onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create stash"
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
            Stash working changes
          </h2>
          <button type="button" onClick={onClose} style={{ color: "var(--ink-secondary)" }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-4">
          <div className="space-y-1">
            <label className="block text-xs" style={{ color: "var(--ink-secondary)" }}>
              Stash message (optional)
            </label>
            <input
              type="text"
              autoFocus
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="WIP: refactor diff parser"
              className="w-full rounded-[4px] border px-2.5 py-1.5 text-xs"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            />
          </div>

          <div className="space-y-2 text-xs" style={{ color: "var(--ink-secondary)" }}>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={includeUntracked}
                onChange={(e) => setIncludeUntracked(e.target.checked)}
              />
              <span>Include untracked files (-u)</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={stagedOnly}
                onChange={(e) => setStagedOnly(e.target.checked)}
              />
              <span>Stash staged changes only (-S)</span>
            </label>
          </div>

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
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              Create stash
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface StashPreviewModalProps {
  repoPath: string;
  index: number;
  message: string;
  onClose: () => void;
}

export function StashPreviewModal({
  repoPath,
  index,
  message,
  onClose,
}: StashPreviewModalProps) {
  const { runRepoMutation, diffMode, setDiffMode, ignoreWhitespace, toggleIgnoreWhitespace } =
    useGitDataStore();
  const [files, setFiles] = useState<FileDiff[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isTauriRuntime()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void ipc
      .getStashDiff(repoPath, index)
      .then((res) => {
        setFiles(res);
        setSelectedIdx(0);
      })
      .finally(() => setLoading(false));
  }, [index, repoPath]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview stash@{${index}}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-[75vh] w-full max-w-4xl flex-col overflow-hidden rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div className="min-w-0">
            <h2 className="font-mono-tabular truncate text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              stash@&#123;{index}&#125;: {message}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void runRepoMutation(repoPath, `Applying stash@{${index}}…`, () =>
                  ipc.applyStash(repoPath, index),
                ).then((ok) => {
                  if (ok) onClose();
                });
              }}
              className="rounded-[4px] border px-2.5 py-1 text-xs"
              style={{ borderColor: "var(--border-hairline)", color: "var(--ink-primary)" }}
            >
              Apply
            </button>
            <button
              type="button"
              onClick={() => {
                void runRepoMutation(repoPath, `Popping stash@{${index}}…`, () =>
                  ipc.popStash(repoPath, index),
                ).then((ok) => {
                  if (ok) onClose();
                });
              }}
              className="rounded-[4px] px-2.5 py-1 text-xs font-medium text-white"
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              Pop
            </button>
            <button type="button" onClick={onClose} style={{ color: "var(--ink-secondary)" }}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div
            className="w-56 shrink-0 overflow-y-auto border-r p-1.5"
            style={{ borderColor: "var(--border-hairline)" }}
          >
            {files.length === 0 && !loading ? (
              <p className="p-2 text-xs" style={{ color: "var(--ink-muted)" }}>
                No file diffs in stash.
              </p>
            ) : (
              files.map((f, idx) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedIdx(idx)}
                  className="block w-full truncate rounded-[4px] px-2 py-1 text-left text-xs"
                  style={{
                    backgroundColor: idx === selectedIdx ? "var(--accent-subtle)" : "transparent",
                    color: idx === selectedIdx ? "var(--ink-primary)" : "var(--ink-secondary)",
                  }}
                >
                  {f.path}
                </button>
              ))
            )}
          </div>

          <DiffViewer
            diff={files[selectedIdx] ?? null}
            diffMode={diffMode}
            onChangeDiffMode={setDiffMode}
            ignoreWhitespace={ignoreWhitespace}
            onToggleWhitespace={toggleIgnoreWhitespace}
            loading={loading}
          />
        </div>
      </div>
    </div>
  );
}
