import { create } from "zustand";
import { extractErrorMessage, ipc, isTauriRuntime } from "@/lib/ipc";
import { useRepoStore } from "@/stores/repoStore";
import type {
  CommitDetail,
  FileDiff,
  GraphCommitRow,
  GraphQuery,
  RepoSummary,
  WorkingTreeStatus,
} from "@/types/ipc";

interface SelectedChangeFile {
  path: string;
  staged: boolean;
}

interface GitDataState {
  commits: GraphCommitRow[];
  graphQuery: GraphQuery;
  selectedCommitOid: string | null;
  commitDetail: CommitDetail | null;
  selectedCommitFile: string | null;
  commitFileDiff: FileDiff | null;
  loadingGraph: boolean;
  loadingDetail: boolean;

  workingStatus: WorkingTreeStatus;
  selectedChangeFile: SelectedChangeFile | null;
  workingFileDiff: FileDiff | null;
  ignoreWhitespace: boolean;
  diffMode: "unified" | "split";
  loadingStatus: boolean;
  loadingDiff: boolean;

  setGraphQuery: (patch: Partial<GraphQuery>) => void;
  setDiffMode: (mode: "unified" | "split") => void;
  toggleIgnoreWhitespace: () => void;

  loadGraph: (repoPath: string) => Promise<void>;
  selectCommit: (repoPath: string, oid: string | null) => Promise<void>;
  selectCommitFile: (repoPath: string, filePath: string) => Promise<void>;

  loadWorkingStatus: (repoPath: string) => Promise<void>;
  selectChangeFile: (repoPath: string, file: SelectedChangeFile | null) => Promise<void>;
  refreshAllForRepo: (repoPath: string) => Promise<void>;

  runRepoMutation: (
    repoPath: string,
    label: string,
    fn: () => Promise<RepoSummary>,
  ) => Promise<boolean>;
}

const EMPTY_STATUS: WorkingTreeStatus = {
  staged: [],
  unstaged: [],
  conflicted: [],
};

