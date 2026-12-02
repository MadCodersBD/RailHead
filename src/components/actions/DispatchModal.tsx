import { Play, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { LocalWorkflowFile, RepoSummary, WorkflowSummary } from "@/types/ipc";

interface DispatchModalProps {
  open: boolean;
  repo: RepoSummary;
  remoteWorkflows: WorkflowSummary[];
  localWorkflows: LocalWorkflowFile[];
  initialWorkflowPath?: string | null;
  onClose: () => void;
  onSubmit: (
    workflowId: string,
    gitRef: string,
    inputs: Record<string, string>,
  ) => Promise<boolean>;
}

export function DispatchModal({
  open,
  repo,
  remoteWorkflows,
  localWorkflows,
  initialWorkflowPath,
  onClose,
  onSubmit,
}: DispatchModalProps) {
  const dispatchableLocal = localWorkflows.filter((w) => w.hasWorkflowDispatch);
  const workflowOptions =
    dispatchableLocal.length > 0
      ? dispatchableLocal.map((w) => ({
          id: w.fileName,
          label: `${w.name} (${w.fileName})`,
          local: w,
        }))
      : remoteWorkflows.map((w) => ({
          id: String(w.id),
          label: `${w.name} (${w.path})`,
          local: localWorkflows.find((l) => w.path.endsWith(l.fileName)) ?? null,
        }));

  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>("");
  const [gitRef, setGitRef] = useState<string>(repo.headBranch || "main");
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const selectedEntry =
    workflowOptions.find((w) => w.id === selectedWorkflowId) ?? workflowOptions[0] ?? null;

  useEffect(() => {
    if (!open) return;
    setGitRef(repo.headBranch || repo.localBranches[0]?.name || "main");
    const matched = initialWorkflowPath
      ? workflowOptions.find(
          (w) =>
            w.id === initialWorkflowPath ||
            initialWorkflowPath.endsWith(w.id) ||
            w.local?.fileName === initialWorkflowPath,
        )
      : undefined;
    const initial = matched ?? workflowOptions[0];
    setSelectedWorkflowId(initial?.id ?? "");
  }, [open, initialWorkflowPath, repo.headBranch]);

  useEffect(() => {
    if (!selectedEntry?.local) {
      setInputs({});
      return;
    }
    const defaults: Record<string, string> = {};
    for (const inp of selectedEntry.local.dispatchInputs) {
      if (inp.defaultValue !== null && inp.defaultValue !== undefined) {
        defaults[inp.name] = inp.defaultValue;
      } else if (inp.inputType === "boolean") {
        defaults[inp.name] = "false";
      } else if (inp.inputType === "choice" && inp.options.length > 0) {
        defaults[inp.name] = inp.options[0];
      } else {
        defaults[inp.name] = "";
      }
    }
    setInputs(defaults);
  }, [selectedEntry?.id]);

  if (!open) return null;

  const refChoices = Array.from(
    new Set([
      ...(repo.headBranch ? [repo.headBranch] : []),
      ...repo.localBranches.map((b) => b.name),
      ...repo.tags.map((t) => t.name),
    ]),
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    setSubmitting(true);
    const ok = await onSubmit(selectedEntry.id, gitRef.trim() || "main", inputs);
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Run workflow"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <h2 className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
            Run workflow{selectedEntry ? `: ${selectedEntry.local?.fileName ?? selectedEntry.id}` : ""}
          </h2>
          <button type="button" onClick={onClose} style={{ color: "var(--ink-secondary)" }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 p-4 text-xs">
          <div className="space-y-1">
            <label
              htmlFor="dispatch-workflow-select"
              className="block text-[11px] font-medium"
              style={{ color: "var(--ink-secondary)" }}
            >
              Workflow
            </label>
            <select
              id="dispatch-workflow-select"
              value={selectedEntry?.id ?? ""}
              onChange={(e) => setSelectedWorkflowId(e.target.value)}
              className="w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            >
              {workflowOptions.length === 0 ? (
                <option value="">No workflow_dispatch workflows found</option>
              ) : (
                workflowOptions.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    {wf.label}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="dispatch-ref-select"
              className="block text-[11px] font-medium"
              style={{ color: "var(--ink-secondary)" }}
            >
              Branch / Tag
            </label>
            {refChoices.length > 0 ? (
              <select
                id="dispatch-ref-select"
                value={gitRef}
                onChange={(e) => setGitRef(e.target.value)}
                className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-primary)",
                }}
              >
                {refChoices.map((refName) => (
                  <option key={refName} value={refName}>
                    {refName}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="dispatch-ref-select"
                type="text"
                value={gitRef}
                onChange={(e) => setGitRef(e.target.value)}
                className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-primary)",
                }}
              />
            )}
          </div>

          {selectedEntry?.local?.dispatchInputs.map((inp) => {
            const val = inputs[inp.name] ?? "";
            const inputId = `dispatch-input-${inp.name}`;

            return (
              <div key={inp.name} className="space-y-1">
                {inp.inputType === "boolean" ? (
                  <label
                    htmlFor={inputId}
                    className="flex cursor-pointer items-center gap-2 text-xs"
                    style={{ color: "var(--ink-primary)" }}
                  >
                    <input
                      id={inputId}
                      type="checkbox"
                      checked={val === "true"}
                      onChange={(e) =>
                        setInputs((prev) => ({
                          ...prev,
                          [inp.name]: e.target.checked ? "true" : "false",
                        }))
                      }
                    />
                    <span className="font-mono-tabular font-medium">{inp.name}</span>
                    {inp.description && (
                      <span style={{ color: "var(--ink-secondary)" }}>— {inp.description}</span>
                    )}
                  </label>
                ) : (
                  <>
                    <label
                      htmlFor={inputId}
                      className="flex items-center gap-1.5 text-[11px] font-medium"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      <span className="font-mono-tabular" style={{ color: "var(--ink-primary)" }}>
                        {inp.name}
                      </span>
                      {inp.required && <span style={{ color: "var(--sem-removed)" }}>*</span>}
                      {inp.description && (
                        <span className="truncate font-normal">— {inp.description}</span>
                      )}
                    </label>

                    {inp.inputType === "choice" ? (
                      <select
                        id={inputId}
                        value={val}
                        onChange={(e) =>
                          setInputs((prev) => ({ ...prev, [inp.name]: e.target.value }))
                        }
                        className="w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-hairline)",
                          color: "var(--ink-primary)",
                        }}
                      >
                        {inp.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={inputId}
                        type={inp.inputType === "number" ? "number" : "text"}
                        required={inp.required}
                        value={val}
                        onChange={(e) =>
                          setInputs((prev) => ({ ...prev, [inp.name]: e.target.value }))
                        }
                        className="font-mono-tabular w-full rounded-[4px] border px-2.5 py-1.5 text-xs outline-none"
                        style={{
                          backgroundColor: "var(--bg-canvas)",
                          borderColor: "var(--border-hairline)",
                          color: "var(--ink-primary)",
                        }}
                      />
                    )}
                  </>
                )}
              </div>
            );
          })}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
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
              disabled={!selectedEntry || submitting}
              className="flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: "var(--accent-primary)" }}
            >
              <Play className="h-3.5 w-3.5" />
              <span>{submitting ? "Dispatching…" : "Run workflow"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
