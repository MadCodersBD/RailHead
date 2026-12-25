import {
  Archive,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudOff,
  Eye,
  FolderTree,
  GitBranch,
  GitMerge,
  Globe,
  Pencil,
  Play,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { BranchContextMenu } from "@/components/shell/BranchContextMenu";
import { ipc } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import type { BranchInfo } from "@/types/ipc";

// A section's weight is its share of the sidebar height, so sizes follow the
// container. 100 is an even share.
const EVEN_WEIGHT = 100;
const MIN_SECTION_HEIGHT = 58;
const KEYBOARD_STEP = 24;
const WEIGHTS_STORAGE_KEY = "railhead.sidebarSectionWeights";
const RECENT_DAYS = 30;

type SectionWeights = Record<string, number>;

function loadWeights(): SectionWeights {
  try {
    return JSON.parse(localStorage.getItem(WEIGHTS_STORAGE_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

/** Heights of the open sections, and the one above `id` that shares its divider. */
function measureSections(container: HTMLElement, id: string) {
  const open = Array.from(container.querySelectorAll<HTMLElement>("[data-open-section]"));
  const ids = open.map((el) => el.dataset.openSection ?? "");
  const heights = open.map((el) => el.getBoundingClientRect().height);
  const index = ids.indexOf(id);
  return index > 0 ? { ids, heights, index } : null;
}

/** Moves the divider above section `index` down by `delta` pixels. */
function moveDivider(
  { ids, heights, index }: NonNullable<ReturnType<typeof measureSections>>,
  delta: number,
): SectionWeights {
  const clamped = Math.max(
    Math.min(0, MIN_SECTION_HEIGHT - heights[index - 1]),
    Math.min(delta, Math.max(0, heights[index] - MIN_SECTION_HEIGHT)),
  );
  const next = [...heights];
  next[index - 1] += clamped;
  next[index] -= clamped;
  const mean = next.reduce((sum, h) => sum + h, 0) / next.length;
  return Object.fromEntries(ids.map((key, i) => [key, (next[i] / mean) * EVEN_WEIGHT]));
}

interface SidebarSectionProps {
  id: string;
  weight: number;
  onResize: (weights: SectionWeights) => void;
  title: string;
  count: number;
  countLabel?: string;
  icon: ReactNode;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  onAdd?: () => void;
  addTitle?: string;
  headerAction?: ReactNode;
  children: ReactNode;
}

function SidebarSection({
  id,
  weight,
  onResize,
  title,
  count,
  countLabel,
  icon,
  defaultOpen = true,
  forceOpen = false,
  onAdd,
  addTitle,
  headerAction,
  children,
}: SidebarSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const isOpen = forceOpen || open;
  const sectionRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; start: ReturnType<typeof measureSections> } | null>(null);

  const measure = () => {
    const container = sectionRef.current?.parentElement;
    return container ? measureSections(container, id) : null;
  };
  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, start: measure() };
  };
  const handlePointerMove = (e: PointerEvent) => {
    if (drag.current?.start) {
      onResize(moveDivider(drag.current.start, e.clientY - drag.current.y));
    }
  };
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const sizes = measure();
    if (sizes) onResize(moveDivider(sizes, e.key === "ArrowUp" ? -KEYBOARD_STEP : KEYBOARD_STEP));
  };

  return (
    <div
      ref={sectionRef}
      data-open-section={isOpen ? id : undefined}
      className="relative flex flex-col border-b py-1.5"
      style={{
        borderColor: "var(--border-hairline)",
        // Never taller than its content, so short lists leave room for long ones.
        ...(isOpen
          ? { flex: `${weight} 1 0px`, minHeight: MIN_SECTION_HEIGHT, maxHeight: "max-content" }
          : { flex: "none" }),
      }}
    >
      {isOpen && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={`Resize ${title}`}
          tabIndex={0}
          className="sidebar-resize-handle"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onLostPointerCapture={() => (drag.current = null)}
          onKeyDown={handleKeyDown}
        />
      )}
      <div className="flex items-center justify-between px-2.5 py-1">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex flex-1 items-center gap-1.5 text-left text-[12px] font-medium hover:opacity-90"
          style={{ color: "var(--ink-secondary)" }}
        >
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          {icon}
          <span>{title}</span>
        </button>

        <div className="flex items-center gap-1.5">
          <span className="font-mono-tabular text-[11px]" style={{ color: "var(--ink-muted)" }}>
            {countLabel ?? count}
          </span>
          {headerAction}
          {onAdd && (
            <button
              type="button"
              onClick={onAdd}
              title={addTitle}
              aria-label={addTitle}
              className="rounded p-0.5 hover:bg-white/10"
              style={{ color: "var(--ink-secondary)" }}
            >
              <Plus className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
      {isOpen && (
        <div className="mt-0.5 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5">{children}</div>
      )}
    </div>
  );
}

export function RepoSidebar() {
  const { activeRepoPath, summaries, checkoutBranch, pullRepo, pushRepo, syncRepo } = useRepoStore();
  const { runRepoMutation, setGraphQuery, loadGraph } = useGitDataStore();
  const { setActiveModal, setActiveView } = useUiStore();
  const repo = activeRepoPath ? summaries[activeRepoPath] : undefined;

  const [searchQuery, setSearchQuery] = useState("");
  const [recentOnly, setRecentOnly] = useState(false);
  const [weights, setWeights] = useState(loadWeights);
  const resize = (changed: SectionWeights) => {
    const next = { ...weights, ...changed };
    setWeights(next);
    try {
      localStorage.setItem(WEIGHTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors in restricted environments
    }
  };
  const sizing = (id: string) => ({
    id,
    weight: weights[id] ?? EVEN_WEIGHT,
    onResize: resize,
  });
  const [contextMenu, setContextMenu] = useState<{
    branch: BranchInfo;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    setSearchQuery("");
    setContextMenu(null);
  }, [activeRepoPath]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  // Searching looks through every branch, so an old one can still be found.
  const filteredLocalBranches = useMemo(() => {
    if (!repo) return [];
    const cutoff = Date.now() / 1000 - RECENT_DAYS * 86400;
    const matches = repo.localBranches.filter((b) => {
      if (normalizedQuery) return b.name.toLowerCase().includes(normalizedQuery);
      // The current branch stays visible however old it is.
      return !recentOnly || b.isHead || (b.lastCommitTime ?? 0) >= cutoff;
    });
    return recentOnly
      ? matches.sort((a, b) => (b.lastCommitTime ?? 0) - (a.lastCommitTime ?? 0))
      : matches;
  }, [repo, normalizedQuery, recentOnly]);

  const filteredRemoteBranches = useMemo(() => {
    if (!repo) return [];
    if (!normalizedQuery) return repo.remoteBranches;
    return repo.remoteBranches.filter((rb) => rb.name.toLowerCase().includes(normalizedQuery));
  }, [repo, normalizedQuery]);

  const filteredRemotes = useMemo(() => {
    if (!repo) return [];
    if (!normalizedQuery) return repo.remotes;
    return repo.remotes.filter(
      (r) =>
        r.name.toLowerCase().includes(normalizedQuery) ||
        (r.url?.toLowerCase().includes(normalizedQuery) ?? false),
    );
  }, [repo, normalizedQuery]);

  const filteredTags = useMemo(() => {
    if (!repo) return [];
    if (!normalizedQuery) return repo.tags;
    return repo.tags.filter(
      (t) =>
        t.name.toLowerCase().includes(normalizedQuery) ||
        (t.message?.toLowerCase().includes(normalizedQuery) ?? false),
    );
  }, [repo, normalizedQuery]);

  if (!repo) {
    return (
      <aside
        className="flex w-[228px] shrink-0 flex-col border-r p-3 select-none"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-hairline)",
        }}
      >
        <p className="text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
          Repository
        </p>
        <p className="mt-2 text-xs" style={{ color: "var(--ink-muted)" }}>
          Open or initialize a repository to browse branches, remotes, stashes, and tags.
        </p>
      </aside>
    );
  }

  const totalMatches =
    filteredLocalBranches.length + filteredRemoteBranches.length + filteredTags.length;

  return (
    <aside
      aria-label="Repository refs"
      onScrollCapture={() => {
        if (contextMenu) setContextMenu(null);
      }}
      className="flex w-[236px] shrink-0 flex-col overflow-hidden border-r select-none"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div
        className="flex items-center justify-between border-b px-2.5 py-2"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <span
          className="truncate text-xs font-semibold"
          style={{ color: "var(--ink-primary)" }}
          title={repo.path}
        >
          {repo.name}
        </span>
        {repo.inProgressState && (
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
            style={{
              backgroundColor: "var(--sem-warn-subtle)",
              color: "var(--sem-warn)",
            }}
          >
            {repo.inProgressState}
          </span>
        )}
      </div>

      <div
        className="border-b px-2 py-1.5"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <div
          className="flex items-center gap-1.5 rounded-[4px] border px-2 py-1"
          style={{
            backgroundColor: "var(--bg-input)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <Search className="h-3 w-3 shrink-0" style={{ color: "var(--ink-muted)" }} />
          <input
            type="text"
            aria-label="Search branches and tags"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && searchQuery) {
                e.preventDefault();
                setSearchQuery("");
              }
            }}
            placeholder="Search branches & tags…"
            className="w-full bg-transparent text-[11.5px] outline-none"
            style={{ color: "var(--ink-primary)" }}
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear branch and tag search"
              onClick={() => setSearchQuery("")}
              className="rounded p-0.5 hover:bg-white/10"
              style={{ color: "var(--ink-muted)" }}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        {isSearching && totalMatches === 0 && (
          <p className="mt-1 px-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            No matching branches or tags
          </p>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <SidebarSection
          {...sizing("local")}
          title="Local branches"
          count={filteredLocalBranches.length}
          countLabel={
            isSearching || recentOnly
              ? `${filteredLocalBranches.length}/${repo.localBranches.length}`
              : undefined
          }
          headerAction={
            <button
              type="button"
              onClick={() => setRecentOnly((on) => !on)}
              title={`Only branches with commits in the last ${RECENT_DAYS} days, newest first`}
              aria-label="Show recently changed branches"
              aria-pressed={recentOnly}
              className="rounded p-0.5 hover:bg-white/10"
              style={{
                color: recentOnly ? "var(--accent-primary)" : "var(--ink-secondary)",
                backgroundColor: recentOnly ? "var(--accent-subtle)" : undefined,
              }}
            >
              <Clock className="h-3 w-3" />
            </button>
          }
          forceOpen={isSearching && filteredLocalBranches.length > 0}
          icon={<GitBranch className="h-3.5 w-3.5" />}
          onAdd={() => setActiveModal({ type: "branch-create" })}
          addTitle="Create branch"
        >
          {filteredLocalBranches.length === 0 ? (
            <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
              {isSearching
                ? "No matching branches"
                : repo.localBranches.length > 0
                  ? `No commits in the last ${RECENT_DAYS} days`
                  : "No commits yet"}
            </p>
          ) : (
            filteredLocalBranches.map((b) => {
              const isMenuTarget =
                contextMenu?.branch.name === b.name && !contextMenu.branch.isRemote;
              return (
                <div
                  key={b.name}
                  onDoubleClick={() => {
                    if (!b.isHead) void checkoutBranch(b.name);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({ branch: b, x: e.clientX, y: e.clientY });
                  }}
                  title={`${
                    b.isHead
                      ? "Current branch (right-click for options)"
                      : `Double-click to switch to ${b.name} (right-click for options)`
                  }\n${b.upstream ? `Tracks ${b.upstream}` : "Not published"}`}
                  className="group flex cursor-pointer items-center justify-between rounded-[4px] px-2 py-1 text-xs hover:bg-white/5"
                  style={{
                    backgroundColor: isMenuTarget
                      ? "var(--bg-elevated)"
                      : b.isHead
                        ? "var(--accent-subtle)"
                        : "transparent",
                    color: b.isHead ? "var(--ink-primary)" : "var(--ink-secondary)",
                  }}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: b.isHead
                          ? "var(--accent-primary)"
                          : "transparent",
                      }}
                    />
                    <span className="truncate font-medium">{b.name}</span>
                    {!b.upstream && repo.remotes.length > 0 && (
                      <CloudOff
                        aria-label="Not published"
                        className="h-3 w-3 shrink-0 opacity-60"
                      />
                    )}
                  </span>

                  <div className="flex shrink-0 items-center gap-0.5">
                    {(b.ahead > 0 || b.behind > 0) && (
                      <span
                        className="font-mono-tabular mr-1 text-[10px]"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        {b.ahead > 0 ? `↑${b.ahead}` : ""}
                        {b.behind > 0 ? `↓${b.behind}` : ""}
                      </span>
                    )}
                    <div className="hidden items-center gap-0.5 group-hover:flex">
                      {!b.isHead && (
                        <button
                          type="button"
                          title={`Merge ${b.name} into current branch`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void runRepoMutation(repo.path, `Merging ${b.name}…`, () =>
                              ipc.mergeBranch(repo.path, b.name),
                            );
                          }}
                          className="rounded p-0.5 hover:bg-white/10"
                        >
                          <GitMerge className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        title={`Rename ${b.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveModal({ type: "branch-rename", oldName: b.name });
                        }}
                        className="rounded p-0.5 hover:bg-white/10"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      {!b.isHead && (
                        <button
                          type="button"
                          title={`Delete ${b.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void runRepoMutation(repo.path, `Deleting ${b.name}…`, () =>
                              ipc.deleteBranch(repo.path, b.name, false),
                            );
                          }}
                          className="rounded p-0.5 hover:bg-white/10"
                          style={{ color: "var(--sem-removed)" }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </SidebarSection>

        <SidebarSection
          {...sizing("remotes")}
          title="Remotes"
          count={filteredRemoteBranches.length}
          countLabel={
            isSearching
              ? `${filteredRemoteBranches.length}/${repo.remoteBranches.length}`
              : undefined
          }
          icon={<Globe className="h-3.5 w-3.5" />}
          defaultOpen={repo.remoteBranches.length > 0 && repo.remoteBranches.length <= 12}
          forceOpen={isSearching && filteredRemoteBranches.length > 0}
        >
          {repo.remotes.length === 0 ? (
            <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
              No remotes configured
            </p>
          ) : repo.remoteBranches.length === 0 ? (
            filteredRemotes.length === 0 ? (
              <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                No matching remote branches
              </p>
            ) : (
              filteredRemotes.map((r) => (
                <div
                  key={r.name}
                  className="truncate px-2 py-1 text-xs"
                  style={{ color: "var(--ink-secondary)" }}
                  title={r.url ?? ""}
                >
                  {r.name}
                </div>
              ))
            )
          ) : filteredRemoteBranches.length === 0 ? (
            <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
              No matching remote branches
            </p>
          ) : (
            filteredRemoteBranches.map((rb) => {
              const isMenuTarget =
                contextMenu?.branch.name === rb.name && contextMenu.branch.isRemote;
              return (
                <div
                  key={rb.name}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setContextMenu({ branch: rb, x: e.clientX, y: e.clientY });
                  }}
                  className="cursor-pointer truncate rounded-[4px] px-2 py-1 text-xs hover:bg-white/5"
                  style={{
                    backgroundColor: isMenuTarget ? "var(--bg-elevated)" : "transparent",
                    color: "var(--ink-secondary)",
                  }}
                  title={`${rb.name} (right-click for options)`}
                >
                  {rb.name}
                </div>
              );
            })
          )}
        </SidebarSection>

        <SidebarSection
          {...sizing("stashes")}
          title="Stashes"
          count={repo.stashes.length}
          icon={<Archive className="h-3.5 w-3.5" />}
          defaultOpen={repo.stashes.length > 0}
          onAdd={() => setActiveModal({ type: "stash-create" })}
          addTitle="Create stash"
        >
          {repo.stashes.length === 0 ? (
            <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
              Empty
            </p>
          ) : (
            repo.stashes.map((s) => (
              <div
                key={`${s.index}-${s.oid}`}
                className="group flex items-center justify-between gap-1 rounded-[4px] px-2 py-1 text-xs hover:bg-white/5"
                style={{ color: "var(--ink-secondary)" }}
                title={s.message}
              >
                <span className="min-w-0 truncate">
                  <span className="font-mono-tabular mr-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                    {`@{${s.index}}`}
                  </span>
                  {s.message}
                </span>

                <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                  <button
                    type="button"
                    title="Preview stash diff"
                    onClick={() =>
                      setActiveModal({
                        type: "stash-preview",
                        index: s.index,
                        message: s.message,
                      })
                    }
                    className="rounded p-0.5 hover:bg-white/10"
                  >
                    <Eye className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Pop stash"
                    onClick={() =>
                      void runRepoMutation(repo.path, `Popping stash@{${s.index}}…`, () =>
                        ipc.popStash(repo.path, s.index),
                      )
                    }
                    className="rounded p-0.5 hover:bg-white/10"
                  >
                    <Play className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Drop stash"
                    onClick={() =>
                      void runRepoMutation(repo.path, `Dropping stash@{${s.index}}…`, () =>
                        ipc.dropStash(repo.path, s.index),
                      )
                    }
                    className="rounded p-0.5 hover:bg-white/10"
                    style={{ color: "var(--sem-removed)" }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </SidebarSection>

        <SidebarSection
          {...sizing("tags")}
          title="Tags"
          count={filteredTags.length}
          countLabel={isSearching ? `${filteredTags.length}/${repo.tags.length}` : undefined}
          icon={<Tag className="h-3.5 w-3.5" />}
          defaultOpen={repo.tags.length > 0 && repo.tags.length <= 8}
          forceOpen={isSearching && filteredTags.length > 0}
          onAdd={() => setActiveModal({ type: "tag-create" })}
          addTitle="Create tag"
        >
          {filteredTags.length === 0 ? (
            <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
              {isSearching ? "No matching tags" : "No tags"}
            </p>
          ) : (
            filteredTags.map((t) => (
              <div
                key={t.name}
                className="group flex items-center justify-between rounded-[4px] px-2 py-1 text-xs hover:bg-white/5"
                style={{ color: "var(--ink-secondary)" }}
                title={t.message ?? t.name}
              >
                <span className="font-mono-tabular truncate">{t.name}</span>
                <button
                  type="button"
                  title={`Delete tag ${t.name}`}
                  onClick={() =>
                    void runRepoMutation(repo.path, `Deleting tag ${t.name}…`, () =>
                      ipc.deleteTag(repo.path, t.name),
                    )
                  }
                  className="hidden rounded p-0.5 hover:bg-white/10 group-hover:block"
                  style={{ color: "var(--sem-removed)" }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </SidebarSection>

        <SidebarSection
          {...sizing("worktrees")}
          title="Worktrees"
          count={repo.worktrees.length}
          icon={<FolderTree className="h-3.5 w-3.5" />}
          defaultOpen={repo.worktrees.length > 1}
        >
          {repo.worktrees.map((w) => (
            <div
              key={w.path}
              className="flex items-center justify-between rounded-[4px] px-2 py-1 text-xs"
              style={{ color: "var(--ink-secondary)" }}
              title={w.path}
            >
              <span className="truncate">{w.name}</span>
              {w.isMain && (
                <span className="text-[10px]" style={{ color: "var(--ink-muted)" }}>
                  main
                </span>
              )}
            </div>
          ))}
        </SidebarSection>
      </div>

      {contextMenu && (
        <BranchContextMenu
          branch={contextMenu.branch}
          headBranch={repo.headBranch}
          hasRemotes={repo.remotes.length > 0}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          onCheckout={(branch) => void checkoutBranch(branch.name)}
          onCheckoutRemote={(branch) =>
            void runRepoMutation(repo.path, `Checking out ${branch.name}…`, () =>
              ipc.checkoutRemoteBranch(repo.path, branch.name),
            )
          }
          onFilterHistory={(branch) => {
            setGraphQuery({ branch: branch.name });
            void loadGraph(repo.path);
            setActiveView("history");
          }}
          onPull={() => void pullRepo()}
          onChangeUpstream={(branch) =>
            setActiveModal({ type: "branch-upstream", branchName: branch.name })
          }
          onPush={(branch) => {
            if (!branch.upstream) {
              setActiveModal({ type: "branch-upstream", branchName: branch.name });
            } else if (branch.isHead) {
              void pushRepo();
            } else {
              void runRepoMutation(repo.path, `Pushing ${branch.name}…`, () =>
                ipc.pushBranch(repo.path, branch.name),
              );
            }
          }}
          onSync={() => void syncRepo()}
          onMerge={(branch) =>
            void runRepoMutation(repo.path, `Merging ${branch.name}…`, () =>
              ipc.mergeBranch(repo.path, branch.name),
            )
          }
          onRebase={(branch) =>
            void runRepoMutation(repo.path, `Rebasing onto ${branch.name}…`, () =>
              ipc.rebaseBranch(repo.path, branch.name),
            )
          }
          onCreateBranchFrom={(branch) =>
            setActiveModal({ type: "branch-create", startPoint: branch.name })
          }
          onCreateTagOn={(branch) =>
            setActiveModal({
              type: "tag-create",
              targetOid: branch.targetOid ?? branch.name,
            })
          }
          onRename={(branch) =>
            setActiveModal({ type: "branch-rename", oldName: branch.name })
          }
          onCopyName={(branch) => {
            void navigator.clipboard?.writeText(branch.name);
          }}
          onDelete={(branch) =>
            void runRepoMutation(repo.path, `Deleting ${branch.name}…`, () =>
              ipc.deleteBranch(repo.path, branch.name, false),
            )
          }
          onForceDelete={(branch) =>
            void runRepoMutation(repo.path, `Force deleting ${branch.name}…`, () =>
              ipc.deleteBranch(repo.path, branch.name, true),
            )
          }
        />
      )}
    </aside>
  );
}
