import { Check, Copy, ExternalLink, KeyRound, LogOut, ShieldCheck, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState, type FormEvent } from "react";
import { extractErrorMessage, ipc, isTauriRuntime } from "@/lib/ipc";
import { useCiStore } from "@/stores/ciStore";
import type { DeviceFlowStart, ForgeKind } from "@/types/ipc";

const PROVIDERS: Array<{
  kind: ForgeKind;
  label: string;
  defaultHost: string;
  tokenPlaceholder: string;
  scopesHint: string;
}> = [
  {
    kind: "gitHub",
    label: "GitHub",
    defaultHost: "github.com",
    tokenPlaceholder: "ghp_... or github_pat_...",
    scopesHint: "repo, workflow, read:packages",
  },
  {
    kind: "gitLab",
    label: "GitLab",
    defaultHost: "gitlab.com",
    tokenPlaceholder: "glpat-...",
    scopesHint: "api, read_repository, write_repository",
  },
  {
    kind: "forgejo",
    label: "Gitea / Forgejo",
    defaultHost: "codeberg.org",
    tokenPlaceholder: "token...",
    scopesHint: "read:repository, write:repository, read:package",
  },
];

export function ForgeAuthModal() {
  const {
    auth,
    authByProvider,
    authModalOpen,
    loadingAuth,
    actionError,
    setAuthModalOpen,
    saveProviderPat,
    logoutProvider,
    loadAuthStatus,
    clearActionError,
  } = useCiStore();

  const [provider, setProvider] = useState<ForgeKind>("gitHub");
  const [tab, setTab] = useState<"pat" | "device">("pat");
  const [hostInput, setHostInput] = useState("github.com");
  const [patInput, setPatInput] = useState("");
  const [clientId, setClientId] = useState("");
  const [deviceStart, setDeviceStart] = useState<DeviceFlowStart | null>(null);
  const [pollStatus, setPollStatus] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const providerMeta = PROVIDERS.find((p) => p.kind === provider) ?? PROVIDERS[0];
  const providerAuth =
    authByProvider[provider] ?? (provider === "gitHub" ? auth : undefined);

  useEffect(() => {
    if (!authModalOpen) {
      setDeviceStart(null);
      setPollStatus(null);
      setLocalError(null);
      setCopiedCode(false);
    }
  }, [authModalOpen]);

  useEffect(() => {
    setHostInput(providerAuth?.host || providerMeta.defaultHost);
    if (provider !== "gitHub" && tab === "device") {
      setTab("pat");
    }
    setLocalError(null);
    clearActionError();
  }, [provider]);

  useEffect(() => {
    if (!authModalOpen || !deviceStart || !isTauriRuntime()) return;

    let cancelled = false;
    let delayMs = Math.max(deviceStart.interval || 5, 3) * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await ipc.forgePollDeviceFlow(
          clientId.trim() || null,
          deviceStart.deviceCode,
        );
        if (cancelled) return;
        if (res.status === "authorized") {
          setPollStatus("authorized");
          await loadAuthStatus();
          setAuthModalOpen(false);
          return;
        }
        if (res.status === "slow_down" && res.interval) {
          delayMs = res.interval * 1000;
          setPollStatus("waiting (slowed down)");
        } else if (res.status === "expired") {
          setPollStatus("expired — start device flow again");
          return;
        } else if (res.status === "denied") {
          setPollStatus("authorization denied");
          return;
        } else {
          setPollStatus("waiting for authorization in browser…");
        }
      } catch (err) {
        if (!cancelled) {
          setLocalError(extractErrorMessage(err));
          return;
        }
      }
      if (!cancelled) {
        timer = setTimeout(() => void poll(), delayMs);
      }
    };

    timer = setTimeout(() => void poll(), delayMs);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [authModalOpen, clientId, deviceStart, loadAuthStatus, setAuthModalOpen]);

  if (!authModalOpen) return null;

  const handleClose = () => {
    clearActionError();
    setAuthModalOpen(false);
  };

  const handlePatSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const trimmed = patInput.trim();
    if (!trimmed) {
      setLocalError(`Enter a ${providerMeta.label} Personal Access Token.`);
      return;
    }
    const ok = await saveProviderPat(
      provider,
      provider === "gitHub" ? null : hostInput.trim() || providerMeta.defaultHost,
      trimmed,
    );
    if (ok) {
      setPatInput("");
    }
  };

  const handleStartDeviceFlow = async () => {
    setLocalError(null);
    clearActionError();
    try {
      const start = await ipc.forgeStartDeviceFlow(clientId.trim() || null);
      setDeviceStart(start);
      setPollStatus("waiting for authorization in browser…");
    } catch (err) {
      setLocalError(extractErrorMessage(err));
    }
  };

  const handleCopyCode = async () => {
    if (!deviceStart) return;
    try {
      await navigator.clipboard.writeText(deviceStart.userCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const handleOpenVerification = async () => {
    if (!deviceStart) return;
    try {
      if (isTauriRuntime()) {
        await openUrl(deviceStart.verificationUri);
      } else {
        window.open(deviceStart.verificationUri, "_blank", "noopener");
      }
    } catch {
      // ignore opener failures
    }
  };

  const displayedError = localError || actionError;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connect Forge Account"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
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
            <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
            <h2 className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              Forge Authentication (OS Keyring)
            </h2>
          </div>
          <button type="button" onClick={handleClose} style={{ color: "var(--ink-secondary)" }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {/* Forge Provider Selector */}
          <div
            className="flex gap-1 rounded-[4px] border p-1 text-xs"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-hairline)",
            }}
          >
            {PROVIDERS.map((p) => {
              const isSelected = p.kind === provider;
              const isConn = authByProvider[p.kind]?.connected ?? false;
              return (
                <button
                  key={p.kind}
                  type="button"
                  onClick={() => setProvider(p.kind)}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-[3px] px-2.5 py-1.5 font-medium transition-colors"
                  style={{
                    backgroundColor: isSelected ? "var(--bg-elevated)" : "transparent",
                    color: isSelected ? "var(--ink-primary)" : "var(--ink-secondary)",
                  }}
                >
                  <span>{p.label}</span>
                  {isConn && (
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: "var(--sem-added)" }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {providerAuth?.connected && (
            <div
              className="flex items-center justify-between rounded-[4px] border px-3 py-2 text-xs"
              style={{
                backgroundColor: "var(--sem-added-subtle)",
                borderColor: "var(--sem-added)",
              }}
            >
              <div>
                <div className="font-semibold" style={{ color: "var(--ink-primary)" }}>
                  Connected to {providerMeta.label} as @{providerAuth.username ?? "authenticated"}
                </div>
                {providerAuth.scopes.length > 0 && (
                  <div className="mt-0.5 text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                    Scopes: {providerAuth.scopes.join(", ")}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => void logoutProvider(provider)}
                className="flex items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] hover:bg-black/15"
                style={{
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-primary)",
                }}
              >
                <LogOut className="h-3 w-3" />
                <span>Disconnect</span>
              </button>
            </div>
          )}

          {/* Auth mode tabs (Device Flow supported on GitHub) */}
          {provider === "gitHub" && (
            <div
              className="flex gap-1 rounded-[4px] border p-1 text-xs"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-hairline)",
              }}
            >
              <button
                type="button"
                onClick={() => setTab("pat")}
                className="flex-1 rounded-[3px] px-2.5 py-1.5 font-medium transition-colors"
                style={{
                  backgroundColor: tab === "pat" ? "var(--bg-elevated)" : "transparent",
                  color: tab === "pat" ? "var(--ink-primary)" : "var(--ink-secondary)",
                }}
              >
                Personal Access Token
              </button>
              <button
                type="button"
                onClick={() => setTab("device")}
                className="flex-1 rounded-[3px] px-2.5 py-1.5 font-medium transition-colors"
                style={{
                  backgroundColor: tab === "device" ? "var(--bg-elevated)" : "transparent",
                  color: tab === "device" ? "var(--ink-primary)" : "var(--ink-secondary)",
                }}
              >
                OAuth Device Flow
              </button>
            </div>
          )}

          {displayedError && (
            <div
              className="rounded-[4px] border px-3 py-2 text-xs"
              style={{
                backgroundColor: "var(--sem-removed-subtle)",
                borderColor: "var(--sem-removed)",
                color: "var(--ink-primary)",
              }}
            >
              {displayedError}
            </div>
          )}

          {tab === "pat" || provider !== "gitHub" ? (
            <form onSubmit={(e) => void handlePatSubmit(e)} className="space-y-3">
              {provider !== "gitHub" && (
                <div className="space-y-1">
                  <label
                    htmlFor="forge-host-input"
                    className="block text-[11px] font-medium"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    Instance Host (for self-hosted {providerMeta.label})
                  </label>
                  <input
                    id="forge-host-input"
                    type="text"
                    value={hostInput}
                    onChange={(e) => setHostInput(e.target.value)}
                    placeholder={providerMeta.defaultHost}
                    className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                    style={{
                      backgroundColor: "var(--bg-canvas)",
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-primary)",
                    }}
                  />
                </div>
              )}

              <div className="space-y-1">
                <label
                  htmlFor="forge-pat-input"
                  className="block text-[11px] font-medium"
                  style={{ color: "var(--ink-secondary)" }}
                >
                  {providerMeta.label} Personal Access Token (stored in OS Keyring)
                </label>
                <input
                  id="forge-pat-input"
                  type="password"
                  value={patInput}
                  onChange={(e) => setPatInput(e.target.value)}
                  placeholder={providerMeta.tokenPlaceholder}
                  autoFocus
                  className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>

              <p className="text-[11px] leading-relaxed" style={{ color: "var(--ink-muted)" }}>
                Recommended scopes: <code className="font-mono-tabular">{providerMeta.scopesHint}</code>.
              </p>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-[4px] border px-3 py-1.5 text-xs"
                  style={{
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-secondary)",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loadingAuth}
                  className="flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                  style={{ backgroundColor: "var(--accent-primary)" }}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{loadingAuth ? "Verifying…" : "Verify & Save Token"}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium" style={{ color: "var(--ink-secondary)" }}>
                  GitHub OAuth App Client ID (optional if <code className="font-mono-tabular">RAILHEAD_GITHUB_CLIENT_ID</code> is set)
                </label>
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="Ov23li..."
                  className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                    color: "var(--ink-primary)",
                  }}
                />
              </div>

              {!deviceStart ? (
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="rounded-[4px] border px-3 py-1.5 text-xs"
                    style={{
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-secondary)",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStartDeviceFlow()}
                    className="rounded-[4px] px-3 py-1.5 text-xs font-medium text-white"
                    style={{ backgroundColor: "var(--accent-primary)" }}
                  >
                    Start Device Flow
                  </button>
                </div>
              ) : (
                <div
                  className="space-y-3 rounded-[4px] border p-3"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-hairline)",
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                      One-time verification code:
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      className="flex items-center gap-1 rounded border px-2 py-0.5 text-[11px]"
                      style={{
                        borderColor: "var(--border-hairline)",
                        color: "var(--ink-primary)",
                      }}
                    >
                      {copiedCode ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedCode ? "Copied" : "Copy"}</span>
                    </button>
                  </div>

                  <div
                    className="font-mono-tabular py-1 text-center text-lg font-bold tracking-widest"
                    style={{ color: "var(--accent-primary)" }}
                  >
                    {deviceStart.userCode}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                      {pollStatus ?? "Waiting…"}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleOpenVerification()}
                      className="flex items-center gap-1 rounded-[4px] px-2.5 py-1 text-xs font-medium text-white"
                      style={{ backgroundColor: "var(--accent-primary)" }}
                    >
                      <span>Open GitHub</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
