import { create } from "zustand";
import { extractErrorMessage, ipc, isTauriRuntime } from "@/lib/ipc";
import { countConflictMarkers, resolveBlockInText, type ResolutionChoice } from "@/lib/merge";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useRepoStore } from "@/stores/repoStore";
import type { ConflictFileContent, ConflictState, RepoSummary } from "@/types/ipc";

interface MergeState {
  conflictState: ConflictState | null;
  selectedFilePath: string | null;
  fileContent: ConflictFileContent | null;
  resultText: string;
  activeBlockIndex: number;
  showBase: boolean;
  editorMode: "guided" | "raw";
  loadingState: boolean;
  loadingFile: boolean;

  loadConflictState: (repoPath: string) => Promise<void>;
  selectConflictFile: (repoPath: string, filePath: string | null) => Promise<void>;
  setResultText: (text: string) => void;
  applyResolutionChoice: (blockIndex: number, choice: ResolutionChoice) => void;
  setActiveBlockIndex: (idx: number) => void;
  toggleShowBase: () => void;
  setEditorMode: (mode: "guided" | "raw") => void;
  markCurrentResolved: (repoPath: string, deleteFile?: boolean) => Promise<boolean>;
  resolveWithSide: (
    repoPath: string,
    filePath: string,
    side: "ours" | "theirs",
  ) => Promise<boolean>;
  continueOp: (repoPath: string) => Promise<boolean>;
  abortOp: (repoPath: string) => Promise<boolean>;
  resetMergeView: () => void;
}

export const useMergeStore = create<MergeState>((set, get) => {
  const applySummaryUpdate = async (repoPath: string, summary: RepoSummary) => {
    useRepoStore.setState((state) => ({
      summaries: { ...state.summaries, [summary.path]: summary },
      busyAction: null,
    }));
    await Promise.all([
      get().loadConflictState(repoPath),
      useGitDataStore.getState().refreshAllForRepo(repoPath),
    ]);
  };

  return {
    conflictState: null,
    selectedFilePath: null,
    fileContent: null,
    resultText: "",
    activeBlockIndex: 0,
    showBase: false,
    editorMode: "guided",
    loadingState: false,
    loadingFile: false,

    loadConflictState: async (repoPath) => {
      if (!isTauriRuntime()) return;
      set({ loadingState: true });
      try {
        const state = await ipc.getConflictState(repoPath);
        const cur = get().selectedFilePath;
        const stillConflicted =
          cur && state.conflictedFiles.some((f) => f.path === cur)
            ? cur
            : state.conflictedFiles[0]?.path ?? null;

        set({ conflictState: state, loadingState: false });
        await get().selectConflictFile(repoPath, stillConflicted);
      } catch (err) {
        set({ loadingState: false });
        useRepoStore.setState({ errorBanner: extractErrorMessage(err) });
      }
    },

    selectConflictFile: async (repoPath, filePath) => {
      if (!filePath) {
        set({
          selectedFilePath: null,
          fileContent: null,
          resultText: "",
          activeBlockIndex: 0,
        });
        return;
      }

      set({ selectedFilePath: filePath, loadingFile: true });
      if (!isTauriRuntime()) {
        set({ loadingFile: false });
        return;
      }

      try {
        const content = await ipc.getConflictFile(repoPath, filePath);
        set({
          fileContent: content,
          resultText: content.workingContent,
          activeBlockIndex: 0,
          loadingFile: false,
        });
      } catch (err) {
        set({ loadingFile: false });
        useRepoStore.setState({ errorBanner: extractErrorMessage(err) });
      }
    },

    setResultText: (resultText) => {
      const remaining = countConflictMarkers(resultText);
      set((state) => ({
        resultText,
        activeBlockIndex: Math.min(state.activeBlockIndex, Math.max(remaining - 1, 0)),
      }));
    },

    applyResolutionChoice: (blockIndex, choice) => {
      const next = resolveBlockInText(get().resultText, blockIndex, choice);
      const remaining = countConflictMarkers(next);
      set({
        resultText: next,
        activeBlockIndex: Math.min(blockIndex, Math.max(remaining - 1, 0)),
      });
    },

    setActiveBlockIndex: (activeBlockIndex) => set({ activeBlockIndex }),
    toggleShowBase: () => set((s) => ({ showBase: !s.showBase })),
    setEditorMode: (editorMode) => set({ editorMode }),

    markCurrentResolved: async (repoPath, deleteFile = false) => {
      const file = get().selectedFilePath;
      if (!file) return false;
      useRepoStore.setState({ busyAction: `Marking ${file} resolved…`, errorBanner: null });
      try {
        const summary = await ipc.resolveConflictFile(
          repoPath,
          file,
          deleteFile ? null : get().resultText,
          deleteFile,
        );
        await applySummaryUpdate(repoPath, summary);
        return true;
      } catch (err) {
        useRepoStore.setState({
          busyAction: null,
          errorBanner: extractErrorMessage(err),
        });
        return false;
      }
    },

    resolveWithSide: async (repoPath, filePath, side) => {
      useRepoStore.setState({
        busyAction: `Applying ${side} for ${filePath}…`,
        errorBanner: null,
      });
      try {
        const summary = await ipc.useConflictSide(repoPath, filePath, side);
        await applySummaryUpdate(repoPath, summary);
        return true;
      } catch (err) {
        useRepoStore.setState({
          busyAction: null,
          errorBanner: extractErrorMessage(err),
        });
        return false;
      }
    },

    continueOp: async (repoPath) => {
      useRepoStore.setState({ busyAction: "Completing operation…", errorBanner: null });
      try {
        const summary = await ipc.continueOperation(repoPath);
        await applySummaryUpdate(repoPath, summary);
        if (
          summary.conflictedCount === 0 &&
          !summary.inProgressState &&
          useRepoStore.getState().pendingSyncByRepo[repoPath]
        ) {
          await useRepoStore.getState().resumePendingSyncPush(repoPath);
          await useGitDataStore.getState().refreshAllForRepo(repoPath);
        }
        return true;
      } catch (err) {
        useRepoStore.setState({
          busyAction: null,
          errorBanner: extractErrorMessage(err),
        });
        return false;
      }
    },

    abortOp: async (repoPath) => {
      useRepoStore.setState({ busyAction: "Aborting operation…", errorBanner: null });
      try {
        const summary = await ipc.abortOperation(repoPath);
        useRepoStore.getState().cancelPendingSync(repoPath);
        await applySummaryUpdate(repoPath, summary);
        return true;
      } catch (err) {
        useRepoStore.setState({
          busyAction: null,
          errorBanner: extractErrorMessage(err),
        });
        return false;
      }
    },

    resetMergeView: () =>
      set({
        conflictState: null,
        selectedFilePath: null,
        fileContent: null,
        resultText: "",
        activeBlockIndex: 0,
      }),
  };
});
