import { create } from "zustand";
import { extractErrorMessage, ipc, isTauriRuntime } from "@/lib/ipc";
import type {
  CommitCiStatus,
  CreateReleaseInput,
  ForgeAuthStatus,
  ForgeKind,
  LocalWorkflowFile,
  PackageInfo,
  ReleaseInfo,
  RepoForgeInfo,
  WorkflowArtifact,
  WorkflowJob,
  WorkflowRun,
  WorkflowSummary,
  WorkflowTemplate,
} from "@/types/ipc";

interface CiState {
  auth: ForgeAuthStatus;
  authByProvider: Partial<Record<ForgeKind, ForgeAuthStatus>>;
  authModalOpen: boolean;
  forgeInfoByRepo: Record<string, RepoForgeInfo | null>;
  workflows: WorkflowSummary[];
  localWorkflows: LocalWorkflowFile[];
  templates: WorkflowTemplate[];
  selectedWorkflowId: number | null;
  runs: WorkflowRun[];
  selectedRunId: number | null;
  jobs: WorkflowJob[];
  selectedJobId: number | null;
  jobLogs: string;
  artifacts: WorkflowArtifact[];
  commitCiByRepo: Record<string, Record<string, CommitCiStatus>>;
  releases: ReleaseInfo[];
  selectedReleaseId: number | null;
  packages: PackageInfo[];

  loadingAuth: boolean;
  loadingActions: boolean;
  loadingRunDetail: boolean;
  loadingLogs: boolean;
  loadingReleases: boolean;
  actionError: string | null;

  setAuthModalOpen: (open: boolean) => void;
  setSelectedWorkflowId: (id: number | null) => void;
  setSelectedReleaseId: (id: number | null) => void;
  clearActionError: () => void;

  loadAuthStatus: () => Promise<void>;
  loadAllAuthStatuses: () => Promise<void>;
  savePat: (token: string) => Promise<boolean>;
  saveProviderPat: (
    provider: ForgeKind,
    host: string | null,
    token: string,
  ) => Promise<boolean>;
  logout: () => Promise<void>;
  logoutProvider: (provider: ForgeKind) => Promise<void>;
  detectForge: (repoPath: string) => Promise<RepoForgeInfo | null>;
  loadActionsData: (repoPath: string, workflowId?: number | null) => Promise<void>;
  selectRun: (repoPath: string, runId: number | null) => Promise<void>;
  selectJob: (repoPath: string, jobId: number | null) => Promise<void>;
  dispatchWorkflow: (
    repoPath: string,
    workflowId: string,
    gitRef: string,
    inputs: Record<string, string>,
  ) => Promise<boolean>;
  rerunWorkflow: (repoPath: string, runId: number) => Promise<boolean>;
  rerunFailedJobs: (repoPath: string, runId: number) => Promise<boolean>;
  cancelRun: (repoPath: string, runId: number) => Promise<boolean>;
  downloadArtifact: (
    repoPath: string,
    artifactId: number,
    destinationPath: string,
  ) => Promise<string | null>;
  saveLocalWorkflow: (
    repoPath: string,
    fileName: string,
    content: string,
  ) => Promise<LocalWorkflowFile | null>;
  loadCommitCiStatuses: (repoPath: string) => Promise<void>;

  loadReleasesData: (repoPath: string) => Promise<void>;
  createRelease: (repoPath: string, input: CreateReleaseInput) => Promise<ReleaseInfo | null>;
  updateRelease: (
    repoPath: string,
    releaseId: number,
    input: CreateReleaseInput,
  ) => Promise<ReleaseInfo | null>;
  deleteRelease: (repoPath: string, releaseId: number) => Promise<boolean>;
  uploadReleaseAsset: (
    repoPath: string,
    uploadUrl: string,
    filePath: string,
  ) => Promise<boolean>;
  generateReleaseNotes: (
    repoPath: string,
    tagName: string,
    targetCommitish?: string | null,
    previousTagName?: string | null,
  ) => Promise<string | null>;
}

const DEFAULT_AUTH: ForgeAuthStatus = {
  connected: false,
  provider: "gitHub",
  username: null,
  avatarUrl: null,
  scopes: [],
};

