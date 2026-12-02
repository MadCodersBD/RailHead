import { useState, type FormEvent } from "react";
import { ipc, isTauriRuntime } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";

interface CommitComposerProps {
  repoPath: string;
  stagedCount: number;
}

const CONVENTIONAL_TYPES = [
  "",
  "feat",
  "fix",
  "docs",
  "refactor",
  "test",
  "chore",
  "ci",
  "perf",
  "build",
];

export function CommitComposer({ repoPath, stagedCount }: CommitComposerProps) {
  const { runRepoMutation } = useGitDataStore();

  const [convType, setConvType] = useState("");
  const [scope, setScope] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [amend, setAmend] = useState(false);
  const [sign, setSign] = useState(false);

  const prefix = convType
    ? `${convType}${scope.trim() ? `(${scope.trim()})` : ""}: `
    : "";
  const fullSubject = `${prefix}${subject}`;
  const subjectLen = fullSubject.length;

  const canCommit = fullSubject.trim().length > 0 && (stagedCount > 0 || amend);

  const handleToggleAmend = async (checked: boolean) => {
    setAmend(checked);
    if (checked && !subject.trim() && isTauriRuntime()) {
      try {
        const lastMsg = await ipc.getLastCommitMessage(repoPath);
        const [firstLine, ...rest] = lastMsg.split("\n");
        setConvType("");
        setScope("");
        setSubject(firstLine ?? "");
        setBody(rest.join("\n").trim());
      } catch {
        // Ignore if unborn repo
      }
    }
  };

  const submitCommit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!canCommit) return;

    const message = body.trim()
      ? `${fullSubject.trim()}\n\n${body.trim()}`
      : fullSubject.trim();

    const ok = await runRepoMutation(
      repoPath,
      amend ? "Amending commit…" : "Creating commit…",
      () => ipc.commitChanges(repoPath, message, amend, sign),
    );
    if (ok) {
      setConvType("");
      setScope("");
      setSubject("");
      setBody("");
      setAmend(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void submitCommit(e)}
      className="shrink-0 space-y-2 border-t p-3"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-hairline)",
      }}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <select
            aria-label="Commit type"
            value={convType}
            onChange={(e) => setConvType(e.target.value)}
            className="rounded-[4px] border px-1.5 py-1 text-[11px]"
            style={{
              backgroundColor: "var(--bg-input)",
              borderColor: "var(--border-hairline)",
              color: "var(--ink-primary)",
            }}
          >
            <option value="">type</option>
            {CONVENTIONAL_TYPES.filter(Boolean).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          {convType && (
            <input
              type="text"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder="scope"
              className="w-20 rounded-[4px] border px-1.5 py-1 text-[11px]"
              style={{
                backgroundColor: "var(--bg-input)",
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            />
          )}
        </div>

        <label className="flex cursor-pointer items-center gap-1 text-[11px]" style={{ color: "var(--ink-secondary)" }}>
          <input
            type="checkbox"
            checked={amend}
            onChange={(e) => void handleToggleAmend(e.target.checked)}
          />
          <span>Amend</span>
        </label>
      </div>

      <div className="relative">
        <input
          type="text"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              void submitCommit();
            }
          }}
          placeholder={prefix ? `${prefix}summary` : "Commit summary…"}
          className="w-full rounded-[4px] border py-1.5 pr-12 pl-2.5 text-xs"
          style={{
            backgroundColor: "var(--bg-input)",
            borderColor: "var(--border-hairline)",
            color: "var(--ink-primary)",
          }}
        />
        <span
          className="font-mono-tabular absolute top-1/2 right-2 -translate-y-1/2 text-[10.5px]"
          style={{
            color: subjectLen > 50 ? "var(--sem-warn)" : "var(--ink-muted)",
          }}
        >
          {subjectLen}/50
        </span>
      </div>

      <textarea
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            void submitCommit();
          }
        }}
        placeholder="Extended commit description (optional)…"
        className="w-full resize-none rounded-[4px] border p-2 text-xs"
        style={{
          backgroundColor: "var(--bg-input)",
          borderColor: "var(--border-hairline)",
          color: "var(--ink-primary)",
        }}
      />

      <div className="flex items-center justify-between pt-0.5">
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px]" style={{ color: "var(--ink-secondary)" }}>
          <input
            type="checkbox"
            checked={sign}
            onChange={(e) => setSign(e.target.checked)}
          />
          <span>GPG sign</span>
        </label>

        <button
          type="submit"
          disabled={!canCommit}
          title="Commit staged changes (Ctrl+Enter)"
          className="rounded-[4px] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-45"
          style={{ backgroundColor: "var(--accent-primary)" }}
        >
          {amend ? "Amend commit" : "Commit"}
        </button>
      </div>
    </form>
  );
}
