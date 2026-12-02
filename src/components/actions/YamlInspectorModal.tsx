import { FileCode2, Save, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { LocalWorkflowFile, WorkflowTemplate } from "@/types/ipc";

interface YamlInspectorModalProps {
  open: boolean;
  localWorkflow: LocalWorkflowFile | null;
  templates: WorkflowTemplate[];
  onClose: () => void;
  onSave: (fileName: string, content: string) => Promise<LocalWorkflowFile | null>;
}

export function YamlInspectorModal({
  open,
  localWorkflow,
  templates,
  onClose,
  onSave,
}: YamlInspectorModalProps) {
  const [fileName, setFileName] = useState("ci.yml");
  const [yamlText, setYamlText] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (localWorkflow) {
      setFileName(localWorkflow.fileName);
      setYamlText(localWorkflow.rawYaml);
    } else if (templates[0]) {
      setFileName(templates[0].fileName);
      setYamlText(templates[0].content);
    } else {
      setFileName("ci.yml");
      setYamlText("");
    }
  }, [open, localWorkflow, templates]);

  if (!open) return null;

  const handleApplyTemplate = (templateId: string) => {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    if (!localWorkflow) {
      setFileName(tpl.fileName);
    }
    setYamlText(tpl.content);
  };

  const handleSave = async () => {
    if (!fileName.trim()) return;
    setSaving(true);
    const saved = await onSave(fileName.trim(), yamlText);
    setSaving(false);
    if (saved) onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Workflow YAML Inspector"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex h-[82vh] w-full max-w-4xl flex-col rounded-[6px] border shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div
          className="flex shrink-0 items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4" style={{ color: "var(--accent-primary)" }} />
            <h2 className="text-xs font-semibold" style={{ color: "var(--ink-primary)" }}>
              {localWorkflow ? `Edit Workflow: .github/workflows/${localWorkflow.fileName}` : "New Workflow from Template"}
            </h2>
          </div>
          <button type="button" onClick={onClose} style={{ color: "var(--ink-secondary)" }}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Visual Overview: Triggers + Jobs DAG */}
        {localWorkflow && (
          <div
            className="shrink-0 space-y-2 border-b px-4 py-2.5 text-xs"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-hairline)",
            }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                Triggers:
              </span>
              {localWorkflow.triggers.length === 0 ? (
                <span className="text-[11px]" style={{ color: "var(--ink-muted)" }}>
                  none parsed
                </span>
              ) : (
                localWorkflow.triggers.map((trig) => (
                  <span
                    key={trig}
                    className="font-mono-tabular rounded-[3px] border px-1.5 py-0.5 text-[10.5px]"
                    style={{
                      backgroundColor: "var(--accent-subtle)",
                      borderColor: "var(--accent-primary)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    {trig}
                  </span>
                ))
              )}
            </div>

            {localWorkflow.jobs.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                  Jobs DAG:
                </span>
                {localWorkflow.jobs.map((job) => (
                  <div
                    key={job.id}
                    className="rounded-[4px] border px-2 py-1 text-[11px]"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-hairline)",
                    }}
                  >
                    <span className="font-medium" style={{ color: "var(--ink-primary)" }}>
                      {job.name}
                    </span>
                    <span className="ml-1.5 text-[10px]" style={{ color: "var(--ink-muted)" }}>
                      ({job.stepCount} steps)
                    </span>
                    {job.needs.length > 0 && (
                      <div className="font-mono-tabular text-[10px]" style={{ color: "var(--accent-primary)" }}>
                        needs: {job.needs.join(", ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Controls row */}
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs"
          style={{ borderColor: "var(--border-hairline)" }}
        >
          <div className="flex items-center gap-2">
            <label className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
              File:
            </label>
            <input
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              disabled={Boolean(localWorkflow)}
              className="font-mono-tabular rounded-[4px] border px-2 py-1 text-xs outline-none disabled:opacity-70"
              style={{
                backgroundColor: "var(--bg-canvas)",
                borderColor: "var(--border-hairline)",
                color: "var(--ink-primary)",
              }}
            />
          </div>

          {templates.length > 0 && (
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--accent-primary)" }} />
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) handleApplyTemplate(e.target.value);
                }}
                className="rounded-[4px] border px-2 py-1 text-xs outline-none"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-hairline)",
                  color: "var(--ink-primary)",
                }}
              >
                <option value="" disabled>
                  Load starter template…
                </option>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* YAML Editor */}
        <div className="min-h-0 flex-1 p-3">
          <textarea
            value={yamlText}
            onChange={(e) => setYamlText(e.target.value)}
            spellCheck={false}
            className="font-mono-tabular h-full w-full resize-none rounded-[4px] border p-3 text-[12px] leading-5 outline-none"
            style={{
              backgroundColor: "var(--bg-canvas)",
              borderColor: "var(--border-hairline)",
              color: "var(--ink-primary)",
            }}
          />
        </div>

        <div
          className="flex shrink-0 justify-end gap-2 border-t px-4 py-3"
          style={{ borderColor: "var(--border-hairline)" }}
        >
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
            type="button"
            disabled={saving || !fileName.trim()}
            onClick={() => void handleSave()}
            className="flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            style={{ backgroundColor: "var(--accent-primary)" }}
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? "Saving…" : "Save YAML"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
