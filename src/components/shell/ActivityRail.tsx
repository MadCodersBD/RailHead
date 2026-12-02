import {
  FileDiff,
  GitCommitHorizontal,
  GitMerge,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
} from "lucide-react";
import type { ComponentType } from "react";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import type { ViewId } from "@/types/ipc";

interface RailItem {
  id: ViewId;
  label: string;
  shortcut: string;
  icon: ComponentType<{ className?: string }>;
}

const RAIL_ITEMS: RailItem[] = [
  { id: "history", label: "History", shortcut: "Ctrl+1", icon: GitCommitHorizontal },
  { id: "changes", label: "Changes", shortcut: "Ctrl+2", icon: FileDiff },
  { id: "actions", label: "Actions", shortcut: "Ctrl+3", icon: Play },
  { id: "releases", label: "Releases", shortcut: "Ctrl+4", icon: Package },
  { id: "merge", label: "Merge", shortcut: "Ctrl+5", icon: GitMerge },
];

export function ActivityRail() {
  const { activeView, setActiveView, sidebarOpen, toggleSidebar } = useUiStore();
  const { activeRepoPath, summaries } = useRepoStore();
  const activeRepo = activeRepoPath ? summaries[activeRepoPath] : undefined;

  const changedCount = activeRepo?.changedCount ?? 0;
  const conflictCount = activeRepo?.conflictedCount ?? 0;

  return (
    <aside
      aria-label="Primary workspaces"
      className="flex w-11 shrink-0 flex-col items-center justify-between border-r py-2 select-none"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div className="flex flex-col items-center gap-1.5">
        {RAIL_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          const badgeCount =
            item.id === "changes"
              ? changedCount
              : item.id === "merge"
                ? conflictCount
                : 0;
          const isConflictAlert = item.id === "merge" && conflictCount > 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              title={`${item.label} (${item.shortcut})`}
              aria-label={item.label}
              aria-current={isActive ? "page" : undefined}
              className="relative flex h-9 w-9 items-center justify-center rounded-[5px] transition-colors"
              style={{
                backgroundColor: isActive ? "var(--bg-elevated)" : "transparent",
                color: isConflictAlert
                  ? "var(--sem-removed)"
                  : isActive
                    ? "var(--ink-primary)"
                    : "var(--ink-secondary)",
              }}
            >
              {isActive && (
                <span
                  className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r"
                  style={{ backgroundColor: "var(--accent-primary)" }}
                />
              )}
              <Icon className="h-[18px] w-[18px]" />
              {badgeCount > 0 && (
                <span
                  className="font-mono-tabular absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-semibold"
                  style={{
                    backgroundColor: isConflictAlert
                      ? "var(--sem-removed)"
                      : "var(--accent-primary)",
                    color: "#ffffff",
                  }}
                >
                  {badgeCount > 99 ? "99+" : badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={toggleSidebar}
        title={sidebarOpen ? "Collapse repository sidebar" : "Expand repository sidebar"}
        aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
        className="flex h-8 w-8 items-center justify-center rounded-[4px]"
        style={{ color: "var(--ink-secondary)" }}
      >
        {sidebarOpen ? (
          <PanelLeftClose className="h-4 w-4" />
        ) : (
          <PanelLeftOpen className="h-4 w-4" />
        )}
      </button>
    </aside>
  );
}
