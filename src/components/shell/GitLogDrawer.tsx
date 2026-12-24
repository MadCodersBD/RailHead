import { ChevronDown, ChevronUp, ShieldCheck, Terminal, Trash2 } from "lucide-react";
import { useCiStore } from "@/stores/ciStore";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import { useUpdateStore } from "@/stores/updateStore";

export function GitLogDrawer() {
  const { logDrawerOpen, toggleLogDrawer, setShortcutsModalOpen } = useUiStore();
  const { auth, authByProvider, forgeInfoByRepo, setAuthModalOpen } = useCiStore();
  const checkForUpdate = useUpdateStore((state) => state.check);
  const { commandLogs, clearLogs, activeRepoPath, summaries, appInfo, busyAction } =
    useRepoStore();

  const activeRepo = activeRepoPath ? summaries[activeRepoPath] : undefined;
  const activeForge = activeRepoPath ? forgeInfoByRepo[activeRepoPath] : undefined;
  const activeForgeKind =
    activeForge && activeForge.kind !== "unknown" ? activeForge.kind : "gitHub";
  const activeForgeAuth = authByProvider[activeForgeKind] ?? auth;
  const forgeLabel =
    activeForgeKind === "gitLab"
      ? "GitLab"
      : activeForgeKind === "forgejo"
        ? "Forgejo"
        : "GitHub";
  const lastLog = commandLogs[commandLogs.length - 1];

  return (
    <footer
      className="flex shrink-0 flex-col border-t select-none"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      {logDrawerOpen && (
        <div
          className="flex h-48 flex-col border-b"
          style={{
            backgroundColor: "var(--bg-canvas)",
            borderColor: "var(--border-hairline)",
          }}
        >
          <div
            className="flex h-7 shrink-0 items-center justify-between border-b px-3 text-xs"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
              color: "var(--ink-secondary)",
            }}
          >
            <span className="font-medium">Git command log ({commandLogs.length})</span>
            <button
              type="button"
              onClick={() => void clearLogs()}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-white/5"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear</span>
            </button>
          </div>

          <div className="font-mono-tabular flex-1 overflow-y-auto p-2.5 text-[12px] select-text">
            {commandLogs.length === 0 ? (
              <p style={{ color: "var(--ink-muted)" }}>
                No Git CLI commands executed yet in this session.
              </p>
            ) : (
              <div className="space-y-2">
                {commandLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-[4px] border p-2"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-hairline)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ color: "var(--ink-primary)" }}>
                        <span style={{ color: "var(--accent-primary)" }}>$ </span>
                        {entry.command}
                      </span>
                      <span
                        className="text-[11px]"
                        style={{
                          color:
                            entry.status === "error"
                              ? "var(--sem-removed)"
                              : entry.status === "running"
                                ? "var(--accent-primary)"
                                : "var(--sem-added)",
                        }}
                      >
                        {entry.status === "running"
                          ? "running…"
                          : `${entry.status} (${entry.durationMs}ms)`}
                      </span>
                    </div>

                    {entry.stdoutLines.length > 0 && (
                      <pre
                        className="mt-1 whitespace-pre-wrap text-[11.5px]"
                        style={{ color: "var(--ink-secondary)" }}
                      >
                        {entry.stdoutLines.join("\n")}
                      </pre>
                    )}

                    {entry.stderrLines.length > 0 && (
                      <pre
                        className="mt-1 whitespace-pre-wrap text-[11.5px]"
                        style={{
                          color:
                            entry.status === "error"
                              ? "var(--sem-removed)"
                              : "var(--ink-secondary)",
                        }}
                      >
                        {entry.stderrLines.join("\n")}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 28px Status bar */}
      <div
        className="flex h-7 items-center justify-between px-3 text-[11.5px]"
        style={{ color: "var(--ink-secondary)" }}
      >
        <button
          type="button"
          onClick={toggleLogDrawer}
          title="Toggle Git command log (Ctrl+`)"
          className="flex min-w-0 items-center gap-2 hover:text-white"
        >
          <Terminal className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent-primary)" }} />
          {busyAction ? (
            <span style={{ color: "var(--ink-primary)" }}>{busyAction}</span>
          ) : lastLog ? (
            <span className="font-mono-tabular truncate">
              {lastLog.command}{" "}
              <span style={{ color: "var(--ink-muted)" }}>
                ({lastLog.status === "running" ? "running…" : `${lastLog.durationMs}ms`})
              </span>
            </span>
          ) : (
            <span>Ready — toggle command log</span>
          )}
          {logDrawerOpen ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 shrink-0" />
          )}
        </button>

        <div className="flex shrink-0 items-center gap-3">
          {activeRepo && (
            <span className="font-mono-tabular">
              {activeRepo.changedCount === 0
                ? "Working tree clean"
                : `${activeRepo.changedCount} changed (${activeRepo.stagedCount} staged)`}
            </span>
          )}
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            title={`Configure ${forgeLabel} authentication (OS Keyring)`}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-white/5"
            style={{
              color: activeForgeAuth.connected ? "var(--sem-added)" : "var(--ink-secondary)",
            }}
          >
            <ShieldCheck className="h-3 w-3" />
            <span>
              {activeForgeAuth.connected
                ? `${forgeLabel}: @${activeForgeAuth.username ?? "connected"}`
                : `${forgeLabel}: Sign in`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(true)}
            title="Keyboard shortcuts (?)"
            className="font-mono-tabular rounded px-1.5 py-0.5 hover:bg-white/5"
            style={{ color: "var(--ink-muted)" }}
          >
            ?
          </button>
          {appInfo && (
            <button
              type="button"
              onClick={() => void checkForUpdate(true)}
              title="Check for updates"
              className="font-mono-tabular rounded px-1.5 py-0.5 hover:bg-white/5"
              style={{ color: "var(--ink-muted)" }}
            >
              v{appInfo.version}
            </button>
          )}
          {appInfo && (
            <span className="font-mono-tabular hidden sm:inline" style={{ color: "var(--ink-muted)" }}>
              {appInfo.gitVersion}
            </span>
          )}
        </div>
      </div>
    </footer>
  );
}
