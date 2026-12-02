import {
  ExternalLink,
  Package,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useMemo, useState } from "react";
import { ipc, isTauriRuntime, pickFiles } from "@/lib/ipc";
import { bumpSemver, findLatestSemverTag } from "@/lib/semver";
import { useCiStore } from "@/stores/ciStore";
import { useGitDataStore } from "@/stores/gitDataStore";
import type { ReleaseInfo, RepoSummary } from "@/types/ipc";

interface ReleasesViewProps {
  repo: RepoSummary;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ReleasesView({ repo }: ReleasesViewProps) {
  const {
    auth,
    forgeInfoByRepo,
    releases,
    selectedReleaseId,
    packages,
    localWorkflows,
    loadingReleases,
    actionError,
    setAuthModalOpen,
    loadReleasesData,
    setSelectedReleaseId,
    createRelease,
    updateRelease,
    deleteRelease,
    uploadReleaseAsset,
    generateReleaseNotes,
    dispatchWorkflow,
    clearActionError,
  } = useCiStore();
  const { runRepoMutation } = useGitDataStore();

  const forgeInfo = forgeInfoByRepo[repo.path];

  const latestSemverTag = useMemo(
    () =>
      findLatestSemverTag([
        ...repo.tags.map((t) => t.name),
        ...releases.map((r) => r.tagName),
      ]),
    [repo.tags, releases],
  );

  const [tagName, setTagName] = useState("");
  const [targetBranch, setTargetBranch] = useState(repo.headBranch || "main");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [prerelease, setPrerelease] = useState(false);
  const [triggerPublishWorkflow, setTriggerPublishWorkflow] = useState(false);
  const [pendingAssetPaths, setPendingAssetPaths] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [generatingNotes, setGeneratingNotes] = useState(false);

  useEffect(() => {
    void loadReleasesData(repo.path);
  }, [loadReleasesData, repo.path]);

  const selectedRelease: ReleaseInfo | null =
    releases.find((r) => r.id === selectedReleaseId) ?? null;

  useEffect(() => {
    if (selectedRelease) {
      setTagName(selectedRelease.tagName);
      setTargetBranch(selectedRelease.targetCommitish || repo.headBranch || "main");
      setTitle(selectedRelease.name);
      setBody(selectedRelease.body);
      setPrerelease(selectedRelease.prerelease);
      setPendingAssetPaths([]);
    }
  }, [selectedRelease, repo.headBranch]);

  const startNewRelease = () => {
    setSelectedReleaseId(null);
    const nextTag = latestSemverTag ? bumpSemver(latestSemverTag, "patch") : "v0.1.0";
    setTagName(nextTag);
    setTargetBranch(repo.headBranch || "main");
    setTitle(nextTag);
    setBody("");
    setPrerelease(false);
    setPendingAssetPaths([]);
  };

  useEffect(() => {
    if (!selectedReleaseId && !tagName) {
      startNewRelease();
    }
  }, [latestSemverTag]);

  const handleBump = (kind: "patch" | "minor" | "major") => {
    const base = tagName.trim() || latestSemverTag || "v0.0.0";
    const next = bumpSemver(base, kind);
    setTagName(next);
    if (!title.trim() || title.trim() === base) {
      setTitle(next);
    }
  };

  const handleGenerateNotes = async () => {
    if (!tagName.trim()) return;
    setGeneratingNotes(true);
    const notes = await generateReleaseNotes(
      repo.path,
      tagName.trim(),
      targetBranch.trim() || null,
      latestSemverTag,
    );
    setGeneratingNotes(false);
    if (notes !== null) {
      setBody(notes);
    }
  };

  const handlePickAssets = async () => {
    const files = await pickFiles("Select release assets to upload");
    if (files.length === 0) return;
    if (selectedRelease) {
      for (const filePath of files) {
        await uploadReleaseAsset(repo.path, selectedRelease.uploadUrl, filePath);
      }
    } else {
      setPendingAssetPaths((prev) => Array.from(new Set([...prev, ...files])));
    }
  };

  const handleSave = async (asDraft: boolean) => {
    const trimmedTag = tagName.trim();
    if (!trimmedTag) return;
    setSaving(true);

    const payload = {
      tagName: trimmedTag,
      targetCommitish: targetBranch.trim() || null,
      name: title.trim() || trimmedTag,
      body,
      draft: asDraft,
      prerelease,
      generateReleaseNotes: false,
    };

    const result = selectedRelease
      ? await updateRelease(repo.path, selectedRelease.id, payload)
      : await createRelease(repo.path, payload);

    if (result && pendingAssetPaths.length > 0) {
      for (const filePath of pendingAssetPaths) {
        await uploadReleaseAsset(repo.path, result.uploadUrl, filePath);
      }
      setPendingAssetPaths([]);
    }

    if (result && !asDraft && triggerPublishWorkflow) {
      const releaseWf = localWorkflows.find(
        (w) =>
          w.fileName.toLowerCase().includes("release") ||
          w.fileName.toLowerCase().includes("publish"),
      );
      if (releaseWf?.hasWorkflowDispatch) {
        await dispatchWorkflow(
          repo.path,
          releaseWf.fileName,
          targetBranch.trim() || "main",
          {},
        );
      } else {
        await runRepoMutation(repo.path, `Creating & pushing tag ${trimmedTag}…`, async () => {
          await ipc.createTag(repo.path, trimmedTag, null, `Release ${trimmedTag}`);
          return ipc.gitPush(repo.path);
        });
      }
    }

    setSaving(false);
  };

  const handleOpenExternal = async (url: string) => {
    try {
      if (isTauriRuntime()) await openUrl(url);
      else window.open(url, "_blank", "noopener");
    } catch {
      // ignore
    }
  };

  const branchChoices = Array.from(
    new Set([
      ...(repo.headBranch ? [repo.headBranch] : []),
      ...repo.localBranches.map((b) => b.name),
    ]),
  );

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left sidebar: Releases & Packages */}
      <aside
        className="flex w-64 shrink-0 flex-col border-r select-none"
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
          <span>Releases & Packages</span>
          <button
            type="button"
            onClick={startNewRelease}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium normal-case hover:bg-white/5"
            style={{ color: "var(--accent-primary)" }}
          >
            <Plus className="h-3 w-3" />
            <span>New</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2 text-xs">
          <div className="mb-1 px-1.5 text-[10.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
            GitHub Releases ({releases.length})
          </div>

