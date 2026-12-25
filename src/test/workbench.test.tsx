import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ActivityRail } from "@/components/shell/ActivityRail";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { TopCommandBar } from "@/components/shell/TopCommandBar";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import type { RepoSummary } from "@/types/ipc";

const mockRepo: RepoSummary = {
  path: "D:/Projects/demo-app",
  name: "demo-app",
  headBranch: "feat/rail-graph",
  headOid: "a91f3c8e21",
  isDetached: false,
  isBare: false,
  ahead: 2,
  behind: 1,
  changedCount: 4,
  stagedCount: 1,
  unstagedCount: 2,
  untrackedCount: 1,
  conflictedCount: 2,
  inProgressState: "Merge",
  localBranches: [
    {
      name: "feat/rail-graph",
      isHead: true,
      isRemote: false,
      lastCommitTime: null,
      upstream: "origin/feat/rail-graph",
      ahead: 2,
      behind: 1,
      targetOid: "a91f3c8e21",
    },
    {
      name: "main",
      isHead: false,
      isRemote: false,
      lastCommitTime: null,
      upstream: "origin/main",
      ahead: 0,
      behind: 0,
      targetOid: "4b8d010011",
    },
  ],
  remoteBranches: [],
  tags: [],
  stashes: [],
  remotes: [{ name: "origin", url: "https://github.com/org/demo-app.git" }],
  worktrees: [{ name: "demo-app", path: "D:/Projects/demo-app", isMain: true }],
};

describe("Workbench shell components", () => {
  beforeEach(() => {
    useUiStore.setState({
      themeMode: "system",
      activeView: "history",
      sidebarOpen: true,
      logDrawerOpen: false,
      commandPaletteOpen: false,
      repoModalMode: null,
    });
    useRepoStore.setState({
      openTabs: [mockRepo.path],
      activeRepoPath: mockRepo.path,
      summaries: { [mockRepo.path]: mockRepo },
      busyAction: null,
      errorBanner: null,
      commandLogs: [],
    });
  });

  it("renders repo tab, branch pill, and ahead/behind counters in TopCommandBar", () => {
    render(<TopCommandBar />);

    expect(screen.getByText("Railhead")).toBeInTheDocument();
    expect(screen.getByText("demo-app")).toBeInTheDocument();
    expect(screen.getByText("feat/rail-graph")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument(); // Pull behind
    expect(screen.getByText("2")).toBeInTheDocument(); // Push ahead
  });

  it("shows changed and conflict badges in ActivityRail", () => {
    render(<ActivityRail />);

    expect(screen.getByText("4")).toBeInTheDocument(); // Changes badge
    expect(screen.getByText("2")).toBeInTheDocument(); // Merge conflict badge

    fireEvent.click(screen.getByLabelText("Actions"));
    expect(useUiStore.getState().activeView).toBe("actions");
  });

  it("filters and executes actions in CommandPalette", () => {
    useUiStore.setState({ commandPaletteOpen: true });
    render(<CommandPalette />);

    const input = screen.getByPlaceholderText(/Type a command/i);
    fireEvent.change(input, { target: { value: "Releases" } });

    const btn = screen.getByText("Go to Releases & Packages");
    fireEvent.click(btn);

    expect(useUiStore.getState().activeView).toBe("releases");
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);
  });
});