export const useCiStore = create<CiState>((set, get) => ({
  auth: DEFAULT_AUTH,
  authByProvider: { gitHub: DEFAULT_AUTH },
  authModalOpen: false,
  forgeInfoByRepo: {},
  workflows: [],
  localWorkflows: [],
  templates: [],
  selectedWorkflowId: null,
  runs: [],
  selectedRunId: null,
  jobs: [],
  selectedJobId: null,
  jobLogs: "",
  artifacts: [],
  commitCiByRepo: {},
  releases: [],
  selectedReleaseId: null,
  packages: [],

  loadingAuth: false,
  loadingActions: false,
  loadingRunDetail: false,
  loadingLogs: false,
  loadingReleases: false,
  actionError: null,

  setAuthModalOpen: (authModalOpen) => set({ authModalOpen }),
  setSelectedWorkflowId: (selectedWorkflowId) => set({ selectedWorkflowId }),
  setSelectedReleaseId: (selectedReleaseId) => set({ selectedReleaseId }),
  clearActionError: () => set({ actionError: null }),

  loadAuthStatus: async () => {
    if (!isTauriRuntime()) return;
    set({ loadingAuth: true });
    try {
      const list = await ipc.forgeGetAllAuthStatuses();
      const map: Partial<Record<ForgeKind, ForgeAuthStatus>> = {};
      for (const item of list) {
        map[item.provider] = item;
      }
      const gh = map.gitHub ?? DEFAULT_AUTH;
      set({ auth: gh, authByProvider: map, loadingAuth: false });
    } catch {
      try {
        const auth = await ipc.forgeGetAuthStatus();
        set((s) => ({
          auth,
          authByProvider: { ...s.authByProvider, gitHub: auth },
          loadingAuth: false,
        }));
      } catch {
        set({ loadingAuth: false });
      }
    }
  },

  loadAllAuthStatuses: async () => {
    await get().loadAuthStatus();
  },

  savePat: async (token) => {
    return get().saveProviderPat("gitHub", null, token);
  },

  saveProviderPat: async (provider, host, token) => {
    if (!isTauriRuntime()) return false;
    set({ loadingAuth: true, actionError: null });
    try {
      const status = await ipc.forgeSaveProviderPat(provider, host, token);
      set((s) => ({
        auth: provider === "gitHub" ? status : s.auth,
        authByProvider: { ...s.authByProvider, [provider]: status },
        loadingAuth: false,
        authModalOpen: false,
      }));
      return true;
    } catch (err) {
      set({ loadingAuth: false, actionError: extractErrorMessage(err) });
      return false;
    }
  },

  logout: async () => {
    await get().logoutProvider("gitHub");
  },

  logoutProvider: async (provider) => {
    if (!isTauriRuntime()) return;
    try {
      await ipc.forgeLogoutProvider(provider);
      const disconnected: ForgeAuthStatus = {
        connected: false,
        provider,
        username: null,
        avatarUrl: null,
        scopes: [],
        host: null,
      };
      set((s) => ({
        auth: provider === "gitHub" ? DEFAULT_AUTH : s.auth,
        authByProvider: { ...s.authByProvider, [provider]: disconnected },
      }));
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
    }
  },

  detectForge: async (repoPath) => {
    if (!isTauriRuntime()) return null;
    try {
      const info = await ipc.detectForgeRepo(repoPath);
      set((s) => ({
        forgeInfoByRepo: { ...s.forgeInfoByRepo, [repoPath]: info },
      }));
      return info;
    } catch {
      set((s) => ({
        forgeInfoByRepo: { ...s.forgeInfoByRepo, [repoPath]: null },
      }));
      return null;
    }
  },

  loadActionsData: async (repoPath, workflowId) => {
    if (!isTauriRuntime()) return;
    const wfFilter = workflowId !== undefined ? workflowId : get().selectedWorkflowId;
    set({ loadingActions: true, actionError: null, selectedWorkflowId: wfFilter ?? null });

    try {
      const [localResult, templatesResult] = await Promise.all([
        ipc.forgeListLocalWorkflows(repoPath).catch(() => [] as LocalWorkflowFile[]),
        get().templates.length > 0
          ? Promise.resolve(get().templates)
          : ipc.forgeGetWorkflowTemplates().catch(() => [] as WorkflowTemplate[]),
      ]);

      set({ localWorkflows: localResult, templates: templatesResult });

      const forgeInfo =
        get().forgeInfoByRepo[repoPath] ?? (await get().detectForge(repoPath));
      if (!forgeInfo || forgeInfo.kind === "unknown") {
        set({
          workflows: [],
          runs: [],
          selectedRunId: null,
          jobs: [],
          selectedJobId: null,
          jobLogs: "",
          artifacts: [],
          loadingActions: false,
        });
        return;
      }

      const [workflows, runs] = await Promise.all([
        ipc.forgeListWorkflows(repoPath),
        ipc.forgeListRuns(repoPath, wfFilter ?? null, null),
      ]);

      const curRunId = get().selectedRunId;
      const nextRunId =
        curRunId && runs.some((r) => r.id === curRunId) ? curRunId : runs[0]?.id ?? null;

      set({
        workflows,
        runs,
        selectedRunId: nextRunId,
        loadingActions: false,
      });

      if (nextRunId) {
        await get().selectRun(repoPath, nextRunId);
      } else {
        set({ jobs: [], selectedJobId: null, jobLogs: "", artifacts: [] });
      }
    } catch (err) {
      set({
        loadingActions: false,
        actionError: extractErrorMessage(err),
      });
    }
  },

  selectRun: async (repoPath, runId) => {
    if (!runId) {
      set({ selectedRunId: null, jobs: [], selectedJobId: null, jobLogs: "", artifacts: [] });
      return;
    }
    set({ selectedRunId: runId, loadingRunDetail: true });
    if (!isTauriRuntime()) {
      set({ loadingRunDetail: false });
      return;
    }

    try {
      const [jobs, artifacts] = await Promise.all([
        ipc.forgeListRunJobs(repoPath, runId),
        ipc.forgeListArtifacts(repoPath, runId).catch(() => [] as WorkflowArtifact[]),
      ]);
      const curJobId = get().selectedJobId;
      const nextJobId =
        curJobId && jobs.some((j) => j.id === curJobId)
          ? curJobId
          : jobs.find((j) => j.conclusion === "failure")?.id ?? jobs[0]?.id ?? null;

      set({ jobs, artifacts, selectedJobId: nextJobId, loadingRunDetail: false });
      if (nextJobId) {
        await get().selectJob(repoPath, nextJobId);
      } else {
        set({ jobLogs: "" });
      }
    } catch (err) {
      set({ loadingRunDetail: false, actionError: extractErrorMessage(err) });
    }
  },

  selectJob: async (repoPath, jobId) => {
    if (!jobId) {
      set({ selectedJobId: null, jobLogs: "" });
      return;
    }
    set({ selectedJobId: jobId, loadingLogs: true });
    if (!isTauriRuntime()) {
      set({ loadingLogs: false });
      return;
    }

    try {
      const jobLogs = await ipc.forgeGetJobLogs(repoPath, jobId);
      set({ jobLogs, loadingLogs: false });
    } catch (err) {
      set({
        jobLogs: "",
        loadingLogs: false,
        actionError: extractErrorMessage(err),
      });
    }
  },

  dispatchWorkflow: async (repoPath, workflowId, gitRef, inputs) => {
    if (!isTauriRuntime()) return false;
    set({ actionError: null });
    try {
      await ipc.forgeDispatchWorkflow(repoPath, workflowId, gitRef, inputs);
      await get().loadActionsData(repoPath);
      return true;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return false;
    }
  },

  rerunWorkflow: async (repoPath, runId) => {
    if (!isTauriRuntime()) return false;
    set({ actionError: null });
    try {
      await ipc.forgeRerunWorkflow(repoPath, runId);
      await get().loadActionsData(repoPath);
      return true;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return false;
    }
  },

  rerunFailedJobs: async (repoPath, runId) => {
    if (!isTauriRuntime()) return false;
    set({ actionError: null });
    try {
      await ipc.forgeRerunFailedJobs(repoPath, runId);
      await get().loadActionsData(repoPath);
      return true;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return false;
    }
  },

  cancelRun: async (repoPath, runId) => {
    if (!isTauriRuntime()) return false;
    set({ actionError: null });
    try {
      await ipc.forgeCancelRun(repoPath, runId);
      await get().loadActionsData(repoPath);
      return true;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return false;
    }
  },

  downloadArtifact: async (repoPath, artifactId, destinationPath) => {
    if (!isTauriRuntime()) return null;
    set({ actionError: null });
    try {
      return await ipc.forgeDownloadArtifact(repoPath, artifactId, destinationPath);
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return null;
    }
  },

  saveLocalWorkflow: async (repoPath, fileName, content) => {
    if (!isTauriRuntime()) return null;
    set({ actionError: null });
    try {
      const saved = await ipc.forgeSaveLocalWorkflow(repoPath, fileName, content);
      const localWorkflows = await ipc.forgeListLocalWorkflows(repoPath);
      set({ localWorkflows });
      return saved;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return null;
    }
  },

  loadCommitCiStatuses: async (repoPath) => {
    if (!isTauriRuntime()) return;
    try {
      const info =
        get().forgeInfoByRepo[repoPath] ?? (await get().detectForge(repoPath));
      if (!info || info.kind === "unknown") return;
      const map = await ipc.forgeGetCommitCiStatuses(repoPath);
      set((s) => ({
        commitCiByRepo: { ...s.commitCiByRepo, [repoPath]: map },
      }));
    } catch {
      // Non-fatal: history graph remains functional even offline or unauthenticated.
    }
  },

  loadReleasesData: async (repoPath) => {
    if (!isTauriRuntime()) return;
    set({ loadingReleases: true, actionError: null });
    try {
      const info =
        get().forgeInfoByRepo[repoPath] ?? (await get().detectForge(repoPath));
      if (!info || info.kind === "unknown") {
        set({ releases: [], packages: [], loadingReleases: false });
        return;
      }

      const [releases, packages] = await Promise.all([
        ipc.forgeListReleases(repoPath),
        ipc.forgeListPackages(repoPath).catch(() => [] as PackageInfo[]),
      ]);

      set({
        releases,
        packages,
        loadingReleases: false,
      });
    } catch (err) {
      set({
        loadingReleases: false,
        actionError: extractErrorMessage(err),
      });
    }
  },

  createRelease: async (repoPath, input) => {
    if (!isTauriRuntime()) return null;
    set({ actionError: null });
    try {
      const created = await ipc.forgeCreateRelease(repoPath, input);
      await get().loadReleasesData(repoPath);
      set({ selectedReleaseId: created.id });
      return created;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return null;
    }
  },

  updateRelease: async (repoPath, releaseId, input) => {
    if (!isTauriRuntime()) return null;
    set({ actionError: null });
    try {
      const updated = await ipc.forgeUpdateRelease(repoPath, releaseId, input);
      await get().loadReleasesData(repoPath);
      set({ selectedReleaseId: updated.id });
      return updated;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return null;
    }
  },

  deleteRelease: async (repoPath, releaseId) => {
    if (!isTauriRuntime()) return false;
    set({ actionError: null });
    try {
      await ipc.forgeDeleteRelease(repoPath, releaseId);
      set((s) => ({
        selectedReleaseId: s.selectedReleaseId === releaseId ? null : s.selectedReleaseId,
      }));
      await get().loadReleasesData(repoPath);
      return true;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return false;
    }
  },

  uploadReleaseAsset: async (repoPath, uploadUrl, filePath) => {
    if (!isTauriRuntime()) return false;
    set({ actionError: null });
    try {
      await ipc.forgeUploadReleaseAsset(repoPath, uploadUrl, filePath);
      await get().loadReleasesData(repoPath);
      return true;
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return false;
    }
  },

  generateReleaseNotes: async (repoPath, tagName, targetCommitish, previousTagName) => {
    if (!isTauriRuntime()) return null;
    set({ actionError: null });
    try {
      return await ipc.forgeGenerateReleaseNotes(
        repoPath,
        tagName,
        targetCommitish,
        previousTagName,
      );
    } catch (err) {
      set({ actionError: extractErrorMessage(err) });
      return null;
    }
  },
}));
