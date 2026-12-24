import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  Filter,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Globe,
  Pencil,
  Tag,
  Trash2,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { BranchInfo } from "@/types/ipc";

interface BranchContextMenuProps {
  branch: BranchInfo;
  headBranch: string | null;
  hasRemotes: boolean;
  x: number;
  y: number;
  onClose: () => void;
  onCheckout: (branch: BranchInfo) => void;
  onCheckoutRemote: (branch: BranchInfo) => void;
  onFilterHistory: (branch: BranchInfo) => void;
  onPull: () => void;
  onPush: (branch: BranchInfo) => void;
  onChangeUpstream: (branch: BranchInfo) => void;
  onSync: () => void;
  onMerge: (branch: BranchInfo) => void;
  onRebase: (branch: BranchInfo) => void;
  onCreateBranchFrom: (branch: BranchInfo) => void;
  onCreateTagOn: (branch: BranchInfo) => void;
  onRename: (branch: BranchInfo) => void;
  onCopyName: (branch: BranchInfo) => void;
  onDelete: (branch: BranchInfo) => void;
  onForceDelete: (branch: BranchInfo) => void;
}

type MenuItemEntry =
  | { type: "divider"; key: string }
  | {
      type: "item";
      key: string;
      label: string;
      icon: ReactNode;
      danger?: boolean;
      action: () => void;
    };

