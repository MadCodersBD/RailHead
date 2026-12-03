import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ipc } from "@/lib/ipc";
import type { PaletteAction } from "@/lib/keybindings";
import { useCiStore } from "@/stores/ciStore";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveView,
    toggleSidebar,
    toggleLogDrawer,
    cycleThemeMode,
    setRepoModalMode,
    setActiveModal,
    setShortcutsModalOpen,
  } = useUiStore();
  const { runRepoMutation } = useGitDataStore();
  const { setAuthModalOpen, loadActionsData, loadCommitCiStatuses } = useCiStore();

  const {
    openTabs,
    activeRepoPath,
    summaries,
    setActiveTab,
    fetchRepo,
    pullRepo,
    pushRepo,
    syncRepo,
    checkoutBranch,
  } = useRepoStore();

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const activeRepo = activeRepoPath ? summaries[activeRepoPath] : undefined;

  const actions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = [
      {
        id: "view-history",
        label: "Go to History graph",
        category: "Navigation",
        shortcut: "Ctrl+1",
        run: () => setActiveView("history"),
      },
      {
        id: "view-changes",
        label: "Go to Working tree changes",
        category: "Navigation",
        shortcut: "Ctrl+2",
        run: () => setActiveView("changes"),
      },
      {
        id: "view-actions",
        label: "Go to CI/CD Actions",
        category: "Navigation",
        shortcut: "Ctrl+3",
        run: () => setActiveView("actions"),
      },
      {
        id: "view-releases",
        label: "Go to Releases & Packages",
        category: "Navigation",
        shortcut: "Ctrl+4",
        run: () => setActiveView("releases"),
      },
      {
        id: "view-merge",
        label: "Go to Merge conflict resolver",
        category: "Navigation",
        shortcut: "Ctrl+5",
        run: () => setActiveView("merge"),
      },
      {
        id: "repo-open",
        label: "Open local repository…",
        category: "Repository",
        run: () => setRepoModalMode("open"),
      },
      {
        id: "repo-clone",
        label: "Clone remote repository…",
        category: "Repository",
        run: () => setRepoModalMode("clone"),
      },
      {
        id: "repo-init",
        label: "Initialize new Git repository…",
        category: "Repository",
        run: () => setRepoModalMode("init"),
      },
      {
        id: "wb-sidebar",
        label: "Toggle repository sidebar",
        category: "Workbench",
        run: () => toggleSidebar(),
      },
      {
        id: "wb-logs",
        label: "Toggle Git command log drawer",
        category: "Workbench",
        shortcut: "Ctrl+`",
        run: () => toggleLogDrawer(),
      },
      {
        id: "wb-theme",
        label: "Switch color theme (System / Dark / Light)",
        category: "Workbench",
        run: () => cycleThemeMode(),
      },
      {
        id: "forge-auth",
        label: "Connect Forge account (GitHub / GitLab / Forgejo)…",
        category: "Actions",
        run: () => setAuthModalOpen(true),
      },
      {
        id: "wb-shortcuts",
        label: "Show keyboard shortcuts",
        category: "Workbench",
        shortcut: "?",
        run: () => setShortcutsModalOpen(true),
      },
    ];

    if (activeRepo) {
      list.push(
        {
          id: "git-fetch",
          label: "Fetch all remotes",
          category: "Git",
          shortcut: "Ctrl+Shift+F",
          run: () => fetchRepo(),
        },
        {
          id: "git-pull",
          label: "Pull current branch",
          category: "Git",
          run: () => pullRepo(),
        },
        {
          id: "git-push",
          label: "Push current branch",
          category: "Git",
          shortcut: "Ctrl+Shift+P",
          run: () => pushRepo(),
        },
        {
          id: "git-sync",
          label: "Sync current branch (Pull & Push)",
          category: "Git",
          run: () => syncRepo(),
        },
        {
          id: "git-stage-all",
          label: "Stage all working changes",
          category: "Git",
          run: () =>
            runRepoMutation(activeRepo.path, "Staging all changes…", () =>
              ipc.stageAll(activeRepo.path),
            ),
        },
        {
          id: "git-unstage-all",
          label: "Unstage all changes",
          category: "Git",
          run: () =>
            runRepoMutation(activeRepo.path, "Unstaging all changes…", () =>
              ipc.unstageAll(activeRepo.path),
            ),
        },
        {
          id: "git-branch-create",
          label: "Create new branch…",
          category: "Branch",
          run: () => setActiveModal({ type: "branch-create" }),
        },
        {
          id: "git-tag-create",
          label: "Create new tag…",
          category: "Git",
          run: () => setActiveModal({ type: "tag-create" }),
        },
        {
          id: "git-stash-create",
          label: "Stash working changes…",
          category: "Git",
          run: () => setActiveModal({ type: "stash-create" }),
        },
        {
          id: "ci-run-workflow",
          label: "Run GitHub Actions workflow…",
          category: "Actions",
          run: () => setActiveView("actions"),
        },
        {
          id: "ci-refresh-runs",
          label: "Refresh CI/CD runs",
          category: "Actions",
          run: () => {
            void loadActionsData(activeRepo.path);
            void loadCommitCiStatuses(activeRepo.path);
          },
        },
        {
          id: "release-create",
          label: "Create new Release…",
          category: "Releases",
          run: () => setActiveView("releases"),
        },
      );

      for (const b of activeRepo.localBranches) {
        if (!b.isHead) {
          list.push({
            id: `checkout-${b.name}`,
            label: `Checkout branch: ${b.name}`,
            category: "Branch",
            keywords: b.name,
            run: () => checkoutBranch(b.name),
          });
        }
      }
    }

    for (const tabPath of openTabs) {
      if (tabPath !== activeRepoPath) {
        const name = summaries[tabPath]?.name ?? tabPath;
        list.push({
          id: `tab-${tabPath}`,
          label: `Switch repository tab: ${name}`,
          category: "Repository",
          keywords: tabPath,
          run: () => setActiveTab(tabPath),
        });
      }
    }

    return list;
  }, [
    activeRepo,
    activeRepoPath,
    checkoutBranch,
    cycleThemeMode,
    fetchRepo,
    loadActionsData,
    loadCommitCiStatuses,
    openTabs,
    pullRepo,
    pushRepo,
    syncRepo,
    runRepoMutation,
    setActiveModal,
    setActiveTab,
    setActiveView,
    setAuthModalOpen,
    setRepoModalMode,
    setShortcutsModalOpen,
    summaries,
    toggleLogDrawer,
    toggleSidebar,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        (a.keywords?.toLowerCase().includes(q) ?? false),
    );
  }, [actions, query]);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery("");
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [commandPaletteOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const execute = (action: PaletteAction | undefined) => {
    if (!action) return;
    setCommandPaletteOpen(false);
    void action.run();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-20"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCommandPaletteOpen(false);
      }}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex items-center gap-2 border-b px-3 py-2.5"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: "var(--ink-secondary)" }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setCommandPaletteOpen(false);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((i) => Math.min(i + 1, Math.max(filtered.length - 1, 0)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                execute(filtered[selectedIndex]);
              }
            }}
            placeholder="Type a command, branch, or repository…"
            className="w-full bg-transparent text-[13px] outline-none"
            style={{ color: "var(--ink-primary)" }}
          />
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs" style={{ color: "var(--ink-muted)" }}>
              No matching commands.
            </p>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => execute(item)}
                  className="flex w-full items-center justify-between rounded-[4px] px-2.5 py-2 text-left text-xs"
                  style={{
                    backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                    color: active ? "var(--ink-primary)" : "var(--ink-secondary)",
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
                        color: "var(--ink-muted)",
                      }}
                    >
                      {item.category}
                    </span>
                    <span className="truncate font-medium">{item.label}</span>
                  </div>
                  {item.shortcut && (
                    <span
                      className="font-mono-tabular ml-2 shrink-0 text-[11px]"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      {item.shortcut}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
