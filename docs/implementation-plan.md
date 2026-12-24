# Railhead — Desktop Git Manager Implementation Plan

> **Status:** All Phases Completed (v0.1.0)  
> **App Name:** **Railhead** (CLI/binary: `railhead` · alternate preference noted: *Trellis*)  
> **Target Platforms:** Windows & Linux (Desktop)

---

## 1. Goal Description

Build a fast, lightweight, cross-platform desktop Git Manager for **Windows and Linux** that covers daily Git operations end-to-end alongside first-class **CI/CD Action Workflow management** and **Release / Package publishing**.

Key capabilities:
- **Daily Git workflow**: Multi-repository tabs, hunk/line-level staging, commit composer (amend, conventional commits, hooks, GPG/SSH signing), branches, tags, stashes, remotes, worktrees, interactive rebase, cherry-pick, reset, and blame.
- **Interactive Commit Graph**: High-performance DAG visualization with deterministic branch lanes, ref pills, search/filter, and inline CI status indicators.
- **Built-in Merge Conflict Resolver**: Automatic detection of merge/rebase/cherry-pick conflict states with a 3-way visual merge editor (Ours / Theirs / Base / Result) and per-hunk resolution controls.
- **CI/CD Workflows & Releases**: Inspect GitHub Actions (with an extensible provider trait for GitLab/Forgejo), stream live ANSI job logs, trigger `workflow_dispatch` runs with auto-parsed input forms, browse/edit workflow YAML files, draft/publish Releases with auto-generated notes & asset uploads, and inspect published packages.

---

## 2. Confirmed Decisions

| Decision | Choice | Rationale & Scope |
| :--- | :--- | :--- |
| **App Name** | **Railhead** *(alternate: Trellis)* | Pairs directly with the signature **Rail Graph** visual metaphor and shipping releases. Can be swapped to **Trellis** prior to Phase 1 scaffold if preferred after doc review. |
| **Desktop Stack** | **Tauri v2 (Rust + React 19 / TypeScript / Vite)** | ~12 MB native installers, ~50–80 MB idle RAM, OS Keyring security, and high-speed Rust Git graph/diff computation. |
| **Git Host & CI/CD** | **GitHub first (Phase 4)**; **GitLab CI / Forgejo in Next Phase (Phase 5+)** | Implements `GitHubProvider` in Phase 4 behind the provider-agnostic `ForgeProvider` trait; GitLab CI & Forgejo adapters follow in Phase 5+. |
| **Package Publishing** | **GitHub Releases + GHCR + CI-Driven Publish Triggers** | Phase 4 includes GitHub Releases (SemVer tags, auto-changelog, binary uploads), GitHub Packages/GHCR version inspection, and one-click tag/workflow triggers for `npm`, `cargo`/crates.io, `PyPI`, and Docker Hub via CI OIDC Trusted Publishing (avoiding local registry token sprawl). |
| **Default Theme** | **Follow OS System Theme** | Automatically detects Windows/Linux light or dark preference, with instant manual toggle between **Slate Foundry** (dark) and **Drafting Vellum** (light). |

---

## 3. Confirmed Desktop Stack (Tauri v2 + Rust)

- **Stack: Tauri v2 (Rust backend + React 19 + TypeScript + Vite + Tailwind CSS v4)**
  - Local toolchain verified: `git 2.55.0`, `node v24.18.0`, `rustc 1.98.1`, `cargo 1.98.1`.
  - Produces ~12 MB native installers (`.msi` / `.exe` on Windows via WebView2; `.AppImage` / `.deb` / `.rpm` on Linux via WebKitGTK) and ~50–80 MB idle RAM — ideal for a daily tool kept open alongside an IDE.
  - Native OS Keyring integration (`keyring` crate → Windows Credential Manager & Linux Secret Service) keeps GitHub/GitLab tokens out of plaintext config files.
  - Chosen over Electron (~150 MB+ installers, higher idle RAM) for native Rust speed in commit DAG layout and diff parsing.

