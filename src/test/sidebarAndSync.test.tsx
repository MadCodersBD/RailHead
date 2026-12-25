import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FilterBar } from "@/components/history/FilterBar";
import { UpdateNotice } from "@/components/shell/UpdateNotice";
import { useUpdateStore } from "@/stores/updateStore";
import { ConflictBanner } from "@/components/merge/ConflictBanner";
import { ModalHost } from "@/components/modals/ModalHost";
import { RepoSidebar } from "@/components/shell/RepoSidebar";
import { TopCommandBar } from "@/components/shell/TopCommandBar";
import { ipc } from "@/lib/ipc";
import { useGitDataStore } from "@/stores/gitDataStore";
import { useMergeStore } from "@/stores/mergeStore";
import { useRepoStore } from "@/stores/repoStore";
import { useUiStore } from "@/stores/uiStore";
import type { ConflictState, RepoSummary } from "@/types/ipc";

const REPO_PATH = "D:/Projects/demo-app";

const baseSummary: RepoSummary = {
  path: REPO_PATH,
  name: "demo-app",
  headBranch: "main",
  headOid: "1111111111111111111111111111111111111111",
  isDetached: false,
  isBare: false,
  ahead: 1,
  behind: 1,
  changedCount: 0,
  stagedCount: 0,
  unstagedCount: 0,
  untrackedCount: 0,
  conflictedCount: 0,
  inProgressState: null,
  localBranches: [
    {
      name: "main",
      isHead: true,
      isRemote: false,
      lastCommitTime: null,
      upstream: "origin/main",
      ahead: 1,
      behind: 1,
      targetOid: "1111111111111111111111111111111111111111",
    },
    {
      name: "feat/search-ui",
      isHead: false,
      isRemote: false,
      lastCommitTime: null,
      upstream: null,
      ahead: 0,
      behind: 0,
      targetOid: "2222222222222222222222222222222222222222",
    },
  ],
  remoteBranches: Array.from({ length: 14 }, (_, i) => ({
    name: i === 0 ? "origin/main" : i === 1 ? "origin/release-2.0" : `origin/topic-${i}`,
    isHead: false,
    isRemote: true,
    lastCommitTime: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    targetOid: "3333333333333333333333333333333333333333",
  })),
  tags: Array.from({ length: 10 }, (_, i) => ({
    name: i === 0 ? "v1.0.0-alpha" : `v0.${i}.0`,
    targetOid: "4444444444444444444444444444444444444444",
    message: i === 0 ? "First alpha release" : null,
  })),
  stashes: [],
  remotes: [{ name: "origin", url: "https://github.com/org/demo-app.git" }],
  worktrees: [{ name: "demo-app", path: REPO_PATH, isMain: true }],
};

