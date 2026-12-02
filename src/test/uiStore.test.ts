import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "@/stores/uiStore";

describe("uiStore", () => {
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({
      themeMode: "system",
      activeView: "history",
      sidebarOpen: true,
      logDrawerOpen: false,
      commandPaletteOpen: false,
      repoModalMode: null,
    });
  });

  it("cycles themeMode through system -> dark -> light", () => {
    expect(useUiStore.getState().themeMode).toBe("system");

    useUiStore.getState().cycleThemeMode();
    expect(useUiStore.getState().themeMode).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    useUiStore.getState().cycleThemeMode();
    expect(useUiStore.getState().themeMode).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");

    useUiStore.getState().cycleThemeMode();
    expect(useUiStore.getState().themeMode).toBe("system");
  });

  it("switches active views and toggles drawers", () => {
    useUiStore.getState().setActiveView("changes");
    expect(useUiStore.getState().activeView).toBe("changes");

    useUiStore.getState().toggleLogDrawer();
    expect(useUiStore.getState().logDrawerOpen).toBe(true);

    useUiStore.getState().toggleSidebar();
    expect(useUiStore.getState().sidebarOpen).toBe(false);
  });
});
