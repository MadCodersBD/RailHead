import { create } from "zustand";
import { extractErrorMessage, ipc, isTauriRuntime } from "@/lib/ipc";
import type { AppInfo, CommandLogEntry, RecentRepo, RepoSummary } from "@/types/ipc";

const RECENT_STORAGE_KEY = "railhead.recentRepos";
const TABS_STORAGE_KEY = "railhead.openTabs";

function loadRecentRepos(): RecentRepo[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentRepos(items: RecentRepo[]): void {
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(items.slice(0, 10)));
  } catch {
    // ignore
  }
}

function loadSavedTabs(): string[] {
  try {
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTabs(tabs: string[]): void {
  try {
    localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(tabs));
  } catch {
    // ignore
  }
}

interface RepoState {
  appInfo: AppInfo | null;
  openTabs: string[];
  activeRepoPath: string | null;
  recentRepos: RecentRepo[];
  summaries: Record<string, RepoSummary>;
  commandLogs: CommandLogEntry[];
  busyAction: string | null;
  errorBanner: string | null;

  bootstrap: () => Promise<() => void>;
  openRepo: (path: string) => Promise<void>;
  closeTab: (path: string) => Promise<void>;
  setActiveTab: (path: string) => void;
  refreshRepo: (path: string) => Promise<void>;
  initRepo: (path: string, initialBranch?: string) => Promise<void>;
  cloneRepo: (url: string, destination: string) => Promise<void>;
  fetchRepo: () => Promise<void>;
  pullRepo: () => Promise<void>;
  pushRepo: () => Promise<void>;
  checkoutBranch: (branchName: string) => Promise<void>;
  clearLogs: () => Promise<void>;
  dismissError: () => void;
}

export const useRepoStore = create<RepoState>((set, get) => {
  const upsertSummary = (summary: RepoSummary) => {
    const currentTabs = get().openTabs;
    const nextTabs = currentTabs.includes(summary.path)
      ? currentTabs
      : [...currentTabs, summary.path];
    saveTabs(nextTabs);

    const nextRecents = [
      { path: summary.path, name: summary.name, lastOpened: Date.now() },
      ...get().recentRepos.filter((r) => r.path !== summary.path),
    ].slice(0, 10);
    saveRecentRepos(nextRecents);

    set((state) => ({
      openTabs: nextTabs,
      activeRepoPath: summary.path,
      recentRepos: nextRecents,
      summaries: { ...state.summaries, [summary.path]: summary },
      errorBanner: null,
    }));
  };

  return {
    appInfo: null,
    openTabs: [],
    activeRepoPath: null,
    recentRepos: loadRecentRepos(),
    summaries: {},
    commandLogs: [],
    busyAction: null,
    errorBanner: null,

    bootstrap: async () => {
      if (!isTauriRuntime()) {
        return () => {};
      }

      const unlisteners: Array<() => void> = [];
      let refreshTimer: number | null = null;

      try {
        const [appInfo, existingLogs] = await Promise.all([
          ipc.getAppInfo(),
          ipc.getCommandLogs(),
        ]);
        set({ appInfo, commandLogs: existingLogs });

        unlisteners.push(
          await ipc.onCommandStarted((entry) => {
            set((state) => ({
              commandLogs: [...state.commandLogs, entry].slice(-200),
            }));
          }),
        );

        unlisteners.push(
          await ipc.onCommandOutput((ev) => {
            set((state) => ({
              commandLogs: state.commandLogs.map((entry) => {
                if (entry.id !== ev.id) return entry;
                return ev.stream === "stderr"
                  ? { ...entry, stderrLines: [...entry.stderrLines, ev.line] }
                  : { ...entry, stdoutLines: [...entry.stdoutLines, ev.line] };
              }),
            }));
          }),
        );

        unlisteners.push(
          await ipc.onCommandFinished((finished) => {
            set((state) => ({
              commandLogs: state.commandLogs.map((entry) =>
                entry.id === finished.id ? finished : entry,
              ),
            }));
          }),
        );

        unlisteners.push(
          await ipc.onRepoFsChanged((ev) => {
            if (refreshTimer !== null) {
              window.clearTimeout(refreshTimer);
            }
            refreshTimer = window.setTimeout(() => {
              if (get().openTabs.includes(ev.repoPath)) {
                void get().refreshRepo(ev.repoPath);
              }
            }, 150);
          }),
        );

        const savedTabs = loadSavedTabs();
        for (const tabPath of savedTabs) {
          try {
            const summary = await ipc.openRepo(tabPath);
            upsertSummary(summary);
          } catch {
            // Skip tabs whose paths are no longer valid
          }
        }
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      }

      return () => {
        if (refreshTimer !== null) {
          window.clearTimeout(refreshTimer);
        }
        for (const unlisten of unlisteners) {
          unlisten();
        }
      };
    },

    openRepo: async (path) => {
      set({ busyAction: "Opening repository…", errorBanner: null });
      try {
        const summary = await ipc.openRepo(path);
        upsertSummary(summary);
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      } finally {
        set({ busyAction: null });
      }
    },

    closeTab: async (path) => {
      if (isTauriRuntime()) {
        try {
          await ipc.closeRepo(path);
        } catch {
          // ignore unwatch failures
        }
      }

      const nextTabs = get().openTabs.filter((t) => t !== path);
      saveTabs(nextTabs);
      const currentActive = get().activeRepoPath;
      const nextActive =
        currentActive === path ? nextTabs[nextTabs.length - 1] ?? null : currentActive;

      set((state) => {
        const nextSummaries = { ...state.summaries };
        delete nextSummaries[path];
        return {
          openTabs: nextTabs,
          activeRepoPath: nextActive,
          summaries: nextSummaries,
        };
      });
    },

    setActiveTab: (path) => set({ activeRepoPath: path }),

    refreshRepo: async (path) => {
      if (!isTauriRuntime()) return;
      try {
        const summary = await ipc.getRepoSummary(path);
        set((state) => ({
          summaries: { ...state.summaries, [summary.path]: summary },
        }));
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      }
    },

    initRepo: async (path, initialBranch) => {
      set({ busyAction: "Initializing repository…", errorBanner: null });
      try {
        const summary = await ipc.initRepo(path, initialBranch);
        upsertSummary(summary);
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      } finally {
        set({ busyAction: null });
      }
    },

    cloneRepo: async (url, destination) => {
      set({ busyAction: "Cloning repository…", errorBanner: null });
      try {
        const summary = await ipc.cloneRepo(url, destination);
        upsertSummary(summary);
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      } finally {
        set({ busyAction: null });
      }
    },

    fetchRepo: async () => {
      const repoPath = get().activeRepoPath;
      if (!repoPath) return;
      set({ busyAction: "Fetching remotes…", errorBanner: null });
      try {
        const summary = await ipc.gitFetch(repoPath);
        upsertSummary(summary);
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      } finally {
        set({ busyAction: null });
      }
    },

    pullRepo: async () => {
      const repoPath = get().activeRepoPath;
      if (!repoPath) return;
      set({ busyAction: "Pulling changes…", errorBanner: null });
      try {
        const summary = await ipc.gitPull(repoPath);
        upsertSummary(summary);
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      } finally {
        set({ busyAction: null });
      }
    },

    pushRepo: async () => {
      const repoPath = get().activeRepoPath;
      if (!repoPath) return;
      set({ busyAction: "Pushing changes…", errorBanner: null });
      try {
        const summary = await ipc.gitPush(repoPath);
        upsertSummary(summary);
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      } finally {
        set({ busyAction: null });
      }
    },

    checkoutBranch: async (branchName) => {
      const repoPath = get().activeRepoPath;
      if (!repoPath) return;
      set({ busyAction: `Switching to ${branchName}…`, errorBanner: null });
      try {
        const summary = await ipc.gitCheckout(repoPath, branchName);
        upsertSummary(summary);
      } catch (err) {
        set({ errorBanner: extractErrorMessage(err) });
      } finally {
        set({ busyAction: null });
      }
    },

    clearLogs: async () => {
      if (isTauriRuntime()) {
        await ipc.clearCommandLogs();
      }
      set({ commandLogs: [] });
    },

    dismissError: () => set({ errorBanner: null }),
  };
});