export function BranchContextMenu({
  branch,
  headBranch,
  hasRemotes,
  x,
  y,
  onClose,
  onCheckout,
  onCheckoutRemote,
  onFilterHistory,
  onPull,
  onPush,
  onChangeUpstream,
  onSync,
  onMerge,
  onRebase,
  onCreateBranchFrom,
  onCreateTagOn,
  onRename,
  onCopyName,
  onDelete,
  onForceDelete,
}: BranchContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: Math.max(8, Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 1024) - 252)),
    top: Math.max(8, Math.min(y, (typeof window !== "undefined" ? window.innerHeight : 768) - 340)),
  }));

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const clampedLeft = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
    const clampedTop = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
    setPos({ left: clampedLeft, top: clampedTop });
  }, [x, y, branch.name, branch.isRemote, branch.isHead]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const onResize = () => onClose();

    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [onClose]);

  const headLabel = headBranch ?? "HEAD";
  const canPush = hasRemotes || Boolean(branch.upstream);

  const items: MenuItemEntry[] = branch.isRemote
    ? [
        {
          type: "item",
          key: "checkout-remote",
          label: "Checkout as local branch",
          icon: <Check className="h-3.5 w-3.5 shrink-0" />,
          action: () => onCheckoutRemote(branch),
        },
        {
          type: "item",
          key: "filter-history",
          label: "Filter history to branch",
          icon: <Filter className="h-3.5 w-3.5 shrink-0" />,
          action: () => onFilterHistory(branch),
        },
        { type: "divider", key: "div-1" },
        {
          type: "item",
          key: "merge",
          label: `Merge into ${headLabel}`,
          icon: <GitMerge className="h-3.5 w-3.5 shrink-0" />,
          action: () => onMerge(branch),
        },
        {
          type: "item",
          key: "rebase",
          label: `Rebase ${headLabel} onto ${branch.name}`,
          icon: <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0" />,
          action: () => onRebase(branch),
        },
        {
          type: "item",
          key: "new-branch",
          label: "New branch from here…",
          icon: <GitBranch className="h-3.5 w-3.5 shrink-0" />,
          action: () => onCreateBranchFrom(branch),
        },
        { type: "divider", key: "div-2" },
        {
          type: "item",
          key: "copy",
          label: "Copy branch name",
          icon: <Copy className="h-3.5 w-3.5 shrink-0" />,
          action: () => onCopyName(branch),
        },
      ]
    : [
        ...(!branch.isHead
          ? [
              {
                type: "item" as const,
                key: "checkout",
                label: `Checkout ${branch.name}`,
                icon: <Check className="h-3.5 w-3.5 shrink-0" />,
                action: () => onCheckout(branch),
              },
            ]
          : []),
        {
          type: "item",
          key: "filter-history",
          label: "Filter history to branch",
          icon: <Filter className="h-3.5 w-3.5 shrink-0" />,
          action: () => onFilterHistory(branch),
        },
        ...(branch.isHead || canPush ? [{ type: "divider" as const, key: "div-remote" }] : []),
        ...(branch.isHead
          ? [
              {
                type: "item" as const,
                key: "pull",
                label: "Pull",
                icon: <ArrowDown className="h-3.5 w-3.5 shrink-0" />,
                action: () => onPull(),
              },
            ]
          : []),
        ...(canPush
          ? [
              {
                type: "item" as const,
                key: "push",
                label: branch.upstream ? "Push" : "Publish branch…",
                icon: <ArrowUp className="h-3.5 w-3.5 shrink-0" />,
                action: () => onPush(branch),
              },
            ]
          : []),
        ...(branch.upstream
          ? [
              {
                type: "item" as const,
                key: "upstream",
                label: "Change upstream…",
                icon: <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />,
                action: () => onChangeUpstream(branch),
              },
            ]
          : []),
        ...(branch.isHead && canPush
          ? [
              {
                type: "item" as const,
                key: "sync",
                label: "Sync (Pull & Push)",
                icon: <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />,
                action: () => onSync(),
              },
            ]
          : []),
        { type: "divider", key: "div-ops" },
        ...(!branch.isHead
          ? [
              {
                type: "item" as const,
                key: "merge",
                label: `Merge into ${headLabel}`,
                icon: <GitMerge className="h-3.5 w-3.5 shrink-0" />,
                action: () => onMerge(branch),
              },
              {
                type: "item" as const,
                key: "rebase",
                label: `Rebase ${headLabel} onto ${branch.name}`,
                icon: <GitCommitHorizontal className="h-3.5 w-3.5 shrink-0" />,
                action: () => onRebase(branch),
              },
            ]
          : []),
        {
          type: "item",
          key: "new-branch",
          label: "New branch from here…",
          icon: <GitBranch className="h-3.5 w-3.5 shrink-0" />,
          action: () => onCreateBranchFrom(branch),
        },
        {
          type: "item",
          key: "create-tag",
          label: "Create tag here…",
          icon: <Tag className="h-3.5 w-3.5 shrink-0" />,
          action: () => onCreateTagOn(branch),
        },
        { type: "divider", key: "div-manage" },
        {
          type: "item",
          key: "rename",
          label: "Rename branch…",
          icon: <Pencil className="h-3.5 w-3.5 shrink-0" />,
          action: () => onRename(branch),
        },
        {
          type: "item",
          key: "copy",
          label: "Copy branch name",
          icon: <Copy className="h-3.5 w-3.5 shrink-0" />,
          action: () => onCopyName(branch),
        },
        ...(!branch.isHead
          ? [
              {
                type: "item" as const,
                key: "delete",
                label: "Delete branch",
                icon: <Trash2 className="h-3.5 w-3.5 shrink-0" />,
                danger: true,
                action: () => onDelete(branch),
              },
              {
                type: "item" as const,
                key: "force-delete",
                label: "Force delete branch (-D)",
                icon: <Trash2 className="h-3.5 w-3.5 shrink-0" />,
                danger: true,
                action: () => onForceDelete(branch),
              },
            ]
          : []),
      ];

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Branch actions for ${branch.name}`}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-50 w-60 rounded-[6px] border p-1 shadow-xl select-none"
      style={{
        left: pos.left,
        top: pos.top,
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-strong)",
      }}
    >
      <div
        className="flex items-center justify-between gap-2 border-b px-2.5 py-1.5 text-[11px]"
        style={{ borderColor: "var(--border-hairline)", color: "var(--ink-muted)" }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {branch.isRemote ? (
            <Globe className="h-3 w-3 shrink-0" />
          ) : (
            <GitBranch className="h-3 w-3 shrink-0" />
          )}
          <span className="font-mono-tabular truncate" style={{ color: "var(--ink-primary)" }}>
            {branch.name}
          </span>
        </span>
        {(branch.isHead || branch.isRemote) && (
          <span
            className="shrink-0 rounded px-1 py-0.5 text-[9.5px] font-semibold uppercase"
            style={{
              backgroundColor: branch.isHead ? "var(--accent-subtle)" : "var(--bg-elevated)",
              color: branch.isHead ? "var(--accent-primary)" : "var(--ink-secondary)",
            }}
          >
            {branch.isHead ? "current" : "remote"}
          </span>
        )}
      </div>

      {items.map((entry) =>
        entry.type === "divider" ? (
          <div
            key={entry.key}
            role="separator"
            className="my-1 border-t"
            style={{ borderColor: "var(--border-hairline)" }}
          />
        ) : (
          <button
            key={entry.key}
            type="button"
            role="menuitem"
            onClick={() => {
              entry.action();
              onClose();
            }}
            className="flex w-full items-center gap-2 rounded-[4px] px-2.5 py-1.5 text-left text-xs hover:bg-white/10"
            style={{
              color: entry.danger ? "var(--sem-removed)" : "var(--ink-primary)",
            }}
          >
            <span style={{ color: entry.danger ? "var(--sem-removed)" : "var(--ink-secondary)" }}>
              {entry.icon}
            </span>
            <span className="truncate">{entry.label}</span>
          </button>
        ),
      )}
    </div>
  );
}
