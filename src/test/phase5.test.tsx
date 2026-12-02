import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChangesView } from "@/components/changes/ChangesView";
import { BlameModal } from "@/components/diff/BlameModal";
import { ImageDiffViewer } from "@/components/diff/ImageDiffViewer";
import { ForgeAuthModal } from "@/components/forge/ForgeAuthModal";
import { KeyboardShortcutsModal } from "@/components/shell/KeyboardShortcutsModal";
import { useCiStore } from "@/stores/ciStore";
import { useGitDataStore } from "@/stores/gitDataStore";
import type { FileBlameResult, ImageDiffData, RepoSummary } from "@/types/ipc";

const sampleRepo: RepoSummary = {
  path: "D:/repo/railhead",
  name: "railhead",
  headBranch: "main",
  headOid: "a91f3c8000000000000000000000000000000000",
  isDetached: false,
  isBare: false,
  ahead: 0,
  behind: 0,
  changedCount: 2,
  stagedCount: 0,
  unstagedCount: 2,
  untrackedCount: 0,
  conflictedCount: 0,
  inProgressState: null,
  localBranches: [],
  remoteBranches: [],
  tags: [],
  stashes: [],
  remotes: [{ name: "origin", url: "https://github.com/acme/railhead.git" }],
  worktrees: [],
};

const sampleImageDiff: ImageDiffData = {
  path: "assets/logo.png",
  mimeType: "image/png",
  oldDataUri: "data:image/png;base64,AAAA",
  newDataUri: "data:image/png;base64,BBBBCC",
  oldBytes: 1024,
  newBytes: 2048,
};

const sampleBlame: FileBlameResult = {
  path: "src/main.rs",
  commitOid: null,
  lines: [
    {
      lineNumber: 1,
      oid: "1111111111111111111111111111111111111111",
      shortOid: "1111111",
      authorName: "Alice",
      authorEmail: "alice@example.com",
      authorTime: 1700000000,
      summary: "feat: initial setup",
      content: "fn main() {",
      isHunkStart: true,
      heatBucket: 1,
    },
    {
      lineNumber: 2,
      oid: "2222222222222222222222222222222222222222",
      shortOid: "2222222",
      authorName: "Bob",
      authorEmail: "bob@example.com",
      authorTime: 1700500000,
      summary: "fix: print banner",
      content: '    println!("Railhead");',
      isHunkStart: true,
      heatBucket: 4,
    },
  ],
};

describe("Phase 5 Polish, Image Diff, Blame & Multi-Forge", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("switches ImageDiffViewer modes and displays byte size delta", () => {
    render(<ImageDiffViewer imageDiff={sampleImageDiff} />);

    expect(screen.getByText(/Old: 1\.0 KB → New: 2\.0 KB \(\+1\.0 KB\)/i)).toBeInTheDocument();
    expect(screen.getByAltText("Before assets/logo.png")).toBeInTheDocument();
    expect(screen.getByAltText("After assets/logo.png")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Swipe/i }));
    expect(screen.getByLabelText("Swipe split percentage")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Onion Skin/i }));
    expect(screen.getByLabelText("Onion skin opacity")).toBeInTheDocument();
  });

  it("renders BlameModal lines, supports filtering, and jumps to commit", () => {
    const onJumpToCommit = vi.fn();
    const onClose = vi.fn();

    render(
      <BlameModal
        open={true}
        blame={sampleBlame}
        loading={false}
        error={null}
        onClose={onClose}
        onJumpToCommit={onJumpToCommit}
      />,
    );

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();

    const filterInput = screen.getByLabelText("Filter blame lines");
    fireEvent.change(filterInput, { target: { value: "Bob" } });
    expect(screen.queryByText("Alice")).not.toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "2222222" }));
    expect(onJumpToCommit).toHaveBeenCalledWith("2222222222222222222222222222222222222222");
  });

  it("navigates files with J/K and triggers stage/unstage with Space in ChangesView", () => {
    const selectChangeFile = vi.fn().mockResolvedValue(undefined);
    const runRepoMutation = vi.fn().mockResolvedValue(true);

    useGitDataStore.setState({
      workingStatus: {
        unstaged: [
          {
            path: "a.ts",
            oldPath: null,
            statusCode: "M",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
          {
            path: "b.ts",
            oldPath: null,
            statusCode: "M",
            staged: false,
            unstaged: true,
            untracked: false,
            conflicted: false,
          },
        ],
        staged: [],
        conflicted: [],
      },
      selectedChangeFile: { path: "a.ts", staged: false },
      workingFileDiff: null,
      loadWorkingStatus: vi.fn().mockResolvedValue(undefined),
      selectChangeFile,
      runRepoMutation,
    });

    render(<ChangesView repo={sampleRepo} />);

    fireEvent.keyDown(window, { key: "j" });
    expect(selectChangeFile).toHaveBeenCalledWith(sampleRepo.path, {
      path: "b.ts",
      staged: false,
    });

    fireEvent.keyDown(window, { code: "Space", key: " " });
    expect(runRepoMutation).toHaveBeenCalledWith(
      sampleRepo.path,
      "Staging a.ts…",
      expect.any(Function),
    );
  });

  it("switches multi-forge providers and shows self-hosted instance host input in ForgeAuthModal", () => {
    useCiStore.setState({
      authModalOpen: true,
      auth: {
        connected: false,
        provider: "gitHub",
        username: null,
        avatarUrl: null,
        scopes: [],
      },
      authByProvider: {},
      actionError: null,
    });

    render(<ForgeAuthModal />);

    expect(screen.getByRole("button", { name: "OAuth Device Flow" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Instance Host/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /GitLab/i }));
    const hostInput = screen.getByLabelText(/Instance Host/i) as HTMLInputElement;
    expect(hostInput.value).toBe("gitlab.com");
    expect(screen.queryByRole("button", { name: "OAuth Device Flow" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Gitea \/ Forgejo/i }));
    expect((screen.getByLabelText(/Instance Host/i) as HTMLInputElement).value).toBe(
      "codeberg.org",
    );
  });

  it("renders all shortcut groups in KeyboardShortcutsModal", () => {
    render(<KeyboardShortcutsModal open={true} onClose={vi.fn()} />);

    expect(screen.getByText("Railhead Keyboard Shortcuts")).toBeInTheDocument();
    expect(screen.getByText("Ctrl + K")).toBeInTheDocument();
    expect(screen.getByText("Space")).toBeInTheDocument();
    expect(screen.getByText("Alt + 1 / 2 / 3")).toBeInTheDocument();
  });
});
