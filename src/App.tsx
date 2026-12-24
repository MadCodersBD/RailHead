import { X } from "lucide-react";
import { useEffect } from "react";
import { ActionsView } from "@/components/actions/ActionsView";
import { ChangesView } from "@/components/changes/ChangesView";
import { ForgeAuthModal } from "@/components/forge/ForgeAuthModal";
import { HistoryView } from "@/components/history/HistoryView";
import { ConflictBanner } from "@/components/merge/ConflictBanner";
import { MergeView } from "@/components/merge/MergeView";
import { ModalHost } from "@/components/modals/ModalHost";
import { ReleasesView } from "@/components/releases/ReleasesView";
import { ActivityRail } from "@/components/shell/ActivityRail";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { GitLogDrawer } from "@/components/shell/GitLogDrawer";
import { KeyboardShortcutsModal } from "@/components/shell/KeyboardShortcutsModal";
import { RepoActionModal } from "@/components/shell/RepoActionModal";
import { RepoSidebar } from "@/components/shell/RepoSidebar";
import { TopCommandBar } from "@/components/shell/TopCommandBar";
import { UpdateNotice } from "@/components/shell/UpdateNotice";
import { WelcomeView } from "@/components/shell/WelcomeView";
import { VIEW_SHORTCUTS } from "@/lib/keybindings";
import { useCiStore } from "@/stores/ciStore";
import { useRepoStore } from "@/stores/repoStore";
import { applyThemeToDocument, useUiStore } from "@/stores/uiStore";

export function App() {
  const {
    themeMode,
    activeView,
    sidebarOpen,
    shortcutsModalOpen,
    setActiveView,
    toggleCommandPalette,
    toggleLogDrawer,
    setShortcutsModalOpen,
    toggleShortcutsModal,
  } = useUiStore();

  const {
    activeRepoPath,
    summaries,
    errorBanner,
    pendingSyncByRepo,
    bootstrap,
    fetchRepo,
    pushRepo,
    cancelPendingSync,
    dismissError,
  } = useRepoStore();

  const activeRepo = activeRepoPath ? summaries[activeRepoPath] : undefined;
  const { loadAuthStatus, detectForge, loadCommitCiStatuses } = useCiStore();

  // Load Forge auth status on startup
  useEffect(() => {
    void loadAuthStatus();
  }, [loadAuthStatus]);

  // Detect forge remote and fetch inline commit CI pips when active repo changes
  useEffect(() => {
    if (!activeRepoPath) return;
    void detectForge(activeRepoPath).then((info) => {
      if (info && info.kind !== "unknown") {
        void loadCommitCiStatuses(activeRepoPath);
      }
    });
  }, [activeRepoPath, detectForge, loadCommitCiStatuses]);

  // Apply theme & subscribe to OS theme changes when in 'system' mode
  useEffect(() => {
    applyThemeToDocument(themeMode);
    if (themeMode !== "system" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyThemeToDocument("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [themeMode]);

  // Bootstrap Tauri event streams & restore open repository tabs
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void bootstrap().then((fn) => {
      cleanup = fn;
    });
    return () => {
      cleanup?.();
    };
  }, [bootstrap]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (
          !target ||
          (target.tagName !== "INPUT" &&
            target.tagName !== "TEXTAREA" &&
            target.tagName !== "SELECT" &&
            !target.isContentEditable)
        ) {
          e.preventDefault();
          toggleShortcutsModal();
          return;
        }
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        toggleCommandPalette();
        return;
      }

      if (e.key === "`") {
        e.preventDefault();
        toggleLogDrawer();
        return;
      }

      if (e.shiftKey && key === "f") {
        e.preventDefault();
        void fetchRepo();
        return;
      }

      if (e.shiftKey && key === "p") {
        e.preventDefault();
        void pushRepo();
        return;
      }

      if (!e.shiftKey && e.key in VIEW_SHORTCUTS) {
        e.preventDefault();
        setActiveView(VIEW_SHORTCUTS[e.key]);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    fetchRepo,
    pushRepo,
    setActiveView,
    toggleCommandPalette,
    toggleLogDrawer,
    toggleShortcutsModal,
  ]);

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--ink-primary)" }}
    >
      <TopCommandBar />

      {activeRepo &&
        (activeRepo.conflictedCount > 0 || activeRepo.inProgressState) &&
        activeView !== "merge" && (
          <ConflictBanner
            compact
            inProgress={activeRepo.inProgressState}
            oursLabel={activeRepo.headBranch ?? "HEAD"}
            theirsLabel="incoming"
            conflictedCount={activeRepo.conflictedCount}
            resolvedCount={activeRepo.stagedCount}
            syncPushHeld={Boolean(pendingSyncByRepo[activeRepo.path])}
            onCancelHeldPush={() => cancelPendingSync(activeRepo.path)}
            onOpenMergeView={() => setActiveView("merge")}
          />
        )}

      {errorBanner && (
        <div
          role="alert"
          className="flex items-center justify-between border-b px-3 py-1.5 text-xs"
          style={{
            backgroundColor: "var(--sem-removed-subtle)",
            borderColor: "var(--sem-removed)",
            color: "var(--ink-primary)",
          }}
        >
          <span className="truncate">{errorBanner}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={dismissError}
            className="ml-3 rounded p-0.5 hover:bg-black/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ActivityRail />
        {sidebarOpen && <RepoSidebar />}

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {!activeRepo ? (
            <WelcomeView />
          ) : activeView === "history" ? (
            <HistoryView repo={activeRepo} />
          ) : activeView === "changes" ? (
            <ChangesView repo={activeRepo} />
          ) : activeView === "actions" ? (
            <ActionsView repo={activeRepo} />
          ) : activeView === "releases" ? (
            <ReleasesView repo={activeRepo} />
          ) : (
            <MergeView repo={activeRepo} />
          )}
        </main>
      </div>

      <GitLogDrawer />
      <CommandPalette />
      <RepoActionModal />
      <ModalHost />
      <ForgeAuthModal />
      <UpdateNotice />
      <KeyboardShortcutsModal
        open={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />
    </div>
  );
}

export default App;
