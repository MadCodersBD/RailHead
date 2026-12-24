import { openUrl } from "@tauri-apps/plugin-opener";
import { X } from "lucide-react";
import { useEffect } from "react";
import { useUpdateStore } from "@/stores/updateStore";

/** A dismissible corner notice; it never blocks the app. */
export function UpdateNotice() {
  const { update, message, check, skip, dismiss } = useUpdateStore();

  useEffect(() => {
    void check();
  }, [check]);

  if (!update && !message) return null;

  return (
    <div
      role="status"
      className="fixed right-3 bottom-10 z-40 w-72 rounded-[6px] border p-3 text-xs shadow-2xl"
      style={{
        backgroundColor: "var(--bg-elevated)",
        borderColor: "var(--border-strong)",
        color: "var(--ink-primary)",
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <p>{update ? `Railhead ${update.version} is available.` : message}</p>
        <button
          type="button"
          aria-label="Dismiss update notice"
          onClick={dismiss}
          className="rounded p-0.5 hover:bg-white/10"
          style={{ color: "var(--ink-secondary)" }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {update && (
        <div className="mt-2.5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={skip}
            className="mr-auto text-[11px] hover:underline"
            style={{ color: "var(--ink-secondary)" }}
          >
            Skip this version
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="rounded-[4px] border px-2.5 py-1"
            style={{ borderColor: "var(--border-hairline)", color: "var(--ink-secondary)" }}
          >
            Later
          </button>
          <button
            type="button"
            onClick={() => void openUrl(update.url).then(dismiss)}
            className="rounded-[4px] px-2.5 py-1 font-medium text-white"
            style={{ backgroundColor: "var(--accent-primary)" }}
          >
            Download
          </button>
        </div>
      )}
    </div>
  );
}
