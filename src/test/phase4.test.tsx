import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DispatchModal } from "@/components/actions/DispatchModal";
import { HistoryView } from "@/components/history/HistoryView";
import { ReleasesView } from "@/components/releases/ReleasesView";
import { isErrorLogLine, parseAnsiLine } from "@/lib/ansi";
import { bumpSemver, findLatestSemverTag } from "@/lib/semver";
import { useCiStore } from "@/stores/ciStore";
import { useGitDataStore } from "@/stores/gitDataStore";
import type { GraphCommitRow, LocalWorkflowFile, RepoSummary } from "@/types/ipc";

const sampleRepo: RepoSummary = {
  path: "D:/repo/railhead",
  name: "railhead",
  headBranch: "main",
  headOid: "a91f3c8000000000000000000000000000000000",
  isDetached: false,
  isBare: false,
  ahead: 0,
  behind: 0,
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
      ahead: 0,
      behind: 0,
      targetOid: "a91f3c8000000000000000000000000000000000",
    },
  ],
  remoteBranches: [],
  tags: [{ name: "v0.4.0", targetOid: "a91f3c8000000000000000000000000000000000", message: null }],
  stashes: [],
  remotes: [{ name: "origin", url: "https://github.com/acme/railhead.git" }],
  worktrees: [],
};

const sampleLocalWorkflow: LocalWorkflowFile = {
  fileName: "release.yml",
  path: "D:/repo/railhead/.github/workflows/release.yml",
  name: "Release & Publish",
  triggers: ["push", "workflow_dispatch"],
  hasWorkflowDispatch: true,
  dispatchInputs: [
    {
      name: "target_env",
      description: "Target environment",
      required: true,
      defaultValue: "staging",
      inputType: "choice",
      options: ["staging", "production"],
    },
    {
      name: "dry_run",
      description: "Do not publish packages",
      required: false,
      defaultValue: "false",
      inputType: "boolean",
      options: [],
    },
    {
      name: "release_note",
      description: "Extra release note",
      required: false,
      defaultValue: "Initial note",
      inputType: "string",
      options: [],
    },
  ],
  jobs: [],
  rawYaml: "",
};

const sampleCommit: GraphCommitRow = {
  oid: "a91f3c8000000000000000000000000000000000",
  shortOid: "a91f3c8",
  parents: [],
  authorName: "Sudhananda",
  authorEmail: "dev@railhead.dev",
  authorTime: 1796200000,
  summary: "feat: wire GitHub Actions",
  message: "feat: wire GitHub Actions",
  refs: [{ name: "main", refType: "local", isCurrent: true }],
  col: 0,
  colorIdx: 0,
  laneCount: 1,
  incomingLanes: [],
  outgoingLanes: [],
  convergingEdges: [],
  outgoingEdges: [],
};

describe("Phase 4 CI/CD Actions, Releases, ANSI & SemVer", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useCiStore.setState({
      auth: {
        connected: true,
        provider: "gitHub",
        username: "octocat",
        avatarUrl: null,
        scopes: ["repo", "workflow"],
      },
      forgeInfoByRepo: {
        [sampleRepo.path]: {
          kind: "gitHub",
          host: "github.com",
          owner: "acme",
          repo: "railhead",
          remoteName: "origin",
          remoteUrl: "https://github.com/acme/railhead.git",
          webUrl: "https://github.com/acme/railhead",
        },
      },
      releases: [],
      selectedReleaseId: null,
      packages: [],
      localWorkflows: [sampleLocalWorkflow],
      commitCiByRepo: {
        [sampleRepo.path]: {
          [sampleCommit.oid]: {
            sha: sampleCommit.oid,
            state: "success",
            summary: "CI: success",
            totalRuns: 1,
            passedRuns: 1,
            failedRuns: 0,
            runningRuns: 0,
            htmlUrl: "https://github.com/acme/railhead/actions/runs/1",
          },
        },
      },
    });
  });

  it("parses ANSI SGR colors, timestamps, and detects error lines", () => {
    const line = "2026-12-03T01:15:22.123456Z \x1b[32;1mPASS\x1b[0m all tests";
    const parsed = parseAnsiLine(line);
    expect(parsed.timestamp).toBe("01:15:22");
    expect(parsed.plainText).toBe("PASS all tests");
    expect(parsed.spans[0].color).toBe("var(--sem-added)");
    expect(parsed.spans[0].bold).toBe(true);

    expect(isErrorLogLine("##[error]Process completed with exit code 1")).toBe(true);
    expect(isErrorLogLine("error[E0425]: cannot find value")).toBe(true);
    expect(isErrorLogLine("test git::graph::lane_merge ... ok")).toBe(false);
  });

  it("bumps SemVer tags and detects latest tag", () => {
    expect(findLatestSemverTag(["v0.3.1", "v0.4.0", "release-note", "v0.10.2"])).toBe("v0.10.2");
    expect(bumpSemver("v0.4.0", "patch")).toBe("v0.4.1");
    expect(bumpSemver("v0.4.0", "minor")).toBe("v0.5.0");
    expect(bumpSemver("v0.4.0", "major")).toBe("v1.0.0");
    expect(bumpSemver("1.2.3", "minor")).toBe("1.3.0");
  });

  it("renders dynamic workflow_dispatch form inputs and submits typed values", async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    const onClose = vi.fn();

    render(
      <DispatchModal
        open={true}
        repo={sampleRepo}
        remoteWorkflows={[]}
        localWorkflows={[sampleLocalWorkflow]}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    const envSelect = screen.getByLabelText(/target_env/i) as HTMLSelectElement;
    expect(envSelect.value).toBe("staging");
    fireEvent.change(envSelect, { target: { value: "production" } });

    const dryRunCheck = screen.getByLabelText(/dry_run/i) as HTMLInputElement;
    expect(dryRunCheck.checked).toBe(false);
    fireEvent.click(dryRunCheck);

    const noteInput = screen.getByLabelText(/release_note/i) as HTMLInputElement;
    fireEvent.change(noteInput, { target: { value: "Hotfix build" } });

    fireEvent.click(screen.getByRole("button", { name: /run workflow/i }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith("release.yml", "main", {
        target_env: "production",
        dry_run: "true",
        release_note: "Hotfix build",
      });
    });
  });

  it("updates tag input in ReleasesView when SemVer bump buttons are clicked", () => {
    render(<ReleasesView repo={sampleRepo} />);
    const tagInput = screen.getByLabelText(/Tag \(SemVer\)/i) as HTMLInputElement;
    expect(tagInput.value).toBe("v0.4.1");

    fireEvent.click(screen.getByRole("button", { name: "+Minor" }));
    expect(tagInput.value).toBe("v0.5.0");

    fireEvent.click(screen.getByRole("button", { name: "+Major" }));
    expect(tagInput.value).toBe("v1.0.0");
  });

  it("renders inline CI status pip on commit rows in HistoryView", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      bottom: 600,
      right: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const offsetHeightSpy = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockReturnValue(600);
    const clientHeightSpy = vi
      .spyOn(HTMLElement.prototype, "clientHeight", "get")
      .mockReturnValue(600);

    useGitDataStore.setState({
      commits: [sampleCommit],
      selectedCommitOid: sampleCommit.oid,
      commitDetail: null,
      loadingGraph: false,
      loadGraph: vi.fn().mockResolvedValue(undefined),
    });

    render(<HistoryView repo={sampleRepo} />);
    expect(screen.getByLabelText("CI status: success")).toBeInTheDocument();

    offsetHeightSpy.mockRestore();
    clientHeightSpy.mockRestore();
  });
});