---

## 4. System Architecture

```mermaid
flowchart LR
    subgraph Frontend["Frontend (React 19 + TypeScript + Vite)"]
        UI["Workbench Views<br/>(History, Changes, Merge, Actions, Releases)"]
        Store["State & Cache<br/>(Zustand + TanStack Query)"]
        Vis["Virtualized Graph & Editors<br/>(SVG/Canvas Rail + CodeMirror 6)"]
        IPC_FE["Typed Tauri IPC Layer"]
    end

    subgraph Backend["Backend (Tauri v2 / Rust)"]
        Cmds["Tauri Commands & Event Streams"]
        Watch["File System Watcher<br/>(notify crate)"]
        subgraph GitEngine["Hybrid Git Engine"]
            Read["Fast Read Path<br/>(git2 + Rust DAG Layout)"]
            Write["CLI Write Path<br/>(git subprocess + live stream)"]
        end
        subgraph Forge["CI/CD & Forge Layer"]
            Trait["ForgeProvider Trait"]
            GH["GitHub Client<br/>(REST/GraphQL + OAuth Device Flow)"]
            Yaml["Workflow YAML Parser<br/>(serde_yaml)"]
        end
        Keyring["OS Keyring<br/>(Win Cred Manager / Linux libsecret)"]
    end

    UI --> Store --> IPC_FE
    Vis --> UI
    IPC_FE <-->|Invoke & Stream Events| Cmds
    Cmds --> Read
    Cmds --> Write
    Cmds --> Trait --> GH
    Cmds --> Yaml
    GH --> Keyring
    Watch -->|debounced fs-change| Cmds
```

---

## 5. Core Engineering Decisions

### 5.1 Hybrid Git Engine (Fast Reads + 100% Compatible Writes)

A pure `libgit2` implementation bypasses Git hooks (`pre-commit`, `husky`, `commit-msg`), SSH agent/config nuances, GPG/SSH commit signing, Git LFS filters, and credential helpers. Conversely, spawning `git` CLI processes for every scroll or hover makes large repos sluggish. We combine both:

| Operation Category | Engine Used | Rationale |
| :--- | :--- | :--- |
| Commit DAG traversal, lane computation, refs, branches, tags, stashes | **Rust `git2` + structured `git rev-list` streaming** | Zero UI jank; computes deterministic graph lanes for 50k+ commits in milliseconds. |
| Status, file diffs, hunk parsing, blame, file tree | **Rust `git2` + unified diff parser** | Instant diff updates and precise line/hunk patch generation. |
| `commit`, `push`, `pull`, `fetch`, `merge`, `rebase`, `cherry-pick`, `checkout`, `stash`, `worktree` | **`git` CLI subprocess** | Preserves user's Git config, hooks, GPG/SSH signing, LFS, and OS credential helpers 100%. |
| Hunk / line-level staging & discarding | **Patch generator + `git apply --cached`** | Reliable surgical staging without corrupting index state (with LF/CRLF normalization). |

