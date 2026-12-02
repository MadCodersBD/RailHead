import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommitComposer } from "@/components/changes/CommitComposer";
import { DiffViewer } from "@/components/diff/DiffViewer";
import { RailGraphSvg } from "@/components/history/RailGraphSvg";
import { InteractiveRebaseModal } from "@/components/modals/InteractiveRebaseModal";
import { useGitDataStore } from "@/stores/gitDataStore";
import type { FileDiff, GraphCommitRow, RebaseCommitItem } from "@/types/ipc";

const sampleRow: GraphCommitRow = {
  oid: "a91f3c8000000000000000000000000000000000",
  shortOid: "a91f3c8",
  parents: ["4b8d010000000000000000000000000000000000"],
  authorName: "Sudhananda",
  authorEmail: "dev@railhead.dev",
  authorTime: 1796200000,
  summary: "feat: add rail graph",
  message: "feat: add rail graph",
  refs: [{ name: "main", refType: "local", isCurrent: true }],
  col: 0,
  colorIdx: 0,
  laneCount: 2,
  incomingLanes: [{ col: 0, colorIdx: 0 }],
  outgoingLanes: [
    { col: 0, colorIdx: 0 },
    { col: 1, colorIdx: 1 },
  ],
  convergingEdges: [],
  outgoingEdges: [
    { fromCol: 0, toCol: 0, colorIdx: 0, isMerge: false },
    { fromCol: 0, toCol: 1, colorIdx: 1, isMerge: true },
  ],
};

const sampleDiff: FileDiff = {
  path: "src/lib/diff.ts",
  oldPath: null,
  isBinary: false,
  isUntracked: false,
  additions: 2,
  deletions: 1,
  hunks: [
    {
      index: 0,
      header: "@@ -10,3 +10,4 @@",
      oldStart: 10,
      oldLines: 3,
      newStart: 10,
      newLines: 4,
      lines: [
        { origin: " ", oldLineno: 10, newLineno: 10, content: "const x = 1;", lineIndex: 0 },
        { origin: "-", oldLineno: 11, newLineno: null, content: "const y = 2;", lineIndex: 1 },
        { origin: "+", oldLineno: null, newLineno: 11, content: "const y = 3;", lineIndex: 2 },
        { origin: "+", oldLineno: null, newLineno: 12, content: "const z = 4;", lineIndex: 3 },
      ],
    },
  ],
};

describe("Phase 2 components", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders RailGraphSvg lanes and commit node", () => {
    const { container } = render(
      <RailGraphSvg row={sampleRow} isHead maxLanes={2} />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
    expect(container.querySelectorAll("circle").length).toBe(2);
    expect(container.querySelectorAll("path").length).toBe(1);
  });

  it("supports line selection and split mode toggle in DiffViewer", () => {
    const onHunkAction = vi.fn();
    const onChangeDiffMode = vi.fn();
    render(
      <DiffViewer
        diff={sampleDiff}
        diffMode="unified"
        onChangeDiffMode={onChangeDiffMode}
        ignoreWhitespace={false}
        onToggleWhitespace={vi.fn()}
        interactive
        isStaged={false}
        onHunkAction={onHunkAction}
      />,
    );

    fireEvent.click(screen.getByText("const y = 3;"));
    const stageLineBtn = screen.getByText("Stage 1 line");
    fireEvent.click(stageLineBtn);
    expect(onHunkAction).toHaveBeenCalledWith(0, "stage", [2]);

    fireEvent.click(screen.getByText("Split"));
    expect(onChangeDiffMode).toHaveBeenCalledWith("split");
  });

  it("formats conventional commit message and tracks character count in CommitComposer", async () => {
    const spy = vi.fn().mockResolvedValue(true);
    useGitDataStore.setState({ runRepoMutation: spy });

    render(<CommitComposer repoPath="D:/Projects/demo" stagedCount={2} />);

    fireEvent.change(screen.getByLabelText("Commit type"), {
      target: { value: "feat" },
    });
    fireEvent.change(screen.getByPlaceholderText("scope"), {
      target: { value: "graph" },
    });
    fireEvent.change(screen.getByPlaceholderText(/feat\(graph\): summary/), {
      target: { value: "render lane curves" },
    });

    // "feat(graph): render lane curves" = 31 chars
    expect(screen.getByText("31/50")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Commit" }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  });

  it("allows reordering and changing rebase actions in InteractiveRebaseModal", () => {
    const commits: RebaseCommitItem[] = [
      { oid: "1111111", shortOid: "1111111", summary: "first", message: "first" },
      { oid: "2222222", shortOid: "2222222", summary: "second", message: "second" },
    ];

    render(
      <InteractiveRebaseModal
        repoPath="D:/Projects/demo"
        baseOid="0000000"
        baseShortOid="0000000"
        initialCommits={commits}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText("Move 2222222 up"));
    fireEvent.change(screen.getByLabelText("Action for 1111111"), {
      target: { value: "reword" },
    });

    expect(screen.getByPlaceholderText("New commit message…")).toBeInTheDocument();
  });
});
