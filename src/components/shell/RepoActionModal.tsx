import { FolderOpen, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { pickDirectory } from "@/lib/ipc";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import type { RepoModalMode } from "@/types/ipc";

export function RepoActionModal() {
  const { repoModalMode, setRepoModalMode } = useUiStore();
  const { openRepo, cloneRepo, initRepo, busyAction } = useRepoStore();

  const [openPath, setOpenPath] = useState("");
  const [cloneUrl, setCloneUrl] = useState("");
  const [cloneDest, setCloneDest] = useState("");
  const [initPath, setInitPath] = useState("");
  const [initBranch, setInitBranch] = useState("main");

  if (!repoModalMode) return null;

  const tabs: Array<{ id: Exclude<RepoModalMode, null>; label: string }> = [
    { id: "open", label: "Open local" },
    { id: "clone", label: "Clone URL" },
    { id: "init", label: "Initialize new" },
  ];

  const handleBrowse = async (setter: (val: string) => void, title: string) => {
    const selected = await pickDirectory(title);
    if (selected) setter(selected);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (repoModalMode === "open" && openPath.trim()) {
      await openRepo(openPath.trim());
      setRepoModalMode(null);
    } else if (repoModalMode === "clone" && cloneUrl.trim() && cloneDest.trim()) {
      await cloneRepo(cloneUrl.trim(), cloneDest.trim());
      setRepoModalMode(null);
    } else if (repoModalMode === "init" && initPath.trim()) {
      await initRepo(initPath.trim(), initBranch.trim() || "main");
      setRepoModalMode(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Repository action"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setRepoModalMode(null);
      }}
    >
      <div
        className="w-full max-w-lg rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div className="flex items-center gap-1">
            {tabs.map((tab) => {
              const active = repoModalMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRepoModalMode(tab.id)}
                  className="rounded-[4px] px-2.5 py-1 text-xs font-medium"
                  style={{
                    backgroundColor: active ? "var(--bg-elevated)" : "transparent",
                    color: active ? "var(--ink-primary)" : "var(--ink-secondary)",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-label="Close modal"
            onClick={() => setRepoModalMode(null)}
            className="rounded p-1 hover:bg-white/5"
            style={{ color: "var(--ink-secondary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-4">
          {repoModalMode === "open" && (
            <div className="space-y-1.5">
              <label
                htmlFor="open-repo-path"
                className="block text-xs font-medium"
                style={{ color: "var(--ink-secondary)" }}
              >
                Local repository folder
              </label>
              <div className="flex gap-2">
                <input
                  id="open-repo-path"
                  type="text"
                  value={openPath}
                  onChange={(e) => setOpenPath(e.target.value)}
                  placeholder="D:\Projects\my-repo or /home/user/my-repo"
                  className="font-mono-tabular flex-1 rounded-[4px] border px-2.5 py-1.5 text-xs"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-primary)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => void handleBrowse(setOpenPath, "Select Git repository")}
                  className="flex items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs"
                  style={{
                    borderColor: "var(--border-hairline)",
                    backgroundColor: "var(--bg-elevated)",
                    color: "var(--ink-primary)",
                  }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Browse</span>
                </button>
              </div>
            </div>
          )}

          {repoModalMode === "clone" && (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="clone-url"
                  className="block text-xs font-medium"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Remote repository URL
                </label>
                <input
                  id="clone-url"
                  type="text"
                  value={cloneUrl}
                  onChange={(e) => setCloneUrl(e.target.value)}
                  placeholder="https://github.com/org/repo.git or git@github.com:org/repo.git"
                  className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="clone-dest"
                  className="block text-xs font-medium"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Destination folder
                </label>
                <div className="flex gap-2">
                  <input
                    id="clone-dest"
                    type="text"
                    value={cloneDest}
                    onChange={(e) => setCloneDest(e.target.value)}
                    placeholder="D:\Projects\cloned-repo"
                    className="font-mono-tabular flex-1 rounded-[4px] border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-input)",
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowse(setCloneDest, "Select clone destination")}
                    className="flex items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs"
                    style={{
                      borderColor: "var(--border-hairline)",
                      backgroundColor: "var(--bg-elevated)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Browse</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {repoModalMode === "init" && (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="init-path"
                  className="block text-xs font-medium"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Directory to initialize
                </label>
                <div className="flex gap-2">
                  <input
                    id="init-path"
                    type="text"
                    value={initPath}
                    onChange={(e) => setInitPath(e.target.value)}
                    placeholder="D:\Projects\new-repo"
                    className="font-mono-tabular flex-1 rounded-[4px] border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-input)",
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-primary)",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowse(setInitPath, "Select folder to initialize")}
                    className="flex items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs"
                    style={{
                      borderColor: "var(--border-hairline)",
                      backgroundColor: "var(--bg-elevated)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Browse</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="init-branch"
                  className="block text-xs font-medium"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Initial branch name
                </label>
                <input
                  id="init-branch"
                  type="text"
                  value={initBranch}
                  onChange={(e) => setInitBranch(e.target.value)}
                  className="font-mono-tabular w-44 rounded-[4px] border px-2.5 py-1.5 text-xs"
                  style={{
                    backgroundColor: "var(--bg-input)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRepoModalMode(null)}
              className="rounded-[4px] border px-3 py-1.5 text-xs"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--ink-secondary)",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(busyAction)}
              className="rounded-[4px] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              {repoModalMode === "open"
                ? "Open repository"
                : repoModalMode === "clone"
                  ? "Clone repository"
                  : "Initialize repository"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
