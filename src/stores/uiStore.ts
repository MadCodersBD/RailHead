import { create } from "zustand";
import type { ActiveModal, RepoModalMode, ThemeMode, ViewId } from "@/types/ipc";

const THEME_STORAGE_KEY = "railhead.themeMode";

function loadInitialThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "system" || saved === "dark" || saved === "light") {
      return saved;
    }
  } catch {
    // ignore storage errors in restricted environments
  }
  return "system";
}

export function resolveEffectiveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode === "dark" || mode === "light") return mode;
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return "dark";
}

export function applyThemeToDocument(mode: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = resolveEffectiveTheme(mode);
}

interface UiState {
  themeMode: ThemeMode;
  activeView: ViewId;
  sidebarOpen: boolean;
  logDrawerOpen: boolean;
  commandPaletteOpen: boolean;
  shortcutsModalOpen: boolean;
  repoModalMode: RepoModalMode;
  activeModal: ActiveModal;
  setThemeMode: (mode: ThemeMode) => void;
  cycleThemeMode: () => void;
  setActiveView: (view: ViewId) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleLogDrawer: () => void;
  setLogDrawerOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  toggleCommandPalette: () => void;
  setShortcutsModalOpen: (open: boolean) => void;
  toggleShortcutsModal: () => void;
  setRepoModalMode: (mode: RepoModalMode) => void;
  setActiveModal: (modal: ActiveModal) => void;
}

export const useUiStore = create<UiState>((set, get) => ({
  themeMode: loadInitialThemeMode(),
  activeView: "history",
  sidebarOpen: true,
  logDrawerOpen: false,
  commandPaletteOpen: false,
  shortcutsModalOpen: false,
  repoModalMode: null,
  activeModal: null,

  setThemeMode: (mode) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    applyThemeToDocument(mode);
    set({ themeMode: mode });
  },

  cycleThemeMode: () => {
    const order: ThemeMode[] = ["system", "dark", "light"];
    const next = order[(order.indexOf(get().themeMode) + 1) % order.length];
    get().setThemeMode(next);
  },

  setActiveView: (activeView) => set({ activeView }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleLogDrawer: () => set((s) => ({ logDrawerOpen: !s.logDrawerOpen })),
  setLogDrawerOpen: (logDrawerOpen) => set({ logDrawerOpen }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  toggleCommandPalette: () => set((s) => ({ commandPaletteOpen: !s.commandPaletteOpen })),
  setShortcutsModalOpen: (shortcutsModalOpen) => set({ shortcutsModalOpen }),
  toggleShortcutsModal: () => set((s) => ({ shortcutsModalOpen: !s.shortcutsModalOpen })),
  setRepoModalMode: (repoModalMode) => set({ repoModalMode }),
  setActiveModal: (activeModal) => set({ activeModal }),
}));
