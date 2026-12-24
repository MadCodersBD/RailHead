import { create } from "zustand";
import { extractErrorMessage, ipc, isTauriRuntime } from "@/lib/ipc";
import type { AvailableUpdate } from "@/types/ipc";

const SKIPPED_STORAGE_KEY = "railhead.skippedUpdate";

function loadSkipped(): string | null {
  try {
    return localStorage.getItem(SKIPPED_STORAGE_KEY);
  } catch {
    return null;
  }
}

interface UpdateState {
  update: AvailableUpdate | null;
  /** Answer to a check the user asked for that found nothing to offer. */
  message: string | null;
  /** A `manual` check reports its outcome; the startup check stays quiet. */
  check: (manual?: boolean) => Promise<void>;
  skip: () => void;
  dismiss: () => void;
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  update: null,
  message: null,

  check: async (manual = false) => {
    if (!isTauriRuntime()) return;
    try {
      const update = await ipc.checkForUpdate();
      if (update && (manual || update.version !== loadSkipped())) {
        set({ update, message: null });
      } else if (manual) {
        set({ update: null, message: "Railhead is up to date." });
      }
    } catch (err) {
      if (manual) set({ message: extractErrorMessage(err) });
    }
  },

  skip: () => {
    const version = get().update?.version;
    try {
      if (version) localStorage.setItem(SKIPPED_STORAGE_KEY, version);
    } catch {
      // ignore storage errors in restricted environments
    }
    set({ update: null });
  },

  dismiss: () => set({ update: null, message: null }),
}));
