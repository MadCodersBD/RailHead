import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CloudUpload,
  FolderGit2,
  GitBranch,
  Loader2,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  X,
} from "lucide-react";
import { unpublishedHead } from "@/lib/upstream";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import type { RepoSummary } from "@/types/ipc";

function RailheadMark() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M7 4V20M7 14L17 7V4"
        stroke="var(--accent-primary)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="7" cy="5.5" r="2.2" fill="var(--bg-surface)" stroke="var(--ink-primary)" strokeWidth="1.6" />
      <circle cx="7" cy="18.5" r="2.2" fill="var(--bg-surface)" stroke="var(--ink-primary)" strokeWidth="1.6" />
      <circle cx="17" cy="5.5" r="2.2" fill="var(--sem-added)" />
    </svg>
  );
}

export function TopCommandBar() {
  const {
    openTabs,
    activeRepoPath,
    summaries,
    busyAction,
    pendingSyncByRepo,
    setActiveTab,
    closeTab,
    fetchRepo,
    pullRepo,
    pushRepo,
    syncRepo,
  } = useRepoStore();

  const {
    themeMode,
    cycleThemeMode,
    setCommandPaletteOpen,
    setRepoModalMode,
    setActiveModal,
  } = useUiStore();

  const activeRepo: RepoSummary | undefined = activeRepoPath
    ? summaries[activeRepoPath]
    : undefined;
  const hasPendingSync = Boolean(activeRepo && pendingSyncByRepo[activeRepo.path]);

  const headBranch = activeRepo?.isDetached
    ? undefined
    : activeRepo?.localBranches.find((b) => b.isHead);
  const unpublished = Boolean(unpublishedHead(activeRepo));

  const ThemeIcon =
    themeMode === "system" ? Monitor : themeMode === "dark" ? Moon : Sun;
  const themeLabel =
    themeMode === "system"
      ? "Theme: System"
      : themeMode === "dark"
        ? "Theme: Slate Foundry"
        : "Theme: Drafting Vellum";

  return (
    <header
      className="flex h-10 shrink-0 items-center justify-between border-b px-2.5 select-none"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      {/* Left: Brand mark + Multi-repo tabs */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="flex items-center gap-2 pr-1">
          <RailheadMark />
          <span
            className="text-[13px] font-semibold tracking-tight"
            style={{ color: "var(--ink-primary)" }}
          >
            Railhead
          </span>
        </div>

        <div
          className="h-4 w-px shrink-0"
          style={{ backgroundColor: "var(--border-hairline)" }}
        />

        <nav
          aria-label="Open repositories"
          className="flex min-w-0 items-center gap-1 overflow-x-auto"
        >
          {openTabs.map((tabPath) => {
            const summary = summaries[tabPath];
            const isActive = tabPath === activeRepoPath;
            const label =
              summary?.name ?? tabPath.split(/[\\/]/).filter(Boolean).pop() ?? tabPath;
            const isDirty = (summary?.changedCount ?? 0) > 0;

            return (
              <div
                key={tabPath}
                className="group flex h-7 max-w-[190px] items-center gap-1.5 rounded-[4px] border px-2 text-xs transition-colors"
                style={{
                  backgroundColor: isActive ? "var(--bg-canvas)" : "transparent",
                  borderColor: isActive ? "var(--border-strong)" : "transparent",
                  color: isActive ? "var(--ink-primary)" : "var(--ink-secondary)",
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab(tabPath)}
                  title={tabPath}
                  className="flex min-w-0 items-center gap-1.5 text-left"
                >
                  <FolderGit2 className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  <span className="truncate font-medium">{label}</span>
                  {isDirty && (
                    <span
                      title={`${summary?.changedCount} uncommitted changes`}
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: "var(--sem-warn)" }}
                    />
                  )}
                </button>

                <button
                  type="button"
                  aria-label={`Close ${label}`}
                  onClick={() => void closeTab(tabPath)}
                  className="ml-0.5 rounded p-0.5 opacity-60 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setRepoModalMode("open")}
            title="Open, clone, or initialize repository"
            className="flex h-7 items-center gap-1 rounded-[4px] border px-2 text-xs hover:bg-black/10"
            style={{
              borderColor: "var(--border-hairline)",
              color: "var(--ink-secondary)",
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Open</span>
          </button>
        </nav>
      </div>

      {/* Right: Branch status + Remote actions + Theme + Command Palette */}
      <div className="flex shrink-0 items-center gap-1.5 pl-2">
        {activeRepo && (
          <>
            <div
              className="hidden items-center gap-1.5 rounded-[4px] border px-2 py-1 text-xs sm:flex"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
              title={
                activeRepo.isDetached
                  ? `Detached HEAD at ${activeRepo.headOid ?? ""}`
                  : `Current branch: ${activeRepo.headBranch ?? "unborn"}`
              }
            >
              <GitBranch className="h-3.5 w-3.5" style={{ color: "var(--accent-primary)" }} />
              <span className="font-mono-tabular max-w-[160px] truncate text-[12px]">
                {activeRepo.isDetached
                  ? `detached@${activeRepo.headOid?.slice(0, 7) ?? "HEAD"}`
                  : activeRepo.headBranch ?? "unborn"}
              </span>
            </div>

            {headBranch && (
              <button
                type="button"
                onClick={() =>
                  setActiveModal({ type: "branch-upstream", branchName: headBranch.name })
                }
                title={
                  headBranch.upstream
                    ? `Tracks ${headBranch.upstream}. Click to change.`
                    : "This branch is not on a remote yet. Click to publish."
                }
                className="font-mono-tabular h-7 max-w-[200px] truncate rounded-[4px] border px-2 text-[11px]"
                style={{
                  borderColor: "var(--border-hairline)",
                  color: headBranch.upstream ? "var(--ink-secondary)" : "var(--sem-warn)",
                }}
              >
                {headBranch.upstream ? `→ ${headBranch.upstream}` : "Not published"}
              </button>
            )}

            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void fetchRepo()}
              title="Fetch all remotes (Ctrl+Shift+F)"
              className="flex h-7 items-center gap-1.5 rounded-[4px] border px-2.5 text-xs font-medium disabled:opacity-50"
              style={{
                borderColor: "var(--border-hairline)",
                backgroundColor: "var(--bg-elevated)",
                color: "var(--ink-primary)",
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${busyAction?.startsWith("Fetching") ? "animate-spin" : ""}`}
              />
              <span>Fetch</span>
            </button>

            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void pullRepo()}
              title="Pull current branch"
              className="flex h-7 items-center gap-1 rounded-[4px] border px-2.5 text-xs font-medium disabled:opacity-50"
              style={{
                borderColor: "var(--border-hairline)",
                backgroundColor: "var(--bg-elevated)",
                color: "var(--ink-primary)",
              }}
            >
              <ArrowDown className="h-3.5 w-3.5" />
              <span>Pull</span>
              {activeRepo.behind > 0 && (
                <span
                  className="font-mono-tabular rounded px-1 text-[11px]"
                  style={{
                    backgroundColor: "var(--accent-subtle)",
                    color: "var(--accent-primary)",
                  }}
                >
                  {activeRepo.behind}
                </span>
              )}
            </button>

            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void pushRepo()}
              title={`${unpublished ? "Publish" : "Push"} current branch (Ctrl+Shift+P)`}
              className="flex h-7 items-center gap-1 rounded-[4px] border px-2.5 text-xs font-medium disabled:opacity-50"
              style={{
                borderColor: "var(--border-hairline)",
                backgroundColor: "var(--bg-elevated)",
                color: "var(--ink-primary)",
              }}
            >
              {unpublished ? (
                <CloudUpload className="h-3.5 w-3.5" />
              ) : (
                <ArrowUp className="h-3.5 w-3.5" />
              )}
              <span>{unpublished ? "Publish" : "Push"}</span>
              {activeRepo.ahead > 0 && (
                <span
                  className="font-mono-tabular rounded px-1 text-[11px]"
                  style={{
                    backgroundColor: "var(--sem-added-subtle)",
                    color: "var(--sem-added)",
                  }}
                >
                  {activeRepo.ahead}
                </span>
              )}
            </button>

            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void syncRepo()}
              title={
                hasPendingSync
                  ? "Sync paused on conflict — push is held until conflicts are resolved (click to open Merge Resolver)"
                  : "Sync current branch (Pull then Push)"
              }
              className="flex h-7 items-center gap-1 rounded-[4px] border px-2.5 text-xs font-medium disabled:opacity-50"
              style={{
                borderColor: hasPendingSync ? "var(--sem-warn)" : "var(--border-hairline)",
                backgroundColor: "var(--bg-elevated)",
                color: "var(--ink-primary)",
              }}
            >
              {busyAction?.startsWith("Syncing") ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowUpDown className="h-3.5 w-3.5" />
              )}
              <span>Sync</span>
              {hasPendingSync && (
                <span
                  className="rounded px-1 text-[10px] font-semibold"
                  style={{
                    backgroundColor: "var(--sem-warn-subtle)",
                    color: "var(--sem-warn)",
                  }}
                >
                  Held
                </span>
              )}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={cycleThemeMode}
          title={`${themeLabel} (click to switch)`}
          aria-label={themeLabel}
          className="flex h-7 w-7 items-center justify-center rounded-[4px] border"
          style={{
            borderColor: "var(--border-hairline)",
            color: "var(--ink-secondary)",
          }}
        >
          <ThemeIcon className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          title="Command Palette (Ctrl+K)"
          className="flex h-7 items-center gap-1.5 rounded-[4px] border px-2 text-xs"
          style={{
            borderColor: "var(--border-hairline)",
            backgroundColor: "var(--bg-canvas)",
            color: "var(--ink-secondary)",
          }}
        >
          <Search className="h-3.5 w-3.5" />
          <span className="font-mono-tabular text-[11px]">Ctrl+K</span>
        </button>
      </div>
    </header>
  );
}