          {releases.length === 0 ? (
            <div className="px-1.5 py-2 text-[11px]" style={{ color: "var(--ink-muted)" }}>
              No releases published yet.
            </div>
          ) : (
            <div className="space-y-0.5">
              {releases.map((rel, idx) => {
                const isSelected = rel.id === selectedReleaseId;
                return (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => setSelectedReleaseId(rel.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-[4px] px-2 py-1.5 text-left hover:bg-white/[0.03]"
                    style={{
                      backgroundColor: isSelected ? "var(--accent-subtle)" : "transparent",
                      color: isSelected ? "var(--ink-primary)" : "var(--ink-secondary)",
                    }}
                  >
                    <div className="min-w-0">
                      <div className="font-mono-tabular truncate font-medium">
                        {rel.tagName}
                      </div>
                      <div className="truncate text-[10.5px]" style={{ color: "var(--ink-muted)" }}>
                        {rel.name}
                      </div>
                    </div>
                    {rel.draft ? (
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: "var(--sem-warn-subtle)",
                          color: "var(--sem-warn)",
                        }}
                      >
                        Draft
                      </span>
                    ) : rel.prerelease ? (
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: "var(--accent-subtle)",
                          color: "var(--accent-primary)",
                        }}
                      >
                        Pre
                      </span>
                    ) : idx === 0 ? (
                      <span
                        className="shrink-0 rounded px-1.5 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: "var(--sem-added-subtle)",
                          color: "var(--sem-added)",
                        }}
                      >
                        Latest
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          <div
            className="mt-4 mb-1 flex items-center gap-1.5 px-1.5 text-[10.5px] font-medium"
            style={{ color: "var(--ink-muted)" }}
          >
            <Package className="h-3 w-3" />
            <span>Packages (GHCR / npm)</span>
          </div>

          {packages.length === 0 ? (
            <div className="px-1.5 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
              No linked packages visible (requires <code className="font-mono-tabular">read:packages</code>).
            </div>
          ) : (
            <div className="space-y-1">
              {packages.map((pkg) => (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => void handleOpenExternal(pkg.htmlUrl)}
                  className="flex w-full items-center justify-between rounded-[4px] border px-2 py-1.5 text-left hover:bg-white/[0.03]"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium" style={{ color: "var(--ink-primary)" }}>
                      {pkg.name}
                    </div>
                    <div className="font-mono-tabular text-[10px]" style={{ color: "var(--ink-muted)" }}>
                      {pkg.packageType} • {pkg.versions[0]?.tags[0] ?? pkg.versions[0]?.name ?? "—"}
                    </div>
                  </div>
                  <ExternalLink className="h-3 w-3 shrink-0" style={{ color: "var(--ink-muted)" }} />
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Main Release Composer */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div
          className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-4 text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <div className="flex items-center gap-2">
            <Tag className="h-3.5 w-3.5" style={{ color: "var(--accent-primary)" }} />
            <span className="font-semibold" style={{ color: "var(--ink-primary)" }}>
              {selectedRelease ? `Edit Release: ${selectedRelease.tagName}` : "New Release"}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadReleasesData(repo.path)}
              className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs hover:bg-white/5"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--ink-secondary)",
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingReleases ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs hover:bg-white/5"
              style={{
                borderColor: auth.connected ? "var(--sem-added)" : "var(--border-hairline)",
                color: auth.connected ? "var(--sem-added)" : "var(--ink-secondary)",
              }}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{auth.connected ? `@${auth.username ?? "connected"}` : "Sign in"}</span>
            </button>

            {selectedRelease && (
              <button
                type="button"
                onClick={() => void deleteRelease(repo.path, selectedRelease.id)}
                className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-xs hover:bg-white/5"
                style={{
                  borderColor: "var(--border-hairline)",
                  color: "var(--sem-removed)",
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            )}

            <button
              type="button"
              disabled={saving || !tagName.trim()}
              onClick={() => void handleSave(true)}
              className="flex items-center gap-1 rounded-[4px] border px-2.5 py-1 text-xs hover:bg-white/5 disabled:opacity-40"
              style={{
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Draft</span>
            </button>

            <button
              type="button"
              disabled={saving || !tagName.trim()}
              onClick={() => void handleSave(false)}
              className="flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-xs font-medium text-white disabled:opacity-40"
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              <Rocket className="h-3.5 w-3.5" />
              <span>Publish</span>
            </button>
          </div>
        </div>

        {actionError && (
          <div
            className="flex items-center justify-between border-b px-4 py-1.5 text-xs"
            style={{
              backgroundColor: "var(--sem-removed-subtle)",
              borderColor: "var(--sem-removed)",
              color: "var(--ink-primary)",
            }}
          >
            <span className="truncate">{actionError}</span>
            <button type="button" onClick={clearActionError} className="ml-2 text-[11px] underline">
              Dismiss
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-xs">
          <div className="mx-auto max-w-3xl space-y-4">
            {(!forgeInfo || forgeInfo.kind === "unknown") && (
              <div
                className="rounded-[4px] border px-3 py-2 text-xs"
                style={{
                  backgroundColor: "var(--sem-warn-subtle)",
                  borderColor: "var(--sem-warn)",
                  color: "var(--ink-primary)",
                }}
              >
                No GitHub, GitLab, or Forgejo remote detected — publishing requires a supported forge remote and token, though you can draft SemVer tags & notes here.
              </div>
            )}

            {/* Tag + SemVer Assistant + Target */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="space-y-1 sm:col-span-5">
                <label
                  htmlFor="release-tag-input"
                  className="block text-[11px] font-medium"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Tag (SemVer)
                </label>
                <input
                  id="release-tag-input"
                  type="text"
                  value={tagName}
                  onChange={(e) => setTagName(e.target.value)}
                  placeholder="v0.5.0"
                  className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>

              <div className="space-y-1 sm:col-span-4">
                <div className="text-[11px] font-medium" style={{ color: "var(--ink-secondary)" }}>
                  Bump from {latestSemverTag ?? "v0.0.0"}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleBump("patch")}
                    className="font-mono-tabular rounded-[4px] border px-2 py-1.5 text-[11px] hover:bg-white/5"
                    style={{
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    +Patch
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBump("minor")}
                    className="font-mono-tabular rounded-[4px] border px-2 py-1.5 text-[11px] hover:bg-white/5"
                    style={{
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    +Minor
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBump("major")}
                    className="font-mono-tabular rounded-[4px] border px-2 py-1.5 text-[11px] hover:bg-white/5"
                    style={{
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    +Major
                  </button>
                </div>
              </div>

              <div className="space-y-1 sm:col-span-3">
                <label
                  htmlFor="release-target-select"
                  className="block text-[11px] font-medium"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Target Branch
                </label>
                <select
                  id="release-target-select"
                  value={targetBranch}
                  onChange={(e) => setTargetBranch(e.target.value)}
                  className="font-mono-tabular w-full rounded-[4px] border px-2 py-1.5 text-xs outline-none"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-primary)",
                  }}
                >
                  {branchChoices.length === 0 ? (
                    <option value="main">main</option>
                  ) : (
                    branchChoices.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {/* Title */}
            <div className="space-y-1">
              <label
                htmlFor="release-title-input"
                className="block text-[11px] font-medium"
                style={{ color: "var(--ink-secondary)" }}
              >
                Release Title
              </label>
              <input
                id="release-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="v0.5.0 — Feature & Bugfix Summary"
                className="w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-primary)",
                }}
              />
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="release-notes-textarea"
                  className="text-[11px] font-medium"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  Release Notes (Markdown)
                </label>
                <button
                  type="button"
                  disabled={generatingNotes || !tagName.trim()}
                  onClick={() => void handleGenerateNotes()}
                  className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] hover:bg-white/5 disabled:opacity-40"
                  style={{
                    borderColor: "var(--border-hairline)",
                    color: "var(--accent-primary)",
                  }}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{generatingNotes ? "Generating…" : "Auto-generate notes"}</span>
                </button>
              </div>

              <textarea
                id="release-notes-textarea"
                rows={10}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="## What's Changed..."
                className="font-mono-tabular w-full rounded-[4px] border p-3 text-[12px] leading-5 outline-none"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-primary)",
                }}
              />
            </div>

            {/* Assets */}
            <div
              className="space-y-2 rounded-[4px] border p-3"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-hairline)",
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: "var(--ink-secondary)" }}>
                  Release Assets (.msi, .AppImage, .deb, binaries)
                </span>
                <button
                  type="button"
                  onClick={() => void handlePickAssets()}
                  className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] hover:bg-white/5"
                  style={{
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-primary)",
                  }}
                >
                  <Upload className="h-3 w-3" />
                  <span>Attach files</span>
                </button>
              </div>

              {selectedRelease && selectedRelease.assets.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {selectedRelease.assets.map((asset) => (
                    <div
                      key={asset.id}
                      className="font-mono-tabular flex items-center gap-2 rounded-[4px] border px-2 py-1 text-[11px]"
                      style={{
                        backgroundColor: "var(--bg-canvas)",
                        borderColor: "var(--border-hairline)",
                      }}
                    >
                      <span style={{ color: "var(--ink-primary)" }}>{asset.name}</span>
                      <span style={{ color: "var(--ink-muted)" }}>{formatBytes(asset.size)}</span>
                    </div>
                  ))}
                </div>
              )}

              {pendingAssetPaths.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {pendingAssetPaths.map((p) => {
                    const name = p.split(/[\\/]/).pop() ?? p;
                    return (
                      <div
                        key={p}
                        className="font-mono-tabular flex items-center gap-2 rounded-[4px] border px-2 py-1 text-[11px]"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--accent-primary)",
                        }}
                      >
                        <span style={{ color: "var(--ink-primary)" }}>{name} (queued)</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAssetPaths((prev) => prev.filter((item) => item !== p))
                          }
                          style={{ color: "var(--ink-muted)" }}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {(!selectedRelease || selectedRelease.assets.length === 0) &&
                pendingAssetPaths.length === 0 && (
                  <p className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                    No assets attached yet.
                  </p>
                )}
            </div>

            {/* Release options */}
            <div className="flex flex-wrap items-center gap-5 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={prerelease}
                  onChange={(e) => setPrerelease(e.target.checked)}
                />
                <span style={{ color: "var(--ink-primary)" }}>Mark as pre-release</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={triggerPublishWorkflow}
                  onChange={(e) => setTriggerPublishWorkflow(e.target.checked)}
                />
                <span style={{ color: "var(--ink-primary)" }}>
                  Trigger release / OIDC publish workflow on publish
                </span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