describe("Sidebar search, branch context menu, and Sync workflow", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useUiStore.setState({
      themeMode: "dark",
      activeView: "history",
      sidebarOpen: true,
      logDrawerOpen: false,
      commandPaletteOpen: false,
      shortcutsModalOpen: false,
      repoModalMode: null,
      activeModal: null,
    });
    useRepoStore.setState({
      openTabs: [REPO_PATH],
      activeRepoPath: REPO_PATH,
      summaries: { [REPO_PATH]: baseSummary },
      busyAction: null,
      errorBanner: null,
      pendingSyncByRepo: {},
      commandLogs: [],
    });
    useMergeStore.setState({
      conflictState: null,
      selectedFilePath: null,
      fileContent: null,
      resultText: "",
      activeBlockIndex: 0,
    });
  });

  it("filters local branches, remote branches, and tags in RepoSidebar and expands collapsed sections", () => {
    render(<RepoSidebar />);

    // Initially remoteBranches (14 > 12) and tags (10 > 8) are collapsed
    expect(screen.queryByText("origin/release-2.0")).not.toBeInTheDocument();
    expect(screen.queryByText("v1.0.0-alpha")).not.toBeInTheDocument();

    const searchInput = screen.getByLabelText("Search branches and tags");

    // Search matching local branch
    fireEvent.change(searchInput, { target: { value: "search-ui" } });
    expect(screen.getByText("feat/search-ui")).toBeInTheDocument();
    expect(screen.queryByText("main")).not.toBeInTheDocument();
    expect(screen.getByText("1/2")).toBeInTheDocument();

    // Search matching remote branch auto-expands Remotes
    fireEvent.change(searchInput, { target: { value: "release-2.0" } });
    expect(screen.getByText("origin/release-2.0")).toBeInTheDocument();
    expect(screen.getByText("1/14")).toBeInTheDocument();

    // Search matching tag by name or annotation auto-expands Tags
    fireEvent.change(searchInput, { target: { value: "alpha" } });
    expect(screen.getByText("v1.0.0-alpha")).toBeInTheDocument();
    expect(screen.getByText("1/10")).toBeInTheDocument();

    // Non-matching search shows empty message
    fireEvent.change(searchInput, { target: { value: "does-not-exist" } });
    expect(screen.getByText("No matching branches or tags")).toBeInTheDocument();

    // Escape clears search
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(searchInput).toHaveValue("");
    expect(screen.getByText("main")).toBeInTheDocument();

    // Clear button also clears search
    fireEvent.change(searchInput, { target: { value: "feat" } });
    fireEvent.click(screen.getByLabelText("Clear branch and tag search"));
    expect(searchInput).toHaveValue("");
  });

  it("limits local branches to recently changed ones, newest first, without hiding HEAD or search hits", () => {
    const now = Math.floor(Date.now() / 1000);
    const day = 86400;
    const branch = (name: string, ageDays: number, isHead = false) => ({
      ...baseSummary.localBranches[1],
      name,
      isHead,
      lastCommitTime: now - ageDays * day,
    });
    useRepoStore.setState({
      summaries: {
        [REPO_PATH]: {
          ...baseSummary,
          localBranches: [branch("head", 90, true), branch("older", 10), branch("stale", 45), branch("newest", 1)],
        },
      },
    });
    render(<RepoSidebar />);
    const names = () =>
      screen.queryAllByText(/^(head|older|stale|newest)$/).map((el) => el.textContent);
    const toggle = screen.getByRole("button", { name: "Show recently changed branches" });

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(names()).toEqual(["newest", "older", "head"]);
    expect(screen.getByText("3/4")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search branches and tags"), {
      target: { value: "stale" },
    });
    expect(names()).toEqual(["stale"]);

    fireEvent.click(screen.getByLabelText("Clear branch and tag search"));
    fireEvent.click(toggle);
    expect(names()).toEqual(["head", "older", "stale", "newest"]);
  });

  it("opens BranchContextMenu for local HEAD, local non-HEAD, and remote branches and invokes actions", async () => {
    const mergeSpy = vi.spyOn(ipc, "mergeBranch").mockResolvedValue(baseSummary);
    const checkoutRemoteSpy = vi
      .spyOn(ipc, "checkoutRemoteBranch")
      .mockResolvedValue({ ...baseSummary, headBranch: "release-2.0" });
    const refreshSpy = vi
      .spyOn(useGitDataStore.getState(), "refreshAllForRepo")
      .mockResolvedValue();

    render(<RepoSidebar />);

    // Right-click local HEAD branch ("main")
    fireEvent.contextMenu(screen.getByText("main"));
    expect(screen.getByRole("menu", { name: "Branch actions for main" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Checkout main/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Delete branch" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Pull" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Push" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Sync (Pull & Push)" })).toBeInTheDocument();

    // Escape closes menu
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    // Right-click local non-HEAD branch ("feat/search-ui") and trigger Merge
    fireEvent.contextMenu(screen.getByText("feat/search-ui"));
    expect(screen.getByRole("menuitem", { name: "Checkout feat/search-ui" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete branch" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Rebase main onto feat/search-ui" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Merge into main" }));

    await waitFor(() => expect(mergeSpy).toHaveBeenCalledWith(REPO_PATH, "feat/search-ui"));
    expect(refreshSpy).toHaveBeenCalled();

    // Search to reveal remote branch and right-click it
    fireEvent.change(screen.getByLabelText("Search branches and tags"), {
      target: { value: "release-2.0" },
    });
    fireEvent.contextMenu(screen.getByText("origin/release-2.0"));
    expect(
      screen.getByRole("menu", { name: "Branch actions for origin/release-2.0" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Checkout as local branch" }));

    await waitFor(() =>
      expect(checkoutRemoteSpy).toHaveBeenCalledWith(REPO_PATH, "origin/release-2.0"),
    );
  });

  it("TopCommandBar Sync pulls first then pushes on clean pull", async () => {
    const callOrder: string[] = [];
    const pulledSummary: RepoSummary = {
      ...baseSummary,
      headOid: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      behind: 0,
    };
    const pushedSummary: RepoSummary = {
      ...pulledSummary,
      ahead: 0,
    };

    vi.spyOn(ipc, "gitPull").mockImplementation(async () => {
      callOrder.push("pull");
      return pulledSummary;
    });
    vi.spyOn(ipc, "gitPush").mockImplementation(async () => {
      callOrder.push("push");
      return pushedSummary;
    });

    render(<TopCommandBar />);
    fireEvent.click(screen.getByRole("button", { name: /Sync/ }));

    await waitFor(() => expect(callOrder).toEqual(["pull", "push"]));
    expect(useRepoStore.getState().pendingSyncByRepo[REPO_PATH]).toBeUndefined();
    expect(useRepoStore.getState().summaries[REPO_PATH].ahead).toBe(0);
  });

  it("holds push when Sync pull causes conflict and pushes automatically after continueOp", async () => {
    const conflictedSummary: RepoSummary = {
      ...baseSummary,
      conflictedCount: 1,
      inProgressState: "Merge",
    };
    const resolvedSummary: RepoSummary = {
      ...baseSummary,
      headOid: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      conflictedCount: 0,
      inProgressState: null,
      ahead: 1,
      behind: 0,
    };
    const pushedSummary: RepoSummary = {
      ...resolvedSummary,
      ahead: 0,
    };

    vi.spyOn(ipc, "gitPull").mockRejectedValue(new Error("CONFLICT (content): Merge conflict in app.ts"));
    vi.spyOn(ipc, "getRepoSummary").mockResolvedValue(conflictedSummary);
    const pushSpy = vi.spyOn(ipc, "gitPush").mockResolvedValue(pushedSummary);
    vi.spyOn(ipc, "continueOperation").mockResolvedValue(resolvedSummary);
    const emptyConflictState: ConflictState = {
      inProgress: null,
      oursLabel: "main",
      theirsLabel: "origin/main",
      conflictedFiles: [],
      resolvedFiles: [],
    };
    vi.spyOn(ipc, "getConflictState").mockResolvedValue(emptyConflictState);
    vi.spyOn(useGitDataStore.getState(), "refreshAllForRepo").mockResolvedValue();

    render(<TopCommandBar />);
    fireEvent.click(screen.getByRole("button", { name: /Sync/ }));

    await waitFor(() =>
      expect(useRepoStore.getState().pendingSyncByRepo[REPO_PATH]).toBeDefined(),
    );
    expect(pushSpy).not.toHaveBeenCalled();
    expect(useUiStore.getState().activeView).toBe("merge");
    expect(useRepoStore.getState().errorBanner).toBeNull();
    expect(screen.getByText("Held")).toBeInTheDocument();

    // ConflictBanner renders Continue & Push when syncPushHeld is true
    render(
      <ConflictBanner
        inProgress="Merge"
        oursLabel="main"
        theirsLabel="origin/main"
        conflictedCount={0}
        resolvedCount={1}
        syncPushHeld
        onContinue={vi.fn()}
        onAbort={vi.fn()}
        onCancelHeldPush={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Continue & Push" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel Push" })).toBeInTheDocument();

    // Resolving via continueOp triggers the held push automatically
    let ok = false;
    await act(async () => {
      ok = await useMergeStore.getState().continueOp(REPO_PATH);
    });
    expect(ok).toBe(true);
    await waitFor(() => expect(pushSpy).toHaveBeenCalledWith(REPO_PATH));
    expect(useRepoStore.getState().pendingSyncByRepo[REPO_PATH]).toBeUndefined();
  });

  it("cancels held push when merge conflict is aborted", async () => {
    const conflictedSummary: RepoSummary = {
      ...baseSummary,
      conflictedCount: 1,
      inProgressState: "Merge",
    };

    vi.spyOn(ipc, "gitPull").mockRejectedValue(new Error("Merge conflict"));
    vi.spyOn(ipc, "getRepoSummary").mockResolvedValue(conflictedSummary);
    const pushSpy = vi.spyOn(ipc, "gitPush").mockResolvedValue(baseSummary);
    vi.spyOn(ipc, "abortOperation").mockResolvedValue(baseSummary);
    vi.spyOn(useGitDataStore.getState(), "refreshAllForRepo").mockResolvedValue();

    await useRepoStore.getState().syncRepo();
    expect(useRepoStore.getState().pendingSyncByRepo[REPO_PATH]).toBeDefined();

    const aborted = await useMergeStore.getState().abortOp(REPO_PATH);
    expect(aborted).toBe(true);
    expect(useRepoStore.getState().pendingSyncByRepo[REPO_PATH]).toBeUndefined();
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("surfaces non-conflict pull error without holding push", async () => {
    vi.spyOn(ipc, "gitPull").mockRejectedValue(new Error("Could not resolve host: github.com"));
    vi.spyOn(ipc, "getRepoSummary").mockResolvedValue(baseSummary);
    const pushSpy = vi.spyOn(ipc, "gitPush").mockResolvedValue(baseSummary);

    await useRepoStore.getState().syncRepo();

    expect(useRepoStore.getState().pendingSyncByRepo[REPO_PATH]).toBeUndefined();
    expect(useRepoStore.getState().errorBanner).toContain("Could not resolve host");
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("offers Publish for an untracked HEAD and publishes to the chosen remote branch", async () => {
    const unpublished: RepoSummary = {
      ...baseSummary,
      ahead: 0,
      behind: 0,
      localBranches: [{ ...baseSummary.localBranches[0], upstream: null }],
    };
    useRepoStore.setState({ summaries: { [REPO_PATH]: unpublished } });
    const pushSpy = vi.spyOn(ipc, "gitPush");
    const publishSpy = vi.spyOn(ipc, "pushBranch").mockResolvedValue(baseSummary);
    vi.spyOn(useGitDataStore.getState(), "refreshAllForRepo").mockResolvedValue();

    render(
      <>
        <TopCommandBar />
        <ModalHost />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    fireEvent.change(screen.getByLabelText("Remote branch"), { target: { value: "trunk" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Publish" }));
    await waitFor(() =>
      expect(publishSpy).toHaveBeenCalledWith(REPO_PATH, "main", "origin", "trunk"),
    );
    expect(pushSpy).not.toHaveBeenCalled();
  });

  it("re-points to an existing remote branch without pushing", async () => {
    const setSpy = vi.spyOn(ipc, "setUpstream").mockResolvedValue(baseSummary);
    vi.spyOn(useGitDataStore.getState(), "refreshAllForRepo").mockResolvedValue();

    render(
      <>
        <TopCommandBar />
        <ModalHost />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "\u2192 origin/main" }));
    fireEvent.change(screen.getByLabelText("Remote branch"), {
      target: { value: "release-2.0" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Set upstream" }));

    await waitFor(() =>
      expect(setSpy).toHaveBeenCalledWith(REPO_PATH, "main", "origin", "release-2.0"),
    );
  });

  it("searches the history branch filter and picks a branch from the keyboard", () => {
    const loadSpy = vi.spyOn(useGitDataStore.getState(), "loadGraph").mockResolvedValue();
    render(<FilterBar repo={baseSummary} />);

    fireEvent.click(screen.getByRole("button", { name: "Filter by branch" }));
    const search = screen.getByRole("combobox", { name: "Search branches to filter by" });
    fireEvent.change(search, { target: { value: "release" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "origin/release-2.0",
    ]);
    fireEvent.keyDown(search, { key: "Enter" });

    expect(useGitDataStore.getState().graphQuery.branch).toBe("origin/release-2.0");
    expect(loadSpy).toHaveBeenCalledWith(REPO_PATH);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("offers a new release without forcing it, and remembers a skipped one", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {}, configurable: true });
    localStorage.removeItem("railhead.skippedUpdate");
    vi.spyOn(ipc, "checkForUpdate").mockResolvedValue({ version: "9.0.0", url: "https://x" });

    render(<UpdateNotice />);
    expect(await screen.findByText("Railhead 9.0.0 is available.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Skip this version" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // The startup check stays quiet; asking by hand still shows it.
    await act(() => useUpdateStore.getState().check());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await act(() => useUpdateStore.getState().check(true));
    expect(screen.getByText("Railhead 9.0.0 is available.")).toBeInTheDocument();

    Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  });
});
