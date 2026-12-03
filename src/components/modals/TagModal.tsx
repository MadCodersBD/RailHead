import { X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ipc } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";

interface TagModalProps {
  repoPath: string;
  targetOid?: string;
  onClose: () => void;
}

export function TagModal({ repoPath, targetOid, onClose }: TagModalProps) {
  const { runRepoMutation } = useGitDataStore();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    const ok = await runRepoMutation(repoPath, `Creating tag ${trimmed}…`, () =>
      ipc.createTag(
        repoPath,
        trimmed,
        targetOid ?? null,
        message.trim() || null,
      ),
    );
    if (ok) onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create tag"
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
            Create tag
          </h2>
          <button type="button" onClick={onClose} style={{ color: "var(--ink-secondary)" }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-4">
          {targetOid && (
            <div className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              Target commit:{" "}
              <span className="font-mono-tabular" style={{ color: "var(--ink-primary)" }}>
                {/^[0-9a-f]{40}$/i.test(targetOid) ? targetOid.slice(0, 7) : targetOid}
              </span>
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-xs" style={{ color: "var(--ink-secondary)" }}>
              Tag name
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="v0.2.0"
              className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs" style={{ color: "var(--ink-secondary)" }}>
              Annotation message (optional — leave blank for lightweight tag)
            </label>
            <textarea
              rows={2}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Release notes or tag annotation…"
              className="w-full resize-none rounded-[4px] border p-2 text-xs"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            />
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
              disabled={!name.trim()}
              className="rounded-[4px] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              Create tag
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
