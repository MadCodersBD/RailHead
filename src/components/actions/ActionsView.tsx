import {
  CheckCircle2,
  CircleDot,
  Download,
  ExternalLink,
  FileCode2,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  XCircle,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useMemo, useState } from "react";
import { AnsiLogViewer } from "@/components/actions/AnsiLogViewer";
import { DispatchModal } from "@/components/actions/DispatchModal";
import { YamlInspectorModal } from "@/components/actions/YamlInspectorModal";
import { isTauriRuntime, pickSaveFile } from "@/lib/ipc";
import { useCiStore } from "@/stores/ciStore";
import type { LocalWorkflowFile, RepoSummary, WorkflowRun } from "@/types/ipc";

interface ActionsViewProps {
  repo: RepoSummary;
}

function formatDuration(startIso: string | null, endIso: string | null): string {
  if (!startIso) return "—";
  const start = Date.parse(startIso);
  const end = endIso ? Date.parse(endIso) : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return "—";
  const totalSec = Math.floor((end - start) / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs}s`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function StatusIcon({
  status,
  conclusion,
}: {
  status: string;
  conclusion: string | null;
}) {
  if (status !== "completed") {
    return (
      <Loader2
        className="h-3.5 w-3.5 shrink-0 animate-spin"
        style={{ color: "var(--accent-primary)" }}
      />
    );
  }
  if (conclusion === "success") {
    return (
      <CheckCircle2
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: "var(--sem-added)" }}
      />
    );
  }
  if (conclusion === "cancelled" || conclusion === "skipped") {
    return (
      <CircleDot
        className="h-3.5 w-3.5 shrink-0"
        style={{ color: "var(--ink-muted)" }}
      />
    );
  }
  return (
    <XCircle
      className="h-3.5 w-3.5 shrink-0"
      style={{ color: "var(--sem-removed)" }}
    />
  );
}

export function ActionsView({ repo }: ActionsViewProps) {
  const {
    auth,
    authByProvider,
    forgeInfoByRepo,
    workflows,
    localWorkflows,
    templates,
    selectedWorkflowId,
    runs,
    selectedRunId,
    jobs,
    selectedJobId,
    jobLogs,
    artifacts,
    loadingActions,
    loadingLogs,
    actionError,
    setAuthModalOpen,
    loadActionsData,
    selectRun,
    selectJob,
    dispatchWorkflow,
    rerunWorkflow,
    rerunFailedJobs,
    cancelRun,
    downloadArtifact,
    saveLocalWorkflow,
    clearActionError,
  } = useCiStore();

  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [yamlModalState, setYamlModalState] = useState<{
    open: boolean;
    workflow: LocalWorkflowFile | null;
  }>({ open: false, workflow: null });

  const forgeInfo = forgeInfoByRepo[repo.path];
  const isSupportedForge = Boolean(forgeInfo && forgeInfo.kind !== "unknown");
  const activeForgeAuth =
    (forgeInfo ? authByProvider[forgeInfo.kind] : undefined) ?? auth;
  const providerDisplayName =
    forgeInfo?.kind === "gitLab"
      ? "GitLab CI"
      : forgeInfo?.kind === "forgejo"
        ? "Forgejo Actions"
        : "GitHub Actions";

  useEffect(() => {
    void loadActionsData(repo.path);
  }, [loadActionsData, repo.path]);

  const hasActiveRuns = useMemo(
    () => runs.some((r) => r.status === "queued" || r.status === "in_progress"),
    [runs],
  );

  // Auto-refresh every 8 seconds while runs are queued or in_progress
  useEffect(() => {
    if (!hasActiveRuns || !isTauriRuntime()) return;
    const timer = setInterval(() => {
      void loadActionsData(repo.path, selectedWorkflowId);
    }, 8000);
    return () => clearInterval(timer);
  }, [hasActiveRuns, loadActionsData, repo.path, selectedWorkflowId]);

  const selectedRun: WorkflowRun | null =
    runs.find((r) => r.id === selectedRunId) ?? null;
  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? null;
  const selectedRemoteWorkflow = workflows.find((w) => w.id === selectedWorkflowId) ?? null;
  const matchedLocalForSelected = useMemo(() => {
    if (selectedRemoteWorkflow) {
      const base = selectedRemoteWorkflow.path.split("/").pop();
      return localWorkflows.find((l) => l.fileName === base) ?? localWorkflows[0] ?? null;
    }
    return localWorkflows[0] ?? null;
  }, [localWorkflows, selectedRemoteWorkflow]);

  const handleOpenExternal = async (url: string) => {
    try {
      if (isTauriRuntime()) await openUrl(url);
      else window.open(url, "_blank", "noopener");
    } catch {
      // ignore
    }
  };

  const handleDownloadArtifact = async (artifactId: number, name: string) => {
    const dest = await pickSaveFile(`${name}.zip`, "Save workflow artifact");
    if (!dest) return;
    await downloadArtifact(repo.path, artifactId, dest);
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left sidebar: Workflows */}
      <aside
        className="flex w-60 shrink-0 flex-col border-r select-none"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <div
          className="flex h-9 shrink-0 items-center justify-between border-b px-3 text-[11px] font-semibold uppercase tracking-wide"
          style={{
            borderColor: "var(--border-hairline)",
            color: "var(--ink-secondary)",
          }}
        >
          <span>Workflows</span>
          <button
            type="button"
            onClick={() => setYamlModalState({ open: true, workflow: null })}
            title="New workflow from template"
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium normal-case hover:bg-white/5"
            style={{ color: "var(--accent-primary)" }}
          >
            <Plus className="h-3 w-3" />
            <span>New</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5 text-xs">
          <button
            type="button"
            onClick={() => void loadActionsData(repo.path, null)}
            className="flex w-full items-center justify-between rounded-[4px] px-2.5 py-1.5 text-left"
            style={{
              backgroundColor:
                selectedWorkflowId === null ? "var(--accent-subtle)" : "transparent",
              color:
                selectedWorkflowId === null ? "var(--ink-primary)" : "var(--ink-secondary)",
            }}
          >
            <span className="truncate font-medium">All Workflows</span>
            <span className="font-mono-tabular text-[11px]" style={{ color: "var(--ink-muted)" }}>
              {runs.length}
            </span>
          </button>

          {workflows.length > 0 && (
            <div className="mt-2 space-y-0.5">
              <div
                className="px-2.5 py-1 text-[10.5px] font-medium"
                style={{ color: "var(--ink-muted)" }}
              >
                {providerDisplayName}
              </div>
              {workflows.map((wf) => {
                const isSelected = selectedWorkflowId === wf.id;
                const fileName = wf.path.split("/").pop() ?? wf.name;
                return (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => void loadActionsData(repo.path, wf.id)}
                    className="flex w-full items-center justify-between rounded-[4px] px-2.5 py-1.5 text-left hover:bg-white/[0.03]"
                    style={{
                      backgroundColor: isSelected ? "var(--accent-subtle)" : "transparent",
                      color: isSelected ? "var(--ink-primary)" : "var(--ink-secondary)",
                    }}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{wf.name}</div>
                      <div className="font-mono-tabular truncate text-[10.5px]" style={{ color: "var(--ink-muted)" }}>
                        {fileName}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {localWorkflows.length > 0 && (
            <div className="mt-3 space-y-0.5">
              <div
                className="px-2.5 py-1 text-[10.5px] font-medium"
                style={{ color: "var(--ink-muted)" }}
              >
                Local YAML (.github/workflows)
              </div>
              {localWorkflows.map((lw) => (
                <div
                  key={lw.fileName}
                  className="flex items-center justify-between rounded-[4px] px-2.5 py-1 hover:bg-white/[0.03]"
                >
                  <span className="font-mono-tabular truncate text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                    {lw.fileName}
                  </span>
                  <button
                    type="button"
                    onClick={() => setYamlModalState({ open: true, workflow: lw })}
                    title={`Inspect or edit ${lw.fileName}`}
                    className="rounded p-1 hover:bg-white/10"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    <FileCode2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Main Actions workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Header bar */}
        <div
          className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3 text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold" style={{ color: "var(--ink-primary)" }}>
              {selectedRemoteWorkflow ? selectedRemoteWorkflow.name : "Recent Workflow Runs"}
            </span>
            {forgeInfo && (
              <span
                className="font-mono-tabular rounded-[3px] border px-1.5 py-0.5 text-[10.5px]"
                style={{
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-secondary)",
                }}
              >
                {forgeInfo.owner}/{forgeInfo.repo}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDispatchOpen(true)}
              disabled={!isSupportedForge}
              className="flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-xs font-medium text-white disabled:opacity-40"
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              <Play className="h-3 w-3" />
              <span>Run workflow</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setYamlModalState({ open: true, workflow: matchedLocalForSelected })
              }
              className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs hover:bg-white/5"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              <span>Edit YAML</span>
            </button>

            <button
              type="button"
              onClick={() => void loadActionsData(repo.path, selectedWorkflowId)}
              className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs hover:bg-white/5"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--ink-secondary)",
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingActions ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs hover:bg-white/5"
              style={{
                borderColor: activeForgeAuth.connected ? "var(--sem-added)" : "var(--border-hairline)",
                color: activeForgeAuth.connected ? "var(--sem-added)" : "var(--ink-secondary)",
              }}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {activeForgeAuth.connected
                  ? `@${activeForgeAuth.username ?? "connected"}`
                  : "Sign in"}
              </span>
            </button>
          </div>
        </div>

        {actionError && (
          <div
            className="flex items-center justify-between border-b px-3 py-1.5 text-xs"
            style={{
              backgroundColor: "var(--sem-removed-subtle)",
              borderColor: "var(--sem-removed)",
              color: "var(--ink-primary)",
            }}
          >
            <span className="truncate">{actionError}</span>
            <button
              type="button"
              onClick={clearActionError}
              className="ml-2 text-[11px] underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {!isSupportedForge ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs"
            style={{ color: "var(--ink-secondary)" }}
          >
            <p className="font-medium" style={{ color: "var(--ink-primary)" }}>
              {forgeInfo
                ? `Detected unsupported remote (${forgeInfo.remoteUrl}).`
                : "No supported GitHub, GitLab, or Forgejo remote detected for this repository."}
            </p>
            <p className="max-w-md" style={{ color: "var(--ink-muted)" }}>
              GitHub Actions is supported in Phase 4. You can still inspect or create local{" "}
              <code className="font-mono-tabular">.github/workflows/*.yml</code> files using the
              New / Edit YAML tools.
            </p>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Top recent runs list */}
            <div
              className="max-h-52 min-h-[120px] shrink-0 overflow-y-auto border-b"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              {runs.length === 0 ? (
                <div className="p-4 text-xs" style={{ color: "var(--ink-muted)" }}>
                  {loadingActions ? "Loading workflow runs…" : "No workflow runs found."}
                </div>
              ) : (
                runs.map((run) => {
                  const isSelected = run.id === selectedRunId;
                  const isRunning = run.status === "queued" || run.status === "in_progress";
                  const isFailed = run.status === "completed" && run.conclusion === "failure";
                  return (
                    <div
                      key={run.id}
                      onClick={() => void selectRun(repo.path, run.id)}
                      className="flex cursor-pointer items-center justify-between gap-3 border-b px-3 py-1.5 text-xs hover:bg-white/[0.03]"
                      style={{
                        borderColor: "var(--border-hairline)",
                        backgroundColor: isSelected ? "var(--accent-subtle)" : "transparent",
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <StatusIcon status={run.status} conclusion={run.conclusion} />
                        <span
                          className="font-mono-tabular shrink-0 text-[11px]"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          #{run.runNumber}
                        </span>
                        <span
                          className="truncate font-medium"
                          style={{ color: "var(--ink-primary)" }}
                        >
                          {run.displayTitle}
                        </span>
                        {run.headBranch && (
                          <span
                            className="font-mono-tabular shrink-0 rounded-[3px] border px-1.5 py-0 text-[10.5px]"
                            style={{
                              borderColor: "var(--border-hairline)",
                              color: "var(--ink-secondary)",
                            }}
                          >
                            {run.headBranch}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className="font-mono-tabular text-[11px]"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          {formatDuration(run.createdAt, run.status === "completed" ? run.updatedAt : null)}
                        </span>

                        {isRunning ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void cancelRun(repo.path, run.id);
                            }}
                            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
                            style={{
                              borderColor: "var(--border-hairline)",
                              color: "var(--sem-removed)",
                            }}
                          >
                            <Square className="h-2.5 w-2.5" />
                            <span>Cancel</span>
                          </button>
                        ) : (
                          <>
                            {isFailed && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void rerunFailedJobs(repo.path, run.id);
                                }}
                                className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
                                style={{
                                  borderColor: "var(--border-hairline)",
                                  color: "var(--sem-warn)",
                                }}
                              >
                                <RotateCcw className="h-2.5 w-2.5" />
                                <span>Re-run failed</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void rerunWorkflow(repo.path, run.id);
                              }}
                              className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
                              style={{
                                borderColor: "var(--border-hairline)",
                                color: "var(--ink-secondary)",
                              }}
                            >
                              <RotateCcw className="h-2.5 w-2.5" />
                              <span>Re-run</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleOpenExternal(run.htmlUrl);
                          }}
                          title="Open run on GitHub"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom split: Jobs & Artifacts | ANSI Log Viewer */}
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <div
                className="flex w-72 shrink-0 flex-col border-r"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                }}
              >
                <div
                  className="flex h-8 shrink-0 items-center justify-between border-b px-3 text-[11px] font-semibold uppercase tracking-wide"
                  style={{
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-secondary)",
                  }}
                >
                  <span>Jobs {selectedRun ? `(#${selectedRun.runNumber})` : ""}</span>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto p-1.5 text-xs">
                  {jobs.length === 0 ? (
                    <div className="p-2 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      {selectedRun ? "No jobs loaded for this run." : "Select a run above."}
                    </div>
                  ) : (
                    jobs.map((job) => {
                      const isJobSelected = job.id === selectedJobId;
                      return (
                        <div key={job.id} className="mb-1">
                          <button
                            type="button"
                            onClick={() => void selectJob(repo.path, job.id)}
                            className="flex w-full items-center justify-between gap-2 rounded-[4px] px-2 py-1.5 text-left"
                            style={{
                              backgroundColor: isJobSelected ? "var(--accent-subtle)" : "transparent",
                              color: "var(--ink-primary)",
                            }}
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <StatusIcon status={job.status} conclusion={job.conclusion} />
                              <span className="truncate font-medium">{job.name}</span>
                            </div>
                            <span
                              className="font-mono-tabular shrink-0 text-[10.5px]"
                              style={{ color: "var(--ink-muted)" }}
                            >
                              {formatDuration(job.startedAt, job.completedAt)}
                            </span>
                          </button>

                          {isJobSelected && job.steps.length > 0 && (
                            <div className="mt-0.5 space-y-0.5 pl-5 pr-1">
                              {job.steps.map((step) => (
                                <div
                                  key={step.number}
                                  className="flex items-center justify-between gap-1 py-0.5 text-[11px]"
                                  style={{ color: "var(--ink-secondary)" }}
                                >
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <StatusIcon
                                      status={step.status}
                                      conclusion={step.conclusion}
                                    />
                                    <span className="truncate">{step.name}</span>
                                  </div>
                                  <span
                                    className="font-mono-tabular shrink-0 text-[10px]"
                                    style={{ color: "var(--ink-muted)" }}
                                  >
                                    {formatDuration(step.startedAt, step.completedAt)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Artifacts section */}
                <div
                  className="shrink-0 border-t p-2 text-xs"
                  style={{ borderColor: "var(--border-hairline)" }}
                >
                  <div
                    className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    Artifacts ({artifacts.length})
                  </div>
                  {artifacts.length === 0 ? (
                    <div className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      None for this run
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {artifacts.map((art) => (
                        <div
                          key={art.id}
                          className="flex items-center justify-between gap-1.5 rounded-[4px] border px-2 py-1"
                          style={{
                            backgroundColor: "var(--bg-canvas)",
                            borderColor: "var(--border-hairline)",
                          }}
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[11px] font-medium" style={{ color: "var(--ink-primary)" }}>
                              {art.name}
                            </div>
                            <div className="font-mono-tabular text-[10px]" style={{ color: "var(--ink-muted)" }}>
                              {formatBytes(art.sizeInBytes)}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={art.expired}
                            onClick={() => void handleDownloadArtifact(art.id, art.name)}
                            title={art.expired ? "Artifact expired" : "Download artifact zip"}
                            className="rounded p-1 hover:bg-white/10 disabled:opacity-40"
                            style={{ color: "var(--accent-primary)" }}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <AnsiLogViewer
                title={
                  selectedJob
                    ? `Logs: ${selectedJob.name}`
                    : "Logs: Select a job"
                }
                logs={jobLogs}
                loading={loadingLogs}
              />
            </div>
          </div>
        )}
      </div>

      <DispatchModal
        open={dispatchOpen}
        repo={repo}
        remoteWorkflows={workflows}
        localWorkflows={localWorkflows}
        initialWorkflowPath={matchedLocalForSelected?.fileName ?? null}
        onClose={() => setDispatchOpen(false)}
        onSubmit={(workflowId, gitRef, inputs) =>
          dispatchWorkflow(repo.path, workflowId, gitRef, inputs)
        }
      />

      <YamlInspectorModal
        open={yamlModalState.open}
        localWorkflow={yamlModalState.workflow}
        templates={templates}
        onClose={() => setYamlModalState({ open: false, workflow: null })}
        onSave={(fileName, content) => saveLocalWorkflow(repo.path, fileName, content)}
      />
    </div>
  );
}
