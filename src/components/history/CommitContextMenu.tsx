import { useEffect } from "react";
import type { GraphCommitRow } from "@/types/ipc";

interface CommitContextMenuProps {
  commit: GraphCommitRow;
  x: number;
  y: number;
  onClose: () => void;
  onCheckout: (oid: string) => void;
  onCreateBranch: (oid: string) => void;
  onCreateTag: (oid: string) => void;
  onCherryPick: (oid: string) => void;
  onRevert: (oid: string) => void;
  onReset: (commit: GraphCommitRow) => void;
  onInteractiveRebase: (commit: GraphCommitRow) => void;
}

export function CommitContextMenu({
  commit,
  x,
  y,
  onClose,
  onCheckout,
  onCreateBranch,
  onCreateTag,
  onCherryPick,
  onRevert,
  onReset,
  onInteractiveRebase,
}: CommitContextMenuProps) {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const items: Array<{ label: string; danger?: boolean; action: () => void }> = [
    { label: `Checkout ${commit.shortOid}`, action: () => onCheckout(commit.oid) },
    { label: "Create branch here…", action: () => onCreateBranch(commit.oid) },
    { label: "Create tag here…", action: () => onCreateTag(commit.oid) },
    { label: "Cherry-pick commit", action: () => onCherryPick(commit.oid) },
    { label: "Revert commit", action: () => onRevert(commit.oid) },
    { label: "Interactive rebase from here…", action: () => onInteractiveRebase(commit) },
    { label: "Reset current branch to here…", danger: true, action: () => onReset(commit) },
    {
      label: "Copy full SHA",
      action: () => {
        void navigator.clipboard?.writeText(commit.oid);
      },
    },
  ];

  return (
    <div
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-50 w-56 rounded-[6px] border p-1 shadow-xl select-none"
      style={{
        left: Math.min(x, window.innerWidth - 235),
        top: Math.min(y, window.innerHeight - 270),
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-strong)",
      }}
    >
      <div
        className="font-mono-tabular border-b px-2.5 py-1 text-[11px]"
        style={{ borderColor: "var(--border-hairline)", color: "var(--ink-muted)" }}
      >
        {commit.shortOid} — {commit.summary}
      </div>
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          onClick={() => {
            item.action();
            onClose();
          }}
          className="flex w-full items-center rounded-[4px] px-2.5 py-1.5 text-left text-xs hover:bg-white/10"
          style={{
            color: item.danger ? "var(--sem-removed)" : "var(--ink-primary)",
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
