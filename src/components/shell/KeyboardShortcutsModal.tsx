import { Keyboard, X } from "lucide-react";

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  group: string;
  items: Array<{ keys: string; description: string }>;
}> = [
  {
    group: "Global Navigation",
    items: [
      { keys: "Ctrl + K", description: "Open Command Palette" },
      { keys: "Ctrl + 1 .. 5", description: "Jump to History / Changes / Actions / Releases / Merge" },
      { keys: "Ctrl + `", description: "Toggle bottom Git Command Log drawer" },
      { keys: "?", description: "Show this keyboard shortcuts reference" },
    ],
  },
  {
    group: "Git & Remotes",
    items: [
      { keys: "Ctrl + Shift + F", description: "Fetch all remotes" },
      { keys: "Ctrl + Shift + P", description: "Push current branch" },
      { keys: "Ctrl + Enter", description: "Commit staged changes (in Commit Composer)" },
    ],
  },
  {
    group: "History, Changes & Merge",
    items: [
      { keys: "J / K", description: "Navigate next / previous commit, file, or conflict hunk" },
      { keys: "Space", description: "Stage / unstage selected file in Changes view" },
      { keys: "Alt + 1 / 2 / 3", description: "Accept Ours / Theirs / Both in Merge view" },
    ],
  },
];

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
            <h2 className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              Railhead Keyboard Shortcuts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            style={{ color: "var(--ink-secondary)" }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4 text-xs">
          {SHORTCUT_GROUPS.map((section) => (
            <div key={section.group} className="space-y-1.5">
              <div
                className="text-[11px] font-semibold uppercase tracking-wide"
                style={{ color: "var(--ink-muted)" }}
              >
                {section.group}
              </div>
              <div
                className="divide-y rounded-[4px] border"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-hairline)",
                }}
              >
                {section.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-3 px-3 py-1.5"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    <span style={{ color: "var(--ink-primary)" }}>{item.description}</span>
                    <kbd
                      className="font-mono-tabular shrink-0 rounded-[3px] border px-1.5 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        borderColor: "var(--border-hairline)",
                        color: "var(--accent-primary)",
                      }}
                    >
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