- **Command Audit Log Drawer**: Every write/network operation streams its exact `git ...` command and live stdout/stderr to a collapsible bottom drawer for full transparency and debugging.
- **`git2` Crate Configuration**: `git2` uses `default-features = false` (pure bundled `libgit2` + `zlib`, no native OpenSSL/libssh2 dependency), while all remote network operations (`clone`, `fetch`, `pull`, `push`) execute through the `git` CLI subprocess.
- **Phase 1 Tauri Commands Implemented**: `get_app_info`, `open_repo`, `close_repo`, `get_repo_summary_cmd`, `init_repo`, `clone_repo`, `git_fetch`, `git_pull`, `git_push`, `git_checkout`, `get_command_logs`, `clear_command_logs`.
- **Phase 2 Tauri Commands & Modules Implemented**: `git/graph.rs`, `git/diff.rs`, `git/branches.rs` exposing `get_commit_graph`, `get_commit_detail`, `get_working_status`, `get_working_file_diff`, `get_commit_file_diff`, `get_stash_diff`, `commit_changes`, `get_last_commit_message`, `stage_files`, `unstage_files`, `stage_all`, `unstage_all`, `discard_file`, `apply_hunk_or_lines`, `create_branch`, `delete_branch`, `rename_branch`, `merge_branch`, `create_tag`, `delete_tag`, `create_stash`, `apply_stash`, `pop_stash`, `drop_stash`, `cherry_pick`, `revert_commit`, `reset_to_commit`, `get_rebase_commits`, `run_interactive_rebase`.
- **Update check**: `update.rs` (`check_for_update`) reads the latest published GitHub release and reports it only when its `vX.Y.Z` tag is above the running version. It never downloads or installs. `scripts/version.mjs` owns the version number; the release workflow verifies it against the tag.
- **Publishing & Upstreams**: `push_branch` takes an optional remote and remote branch (publish and track); without them it follows `pushRemote` / upstream, so differently named upstreams work. `set_upstream` re-points or stops tracking. `create_branch` uses `--no-track` when branching from a remote branch under a different name.\n- **Interactive Rebase Strategy**: `run_interactive_rebase` writes the todo list from the UI and runs native `git rebase --interactive`, using `GIT_SEQUENCE_EDITOR="cp <todo>"` (run by Git's own shell on Windows and Linux). Edited messages are applied by `exec git commit --amend -F <file>` lines, with the files kept in `.git/railhead-rebase/`. Git owns the rebase state, so a conflict pauses it and the merge view's Continue / Abort resume or undo it.

### 5.2 Deterministic Commit Graph Engine (Rust)

1. Stream commits in `--topo-order` (with optional `--date-order` toggle) along with parent SHAs and ref decorations.
2. Maintain active column slots (`lanes: Vec<Option<Oid>>`) as rows are walked top-to-bottom:
   - Place each commit in its reserved column (or first free slot).
   - Assign first parent to the same column (keeps main history straight); assign merge parents to existing reserved columns or new slots.
   - Emit compact `GraphRow { oid, col, color_idx, incoming_edges, outgoing_edges, refs, ci_status }`.
3. Render only visible rows in React via `@tanstack/react-virtual` (~60 DOM/SVG nodes regardless of repo size).

### 5.3 Built-in 3-Way Merge Conflict Resolver

- Automatically detects in-progress states (`MERGE_HEAD`, `REBASE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`).
- Extracts all three Git index stages directly (`stage 1: Base`, `stage 2: Ours`, `stage 3: Theirs`) so the 3-way editor shows clean ancestor context alongside conflict hunks.
- **Supports per-hunk `Accept Ours`, `Accept Theirs`, `Accept Both`, direct manual editing in Raw mode, conflict counter, `Mark Resolved` (`git add`), binary/delete-modify fallbacks, and `Continue` / `Abort`.**
- **Phase 3 Tauri Commands & Modules Implemented**: `git/merge.rs` and `commands/merge_cmds.rs` exposing `get_conflict_state`, `get_conflict_file`, `resolve_conflict_file`, `use_conflict_side`, `continue_operation`, and `abort_operation`.
- **Phase 4 Tauri Commands & Modules Implemented**: `forge/mod.rs`, `forge/auth.rs`, `forge/github.rs`, `forge/workflow_yaml.rs`, and `commands/forge_cmds.rs` exposing `detect_forge_repo`, `forge_get_auth_status`, `forge_save_pat`, `forge_start_device_flow`, `forge_poll_device_flow`, `forge_logout`, `forge_list_workflows`, `forge_list_runs`, `forge_list_run_jobs`, `forge_get_job_logs`, `forge_dispatch_workflow`, `forge_rerun_workflow`, `forge_rerun_failed_jobs`, `forge_cancel_run`, `forge_list_artifacts`, `forge_download_artifact`, `forge_get_commit_ci_statuses`, `forge_list_local_workflows`, `forge_save_local_workflow`, `forge_get_workflow_templates`, `forge_list_releases`, `forge_create_release`, `forge_update_release`, `forge_delete_release`, `forge_upload_release_asset`, `forge_generate_release_notes`, and `forge_list_packages`.
- **Phase 5 Tauri Commands & Modules Implemented**: `git/blame.rs`, `git/diff.rs` (image diff), `git/graph.rs` (50k-commit lane optimization), `forge/gitlab.rs`, `forge/forgejo.rs`, multi-forge `forge/auth.rs`, `.github/workflows/ci.yml`, and `.github/workflows/release.yml`, exposing `get_working_image_diff`, `get_commit_image_diff`, `get_file_blame`, `forge_get_all_auth_statuses`, `forge_save_provider_pat`, and `forge_logout_provider`.

### 5.4 CI/CD Action Workflows & Package Releases

- **Provider-Agnostic `ForgeProvider` Trait**: Starts with **GitHub** in Phase 4 (auto-detected from `origin` remote URL), architected cleanly to add **GitLab CI** and **Gitea/Forgejo** in Phase 5+ without UI rewrites.
- **Authentication**: GitHub OAuth Device Flow (no client secret embedded in desktop binaries) or Personal Access Token, stored exclusively in the OS Keyring.
- **Action Workflows**:
  - Live workflow runs list with auto-refresh while runs are `queued` or `in_progress`.
  - **Inline CI Status Pips** overlaid directly onto commit rows in the History Graph.
  - Expandable Job DAG / step timeline with streaming **ANSI-colored searchable logs** and step timings.
  - **Dynamic `workflow_dispatch` Runner**: Parses local `.github/workflows/*.yml` `on.workflow_dispatch.inputs` to render typed form controls (dropdowns, booleans, strings, branch selector).
  - Re-run all jobs, Re-run failed jobs, Cancel run, Download build artifacts.
  - Local workflow YAML inspector/editor with visual trigger & job-dependency overview + starter templates (Node, Rust, Python, Docker, Release).
- **Releases & Packages (CI-Driven Publishing)**:
  - SemVer tag assistant (`v1.2.3` with one-click Patch / Minor / Major bump).
  - GitHub Release composer with **auto-generated release notes** from commits since the last tag, drag-and-drop binary asset uploads, and Draft / Pre-release toggles.
  - Published packages viewer (GitHub Packages / GHCR container tags and linked package versions).
  - **CI-Driven Ecosystem Publishing**: Trigger release workflows (`npm`, `cargo`/crates.io, `PyPI`, Docker Hub) via tag push or `workflow_dispatch` so publishing uses CI OIDC Trusted Publishing instead of storing extra registry secrets locally.

### 5.5 Windows & Linux Platform Notes

- **Windows**:
  - Detect `git.exe` via `PATH` and standard install paths (`C:\Program Files\Git\cmd\git.exe`), hiding console windows with `CREATE_NO_WINDOW`.
  - Normalize CRLF/LF cleanly in hunk patch generation and 3-way merge output so staging never introduces phantom line-ending diffs.
  - Note: Local PowerShell execution policy may block `npm.ps1`, so scripts/automation should invoke `npm.cmd`.
  - Note: When building with Visual Studio 18 (newer than Rust 1.98's built-in VS locator), run Cargo/Tauri commands from a Visual Studio Developer shell or invoke `vcvars64.bat` so `link.exe` and Windows SDK libs are on `PATH`/`LIB`.
- **Linux**:
  - Target WebKitGTK (`webkit2gtk-4.1`); package as `.AppImage`, `.deb`, and `.rpm`.
  - Respect `SSH_AUTH_SOCK` and `GNUPGHOME` when spawning `git` subprocesses.

---

## 6. Proposed Project Structure

```text
GitManager/
├── docs/                            # Architecture, UI mock plans, and maintenance docs
├── README.md
├── .gitignore
├── package.json                     # Workspace scripts & deps (React 19, Vite, Tailwind v4, CodeMirror 6)
├── tsconfig.json
├── vite.config.ts
├── index.html
├── src/                             # React 19 + TypeScript Frontend
│   ├── main.tsx
│   ├── App.tsx
│   ├── styles/
│   │   ├── tokens.css               # Slate Foundry (dark) & Drafting Vellum (light) tokens
│   │   └── base.css
│   ├── lib/
│   │   ├── ipc.ts                   # Typed wrappers around Tauri invoke() & listen()
│   │   ├── keybindings.ts           # Global shortcut registry + Command Palette actions
│   │   └── diff.ts                  # Intra-line word diff & hunk selection helpers
│   ├── stores/
│   │   ├── repoStore.ts             # Open repo tabs, active repo, branch/status state
│   │   ├── uiStore.ts               # Active view, sidebar widths, theme, command drawer
│   │   └── ciStore.ts               # Forge auth state, active workflow/run selection
│   ├── components/
│   │   ├── shell/                   # ActivityRail, TopCommandBar, RepoSidebar, GitLogDrawer, CommandPalette
│   │   ├── history/                 # CommitGraphCanvas, CommitRow, CommitDetailPanel, FilterBar
│   │   ├── changes/                 # FileStatusTree, HunkDiffViewer, CommitComposer
│   │   ├── merge/                   # ConflictBanner, ThreeWayMergeEditor, ConflictFileList
│   │   ├── actions/                 # WorkflowList, RunTimeline, AnsiLogViewer, DispatchModal, YamlVisualizer
│   │   └── releases/                # ReleaseList, ReleaseEditor, SemverTagPicker, PackageList
│   └── types/
│       └── ipc.ts                   # Shared TypeScript interfaces mirroring Rust serde DTOs
└── src-tauri/                       # Rust Backend (Tauri v2)
    ├── Cargo.toml                   # tauri v2, git2, notify, reqwest, keyring, serde_yaml, tokio
    ├── tauri.conf.json
    └── src/
        ├── main.rs
        ├── lib.rs                   # Tauri plugin & command registration
        ├── error.rs                 # Structured AppError serialized to frontend
        ├── git/
        │   ├── mod.rs
        │   ├── repository.rs        # Open/discover/clone/init + repo cache
        │   ├── graph.rs             # Topological commit walk + lane layout engine
        │   ├── status.rs            # Working tree status, staged/unstaged/untracked
        │   ├── diff.rs              # File & commit diffs, patch builder for hunk/line staging
        │   ├── cli.rs               # Streaming git CLI runner + Command Log event emitter
        │   ├── branches.rs          # Branch/tag/remote/stash/worktree operations
        │   └── merge.rs             # Conflict state detection, 3-way base/ours/theirs extraction
        ├── watcher/
        │   └── mod.rs               # Debounced fs watcher (.git/HEAD, refs, index, workdir)
        ├── forge/
        │   ├── mod.rs               # ForgeProvider trait + remote URL parser
        │   ├── auth.rs              # OAuth Device Flow + OS Keyring storage
        │   ├── github.rs            # Actions, Runs, Jobs, Logs, Releases, Packages, PRs
        │   └── workflow_yaml.rs     # Parse .github/workflows/*.yml (triggers, inputs, job DAG)
        └── commands/                # Thin #[tauri::command] handlers
            ├── git_cmds.rs
            ├── merge_cmds.rs
            ├── forge_cmds.rs
            └── system_cmds.rs
```

---

## 7. Phased Roadmap

| Phase | Deliverables | Status |
| :--- | :--- | :--- |
| **Phase 1: Foundation, Shell & Git Core** | Tauri v2 scaffold, theme tokens, 4-zone workbench shell, multi-repo tabs, Open/Clone/Init, streaming `git` CLI runner + Log Drawer, file watcher, `Ctrl+K` Command Palette. | Completed |
| **Phase 2: Commit Graph & Daily Git** | Rust DAG lane engine + virtualized History Graph, Commit Detail & Diff, Changes workspace with **hunk & line staging**, Commit Composer (amend, conventional commits, hooks), Branches/Tags/Stashes/Remotes/Worktrees, Interactive Rebase modal. | Completed |
| **Phase 3: Built-in 3-Way Merge Resolver** | Conflict state detection, Git index stage 1/2/3 extraction, 3-Way Merge Editor (Ours/Theirs/Base/Result), per-hunk resolve actions, Continue/Abort banner. | Completed |
| **Phase 4: CI/CD Actions & Releases (GitHub)** | GitHub OAuth Device Flow + Keyring, Actions dashboard, live ANSI log streaming, dynamic `workflow_dispatch` modal, inline graph CI pips, YAML visual inspector, Releases composer (SemVer + changelog + assets), GHCR/Packages view, and CI-driven publish workflow triggers. | Completed |
| **Phase 5: Polish, Packaging & Multi-Forge** | Image diff, blame view, keyboard navigation polish, 50k-commit perf profiling, Windows (`.msi`/`.exe`) + Linux (`.AppImage`/`.deb`/`.rpm`) release workflow, plus **GitLab CI & Gitea/Forgejo** `ForgeProvider` adapters. | Completed |

---

## 8. Verification Plan

### Automated Tests
1. **Rust Unit & Integration Tests** (`cargo test` in `src-tauri/`):
   - Temporary Git repositories via `tempfile` covering DAG lane assignment (linear, branching, octopus/criss-cross merges), hunk/line staging (`git apply --cached`) with LF & CRLF files, and conflict stage 1/2/3 extraction.
   - `.github/workflows/*.yml` parser tests (triggers, `workflow_dispatch` inputs, job `needs` graph).
   - Mocked HTTP tests (`wiremock`) for `GitHubProvider` API responses (runs, logs, releases, rate limits).
2. **Frontend Tests** (`npm.cmd run test` via Vitest + React Testing Library):
   - Virtualized graph row rendering, hunk selection math, conflict resolution state transitions, and dynamic workflow dispatch form generation.
3. **Static & Build Checks**:
   - `npm.cmd run typecheck` (`tsc --noEmit`)
   - `cargo clippy --all-targets -- -D warnings`
   - `npm.cmd run tauri build`

### Manual Verification
1. **Daily Git Walkthrough**: Open a multi-branch repo; stage individual hunks and lines, commit (verifying pre-commit hooks run and appear in the Command Log drawer), create/switch/merge branches, stash with diff preview, and run an interactive rebase.
2. **Conflict Resolution Walkthrough**: Trigger an overlapping 3-hunk merge conflict; resolve via `Accept Ours`, `Accept Theirs`, `Accept Both`, and manual edits; verify `Continue` creates a clean merge commit.
3. **CI/CD & Release Walkthrough**: Connect a GitHub repo via OAuth Device Flow; stream live run logs, trigger a `workflow_dispatch` workflow with inputs, verify inline CI pips on the commit graph, and create a draft GitHub Release with an uploaded asset.
4. **Cross-Platform Smoke Check**: Launch packaged app on Windows (WebView2) and verify Linux `.AppImage`/`.deb` builds.

---

## 9. Completion Summary — Phases 1–5 Complete

All five roadmap phases are complete and verified: Foundation & Shell (Phase 1), Commit Graph & Daily Git (Phase 2), Built-in 3-Way Merge Conflict Resolver (Phase 3), GitHub Actions & Releases (Phase 4), and Image Diff, Git Blame, Keyboard Shortcuts Polish, 50k-Commit DAG Optimization, Cross-Platform CI/Release Workflows, and GitLab CI / Gitea / Forgejo Multi-Forge Adapters (Phase 5).
