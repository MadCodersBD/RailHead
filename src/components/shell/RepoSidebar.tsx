import {
  Archive,
  ChevronDown,
  ChevronRight,
  FolderTree,
  GitBranch,
  Globe,
  Tag,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useRepoStore } from "@/stores/repoStore";

interface SidebarSectionProps {
  title: string;
  count: number;
  icon: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

function SidebarSection({
  title,
  count,
  icon,
  defaultOpen = true,
  children,
}: SidebarSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border-b py-1.5" style={{ borderColor: "var(--border-hairline)" }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-2.5 py-1 text-left text-[12px] font-medium hover:bg-white/5"
        style={{ color: "var(--ink-secondary)" }}
      >
        <span className="flex items-center gap-1.5">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          {icon}
          <span>{title}</span>
        </span>
        <span className="font-mono-tabular text-[11px]" style={{ color: "var(--ink-muted)" }}>
          {count}
        </span>
      </button>
      {open && <div className="mt-0.5 space-y-0.5 px-1.5">{children}</div>}
    </div>
  );
}

export function RepoSidebar() {
  const { activeRepoPath, summaries, checkoutBranch } = useRepoStore();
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
      className="flex w-[228px] shrink-0 flex-col overflow-y-auto border-r select-none"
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
      >
        {repo.localBranches.length === 0 ? (
          <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            No commits yet
          </p>
        ) : (
          repo.localBranches.map((b) => (
            <button
              key={b.name}
              type="button"
              onDoubleClick={() => {
                if (!b.isHead) void checkoutBranch(b.name);
              }}
              title={b.isHead ? "Current branch" : `Double-click to switch to ${b.name}`}
              className="flex w-full items-center justify-between rounded-[4px] px-2 py-1 text-left text-xs hover:bg-white/5"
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
              {(b.ahead > 0 || b.behind > 0) && (
                <span
                  className="font-mono-tabular ml-1 shrink-0 text-[10px]"
                  style={{ color: "var(--ink-muted)" }}
                >
                  {b.ahead > 0 ? `↑${b.ahead}` : ""}
                  {b.behind > 0 ? `↓${b.behind}` : ""}
                </span>
              )}
            </button>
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
      >
        {repo.stashes.length === 0 ? (
          <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            Empty
          </p>
        ) : (
          repo.stashes.map((s) => (
            <div
              key={`${s.index}-${s.oid}`}
              className="truncate rounded-[4px] px-2 py-1 text-xs"
              style={{ color: "var(--ink-secondary)" }}
              title={s.message}
            >
              <span className="font-mono-tabular mr-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                {`@{${s.index}}`}
              </span>
              {s.message}
            </div>
          ))
        )}
      </SidebarSection>

      <SidebarSection
        title="Tags"
        count={repo.tags.length}
        icon={<Tag className="h-3.5 w-3.5" />}
        defaultOpen={repo.tags.length > 0 && repo.tags.length <= 8}
      >
        {repo.tags.length === 0 ? (
          <p className="px-2 py-1 text-[11px]" style={{ color: "var(--ink-muted)" }}>
            No tags
          </p>
        ) : (
          repo.tags.map((t) => (
            <div
              key={t.name}
              className="font-mono-tabular truncate rounded-[4px] px-2 py-1 text-xs"
              style={{ color: "var(--ink-secondary)" }}
              title={t.message ?? t.name}
            >
              {t.name}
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
