import { X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ipc } from "@/lib/ipc";
import { splitUpstream } from "@/lib/upstream";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useRepoStore } from "@/stores/repoStore";
import type { RepoSummary } from "@/types/ipc";

interface UpstreamModalProps {
  repoPath: string;
  branchName: string;
  onClose: () => void;
}

const fieldStyle = {
  backgroundColor: "var(--bg-input)",
  borderColor: "var(--border-hairline)",
  color: "var(--ink-primary)",
};
const secondaryStyle = {
  borderColor: "var(--border-hairline)",
  color: "var(--ink-secondary)",
};

export function UpstreamModal(props: UpstreamModalProps) {
  const summary = useRepoStore((s) => s.summaries[props.repoPath]);
  return summary ? <UpstreamForm {...props} summary={summary} /> : null;
}

function UpstreamForm({
  repoPath,
  branchName,
  summary,
  onClose,
}: UpstreamModalProps & { summary: RepoSummary }) {
  const { runRepoMutation } = useGitDataStore();
  const upstream =
    summary.localBranches.find((b) => b.name === branchName)?.upstream ?? null;
  const current = splitUpstream(upstream, summary.remotes);
  const remoteNames = summary.remotes.map((r) => r.name);

  const [remote, setRemote] = useState(
    current?.remote ??
      (remoteNames.includes("origin") ? "origin" : remoteNames[0] ?? ""),
  );
  const [remoteBranch, setRemoteBranch] = useState(current?.branch ?? branchName);

  const target = remoteBranch.trim();
  // Re-pointing at a branch that already exists moves no commits.
  const trackOnly =
    Boolean(upstream) &&
    summary.remoteBranches.some((b) => b.name === `${remote}/${target}`);
  const unchanged = current?.remote === remote && current.branch === target;
  const action = !upstream ? "Publish" : trackOnly ? "Set upstream" : "Push and track";
  const command = trackOnly
    ? `git branch --set-upstream-to=${remote}/${target} ${branchName}`
    : `git push -u ${remote} ${branchName}:${target}`;

  const run = async (label: string, fn: () => Promise<RepoSummary>) => {
    if (await runRepoMutation(repoPath, label, fn)) onClose();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!remote || !target || unchanged) return;
    void run(`${action}: ${branchName} → ${remote}/${target}…`, () =>
      trackOnly
        ? ipc.setUpstream(repoPath, branchName, remote, target)
        : ipc.pushBranch(repoPath, branchName, remote, target),
    );
  };

  const title = upstream ? `Change upstream of ${branchName}` : `Publish ${branchName}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <h2 className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{ color: "var(--ink-secondary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 p-4">
          {remoteNames.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--ink-secondary)" }}>
              This repository has no remote. Add one with `git remote add`, then
              publish the branch.
            </p>
          ) : (
            <>
              <label className="block space-y-1 text-xs" style={{ color: "var(--ink-secondary)" }}>
                <span>Remote</span>
                <select
                  autoFocus
                  value={remote}
                  onChange={(e) => setRemote(e.target.value)}
                  className="w-full rounded-[4px] border px-2.5 py-1.5 text-xs"
                  style={fieldStyle}
                >
                  {remoteNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1 text-xs" style={{ color: "var(--ink-secondary)" }}>
                <span>Remote branch</span>
                <input
                  type="text"
                  value={remoteBranch}
                  onChange={(e) => setRemoteBranch(e.target.value)}
                  className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs"
                  style={fieldStyle}
                />
              </label>
              <p
                className="font-mono-tabular break-all text-[11px]"
                style={{ color: "var(--ink-muted)" }}
              >
                Runs: {command}
              </p>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {upstream && (
              <button
                type="button"
                onClick={() =>
                  void run(`Stopping tracking for ${branchName}…`, () =>
                    ipc.setUpstream(repoPath, branchName, null, null),
                  )
                }
                className="mr-auto rounded-[4px] border px-3 py-1.5 text-xs"
                style={secondaryStyle}
              >
                Stop tracking
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-[4px] border px-3 py-1.5 text-xs"
              style={secondaryStyle}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!remote || !target || unchanged}
              className="rounded-[4px] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              {action}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
