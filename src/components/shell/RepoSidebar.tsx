import {
  Archive,
  ChevronDown,
  ChevronRight,
  Eye,
  FolderTree,
  GitBranch,
  GitMerge,
  Globe,
  Pencil,
  Play,
  Plus,
  Tag,
  Trash2,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { ipc } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";

interface SidebarSectionProps {
  title: string;
  count: number;
  icon: ReactNode;
  defaultOpen?: boolean;
  onAdd?: () => void;
  addTitle?: string;
  children: ReactNode;
}

function SidebarSection({
  title,
  count,
  icon,
  defaultOpen = true,
  onAdd,
  addTitle,
  children,
}: SidebarSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border-b py-1.5" style={{ borderColor: "var(--border-hairline)" }}>
      <div className="flex items-center justify-between px-2.5 py-1">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex flex-1 items-center gap-1.5 text-left text-[12px] font-medium hover:opacity-90"
          style={{ color: "var(--ink-secondary)" }}
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          {icon}
          <span>{title}</span>
        </button>

        <div className="flex items-center gap-1.5">
          <span className="font-mono-tabular text-[11px]" style={{ color: "var(--ink-muted)" }}>
            {count}
          </span>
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
      {open && <div className="mt-0.5 space-y-0.5 px-1.5">{children}</div>}
    </div>
  );
}

export function RepoSidebar() {
  const { activeRepoPath, summaries, checkoutBranch } = useRepoStore();
  const { runRepoMutation } = useGitDataStore();
  const { setActiveModal } = useUiStore();
  const repo = activeRepoPath ? summaries[activeRepoPath] : undefined;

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

  return (
    <aside
      aria-label="Repository refs"
      className="flex w-[236px] shrink-0 flex-col overflow-y-auto border-r select-none"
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

      <SidebarSection
        title="Local branches"
        count={repo.localBranches.length}
        icon={<GitBranch className="h-3.5 w-3.5" />}
        onAdd={() => setActiveModal({ type: "branch-create" })}
        addTitle="Create branch"
      >
        {repo.localBranches.length === 0 ? (
          <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            No commits yet
          </p>
        ) : (
          repo.localBranches.map((b) => (
            <div
              key={b.name}
              onDoubleClick={() => {
                if (!b.isHead) void checkoutBranch(b.name);
              }}
              title={b.isHead ? "Current branch" : `Double-click to switch to ${b.name}`}
              className="group flex cursor-pointer items-center justify-between rounded-[4px] px-2 py-1 text-xs hover:bg-white/5"
              style={{
                backgroundColor: b.isHead ? "var(--accent-subtle)" : "transparent",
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
          ))
        )}
      </SidebarSection>

      <SidebarSection
        title="Remotes"
        count={repo.remoteBranches.length}
        icon={<Globe className="h-3.5 w-3.5" />}
        defaultOpen={repo.remoteBranches.length > 0 && repo.remoteBranches.length <= 12}
      >
        {repo.remotes.length === 0 ? (
          <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            No remotes configured
          </p>
        ) : repo.remoteBranches.length === 0 ? (
          repo.remotes.map((r) => (
            <div
              key={r.name}
              className="truncate px-2 py-1 text-xs"
              style={{ color: "var(--ink-secondary)" }}
              title={r.url ?? ""}
            >
              {r.name}
            </div>
          ))
        ) : (
          repo.remoteBranches.map((rb) => (
            <div
              key={rb.name}
              className="truncate rounded-[4px] px-2 py-1 text-xs"
              style={{ color: "var(--ink-secondary)" }}
              title={rb.name}
            >
              {rb.name}
            </div>
          ))
        )}
      </SidebarSection>

      <SidebarSection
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
        title="Tags"
        count={repo.tags.length}
        icon={<Tag className="h-3.5 w-3.5" />}
        defaultOpen={repo.tags.length > 0 && repo.tags.length <= 8}
        onAdd={() => setActiveModal({ type: "tag-create" })}
        addTitle="Create tag"
      >
        {repo.tags.length === 0 ? (
          <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            No tags
          </p>
        ) : (
          repo.tags.map((t) => (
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
    </aside>
  );
}
