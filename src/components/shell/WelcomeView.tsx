import { FolderGit2, FolderPlus, GitFork } from "lucide-react";
import { pickDirectory } from "@/lib/ipc";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";

export function WelcomeView() {
  const { recentRepos, openRepo } = useRepoStore();
  const { setRepoModalMode } = useUiStore();

  const handleQuickOpen = async () => {
    const dir = await pickDirectory("Open Git repository");
    if (dir) {
      await openRepo(dir);
    } else {
      setRepoModalMode("open");
    }
  };

  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="w-full max-w-lg space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-[18px] font-semibold tracking-tight" style={{ color: "var(--ink-primary)" }}>
            Open a repository
          </h1>
          <p className="text-[13px]" style={{ color: "var(--ink-secondary)" }}>
            Inspect commit lanes, stage hunks cleanly, resolve 3-way merge conflicts, and manage CI/CD workflows and releases.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => void handleQuickOpen()}
            className="flex flex-col items-start gap-2 rounded-[6px] border p-3.5 text-left transition-colors hover:bg-white/5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <FolderGit2 className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
            <div>
              <div className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
                Open repository
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                Browse an existing local repo
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setRepoModalMode("clone")}
            className="flex flex-col items-start gap-2 rounded-[6px] border p-3.5 text-left transition-colors hover:bg-white/5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <GitFork className="h-4 w-4" style={{ color: "var(--sem-added)" }} />
            <div>
              <div className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
                Clone remote
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                Clone via HTTPS or SSH
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setRepoModalMode("init")}
            className="flex flex-col items-start gap-2 rounded-[6px] border p-3.5 text-left transition-colors hover:bg-white/5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <FolderPlus className="h-4 w-4" style={{ color: "var(--sem-warn)" }} />
            <div>
              <div className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
                Initialize repo
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: "var(--ink-muted)" }}>
                Create a new Git repository
              </div>
            </div>
          </button>
        </div>

        {recentRepos.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-xs font-medium" style={{ color: "var(--ink-secondary)" }}>
              Recent repositories
            </h2>
            <div
              className="divide-y rounded-[6px] border"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-hairline)",
              }}
            >
              {recentRepos.map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => void openRepo(item.path)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-white/5"
                  style={{ borderColor: "var(--border-hairline)" }}
                >
                  <span className="text-xs font-medium" style={{ color: "var(--ink-primary)" }}>
                    {item.name}
                  </span>
                  <span
                    className="font-mono-tabular ml-4 truncate text-[11px]"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    {item.path}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
