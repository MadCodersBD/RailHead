import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictBanner } from "@/components/merge/ConflictBanner";
import { ThreeWayMergeEditor } from "@/components/merge/ThreeWayMergeEditor";
import {
  countConflictMarkers,
  parseConflictChunks,
  resolveBlockInText,
} from "@/lib/merge";
import { useMergeStore } from "@/stores/mergeStore";
import type { ConflictFileContent } from "@/types/ipc";

const sampleConflictText = [
  "top",
  "<<<<<<< HEAD",
  "ours-1",
  "=======",
  "theirs-1",
  ">>>>>>> feature",
  "middle",
  "<<<<<<< HEAD",
  "ours-2",
  "||||||| base",
  "base-2",
  "=======",
  "theirs-2",
  ">>>>>>> feature",
  "bottom",
].join("\n");

const sampleFileContent: ConflictFileContent = {
  path: "src/forge/github.rs",
  isBinary: false,
  hasBase: true,
  hasOurs: true,
  hasTheirs: true,
  baseContent: "top\nbase-1\nmiddle\nbase-2\nbottom",
  oursContent: "top\nours-1\nmiddle\nours-2\nbottom",
  theirsContent: "top\ntheirs-1\nmiddle\ntheirs-2\nbottom",
  workingContent: sampleConflictText,
  oursLabel: "feat/oauth",
  theirsLabel: "main",
  blocks: [
    {
      index: 0,
      startLine: 2,
      endLine: 6,
      oursText: "ours-1",
      baseText: null,
      theirsText: "theirs-1",
      oursLabel: "HEAD",
      theirsLabel: "feature",
    },
    {
      index: 1,
      startLine: 8,
      endLine: 14,
      oursText: "ours-2",
      baseText: "base-2",
      theirsText: "theirs-2",
      oursLabel: "HEAD",
      theirsLabel: "feature",
    },
  ],
};

describe("Phase 3 merge conflict helpers & UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useMergeStore.setState({
      conflictState: null,
      selectedFilePath: sampleFileContent.path,
      fileContent: sampleFileContent,
      resultText: sampleConflictText,
      activeBlockIndex: 0,
      showBase: false,
      editorMode: "guided",
      loadingState: false,
      loadingFile: false,
    });
  });

  it("parses standard and diff3 conflict blocks and resolves individual blocks", () => {
    const chunks = parseConflictChunks(sampleConflictText);
    expect(chunks.filter((c) => c.kind === "conflict")).toHaveLength(2);
    expect(countConflictMarkers(sampleConflictText)).toBe(2);

    const step1 = resolveBlockInText(sampleConflictText, 0, "ours");
    expect(countConflictMarkers(step1)).toBe(1);
    expect(step1).toContain("ours-1");
    expect(step1).not.toContain("theirs-1");

    const step2 = resolveBlockInText(step1, 0, "both-ours");
    expect(countConflictMarkers(step2)).toBe(0);
    expect(step2).toContain("ours-2\ntheirs-2");
  });

  it("toggles Base pane, resolves blocks via UI and Alt+1/Alt+3, and enables Mark Resolved", () => {
    render(<ThreeWayMergeEditor repoPath="D:/Projects/demo" />);

    expect(screen.queryByText("BASE (Common ancestor)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Show Base"));
    expect(screen.getByText("BASE (Common ancestor)")).toBeInTheDocument();

    const markBtn = screen.getByRole("button", { name: "Mark Resolved" });
    expect(markBtn).toBeDisabled();
    expect(screen.getByText("Conflict 1 of 2")).toBeInTheDocument();

    // Resolve first block via Alt+1 (Accept Ours)
    fireEvent.keyDown(window, { key: "1", altKey: true });
    expect(screen.getByText("Conflict 1 of 1")).toBeInTheDocument();
    expect(markBtn).toBeDisabled();

    // Resolve remaining block via Accept Both button in Result header
    fireEvent.click(screen.getAllByText("Accept Both")[0]);
    expect(screen.getByText("0 conflicts left")).toBeInTheDocument();
    expect(markBtn).toBeEnabled();
  });

  it("renders ConflictBanner Continue button disabled until conflicts are zero", () => {
    const onContinue = vi.fn();
    const { rerender } = render(
      <ConflictBanner
        inProgress="Merge"
        oursLabel="main"
        theirsLabel="feature"
        conflictedCount={1}
        resolvedCount={1}
        onContinue={onContinue}
        onAbort={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    expect(screen.getByText(/1 of 2 files resolved/)).toBeInTheDocument();

    rerender(
      <ConflictBanner
        inProgress="Merge"
        oursLabel="main"
        theirsLabel="feature"
        conflictedCount={0}
        resolvedCount={2}
        onContinue={onContinue}
        onAbort={vi.fn()}
      />,
    );

    const continueBtn = screen.getByRole("button", { name: "Continue" });
    expect(continueBtn).toBeEnabled();
    fireEvent.click(continueBtn);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