export const useGitDataStore = create<GitDataState>((set, get) => ({
  commits: [],
  graphQuery: { branch: null, search: "", pathFilter: "", sortByDate: false, limit: 500 },
  selectedCommitOid: null,
  commitDetail: null,
  selectedCommitFile: null,
  commitFileDiff: null,
  loadingGraph: false,
  loadingDetail: false,

  workingStatus: EMPTY_STATUS,
  selectedChangeFile: null,
  workingFileDiff: null,
  ignoreWhitespace: false,
  diffMode: "unified",
  loadingStatus: false,
  loadingDiff: false,

  setGraphQuery: (patch) =>
    set((state) => ({
      graphQuery: { ...state.graphQuery, ...patch },
    })),

  setDiffMode: (diffMode) => set({ diffMode }),

  toggleIgnoreWhitespace: () => {
    const next = !get().ignoreWhitespace;
    set({ ignoreWhitespace: next });
    const repoPath = useRepoStore.getState().activeRepoPath;
    if (!repoPath || !isTauriRuntime()) return;

    const selChange = get().selectedChangeFile;
    if (selChange) {
      void get().selectChangeFile(repoPath, selChange);
    }
    const selCommitFile = get().selectedCommitFile;
    if (selCommitFile) {
      void get().selectCommitFile(repoPath, selCommitFile);
    }
  },

  loadGraph: async (repoPath) => {
    if (!isTauriRuntime()) return;
    set({ loadingGraph: true });
    try {
      const rows = await ipc.getCommitGraph(repoPath, get().graphQuery);
      const currentSelected = get().selectedCommitOid;
      const stillPresent =
        currentSelected && rows.some((r) => r.oid === currentSelected)
          ? currentSelected
          : rows[0]?.oid ?? null;

      set({ commits: rows, loadingGraph: false });

      if (stillPresent) {
        await get().selectCommit(repoPath, stillPresent);
      } else {
        set({
          selectedCommitOid: null,
          commitDetail: null,
          selectedCommitFile: null,
          commitFileDiff: null,
        });
      }
    } catch (err) {
      set({ loadingGraph: false });
      useRepoStore.setState({ errorBanner: extractErrorMessage(err) });
    }
  },

  selectCommit: async (repoPath, oid) => {
    if (!oid) {
      set({
        selectedCommitOid: null,
        commitDetail: null,
        selectedCommitFile: null,
        commitFileDiff: null,
      });
      return;
    }

    set({ selectedCommitOid: oid, loadingDetail: true });
    if (!isTauriRuntime()) {
      set({ loadingDetail: false });
      return;
    }

    try {
      const detail = await ipc.getCommitDetail(repoPath, oid);
      const firstFile = detail.files[0]?.path ?? null;
      set({
        commitDetail: detail,
        selectedCommitFile: firstFile,
        commitFileDiff: null,
        loadingDetail: false,
      });

      if (firstFile) {
        await get().selectCommitFile(repoPath, firstFile);
      }
    } catch (err) {
      set({ loadingDetail: false });
      useRepoStore.setState({ errorBanner: extractErrorMessage(err) });
    }
  },

  selectCommitFile: async (repoPath, filePath) => {
    set({ selectedCommitFile: filePath });
    if (!isTauriRuntime()) return;
    const oid = get().selectedCommitOid;
    if (!oid) return;

    try {
      const diff = await ipc.getCommitFileDiff(
        repoPath,
        oid,
        filePath,
        get().ignoreWhitespace,
      );
      set({ commitFileDiff: diff });
    } catch (err) {
      useRepoStore.setState({ errorBanner: extractErrorMessage(err) });
    }
  },

  loadWorkingStatus: async (repoPath) => {
    if (!isTauriRuntime()) return;
    set({ loadingStatus: true });
    try {
      const status = await ipc.getWorkingStatus(repoPath);
      const current = get().selectedChangeFile;

      const existsInCurrent =
        current &&
        (current.staged
          ? status.staged.some((f) => f.path === current.path)
          : status.unstaged.some((f) => f.path === current.path));

      const nextSelected: SelectedChangeFile | null = existsInCurrent
        ? current
        : status.unstaged[0]
          ? { path: status.unstaged[0].path, staged: false }
          : status.staged[0]
            ? { path: status.staged[0].path, staged: true }
            : null;

      set({ workingStatus: status, loadingStatus: false });
      await get().selectChangeFile(repoPath, nextSelected);
    } catch (err) {
      set({ loadingStatus: false });
      useRepoStore.setState({ errorBanner: extractErrorMessage(err) });
    }
  },

  selectChangeFile: async (repoPath, file) => {
    set({ selectedChangeFile: file, workingFileDiff: null });
    if (!file || !isTauriRuntime()) return;

    set({ loadingDiff: true });
    try {
      const diff = await ipc.getWorkingFileDiff(
        repoPath,
        file.path,
        file.staged,
        get().ignoreWhitespace,
      );
      set({ workingFileDiff: diff, loadingDiff: false });
    } catch (err) {
      set({ loadingDiff: false });
      useRepoStore.setState({ errorBanner: extractErrorMessage(err) });
    }
  },

  refreshAllForRepo: async (repoPath) => {
    await Promise.all([get().loadGraph(repoPath), get().loadWorkingStatus(repoPath)]);
  },

  runRepoMutation: async (repoPath, label, fn) => {
    useRepoStore.setState({ busyAction: label, errorBanner: null });
    try {
      const summary = await fn();
      useRepoStore.setState((state) => ({
        summaries: { ...state.summaries, [summary.path]: summary },
        busyAction: null,
      }));
      await get().refreshAllForRepo(repoPath);

      const pending = useRepoStore.getState().pendingSyncByRepo[repoPath];
      if (pending && summary.conflictedCount === 0 && !summary.inProgressState) {
        if (
          summary.headBranch === pending.branch &&
          summary.headOid !== pending.headOidBeforePull
        ) {
          await useRepoStore.getState().resumePendingSyncPush(repoPath);
          await get().refreshAllForRepo(repoPath);
        } else {
          useRepoStore.getState().cancelPendingSync(repoPath);
        }
      }

      return true;
    } catch (err) {
      if (isTauriRuntime()) {
        void useRepoStore.getState().refreshRepo(repoPath);
      }
      useRepoStore.setState({
        busyAction: null,
        errorBanner: extractErrorMessage(err),
      });
      return false;
    }
  },
}));
