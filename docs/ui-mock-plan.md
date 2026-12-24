# Railhead — UI Mock Plan & Visual Design System

> **Companion to:** [Implementation Plan](./implementation-plan.md)  
> **Aesthetic Direction:** *"Draftsman's Instrument"*  
> **Theme Behavior:** Follows OS system theme automatically, with manual toggle between **Slate Foundry** (dark) and **Drafting Vellum** (light)

---

## 1. Visual Identity & Design Principles

A daily Git client sits open for 8 hours a day alongside an IDE. The commit graph and code diffs are the heroes; the surrounding chrome should recede like a calibrated drafting instrument (closer to Zed, Fork, or Sublime Merge than card-heavy SaaS dashboards).

- **Signature Visual Element**: The **Rail Graph** — geometrically snapped vertical commit tracks with smooth cubic-bezier branch junctions, crisp inline CI status pips on commit nodes, and a color-blind-safe Okabe-Ito-inspired lane palette.
- **Design Restraint & Self-Critique**:
  - *Avoided*: Generic dark `#0B0B0B` + neon green/purple gradients, decorative rounded SaaS cards with muddy drop shadows, ALL-CAPS tracked eyebrows above every section, and vague icon-only toolbars.
  - *Chosen instead*: Structural `1px` hairline splits that separate workspace panes cleanly, calm slate surfaces for low eye fatigue, sentence-case active-voice labels (`Stage hunk`, `Run workflow`, `Publish release`), and motion reserved strictly for user feedback or live running CI rings.

---

## 2. Design Tokens

### 2.1 Color Palette — Follow OS System Theme ("Slate Foundry" Dark / "Drafting Vellum" Light)

| Token | Dark (`Slate Foundry`) | Light (`Drafting Vellum`) | Role |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#14171A` | `#F7F8FA` | Primary graph, diff & editor canvas |
| `--bg-surface` | `#1B1F24` | `#EEF1F5` | Sidebar, inspector, top/bottom bars |
| `--bg-elevated` | `#232931` | `#E4E9F0` | Active row, hover states, popovers |
| `--border-hairline` | `#2D3540` | `#D6DCE4` | 1px structural dividers |
| `--ink-primary` | `#E6ECF2` | `#192028` | Commit subjects, code, primary labels |
| `--ink-secondary` | `#8E9BA8` | `#52606D` | Authors, timestamps, file paths |
| `--accent-primary` | `#3B8EEA` | `#1F6FD6` | Primary CTAs, active tab, focused lane |
| `--sem-added` | `#3FB978` | `#1E8E5A` | Diff additions, CI passed, resolved hunk |
| `--sem-removed` | `#E05D5D` | `#CC3D3D` | Diff deletions, CI failed, conflict alert |
| `--sem-warn` | `#E2A83B` | `#B87A14` | Modified files, merge conflicts, draft release |

### 2.2 Graph Lane Palette (Color-Vision Safe)

- Cobalt `#3B8EEA`
- Sage `#3FB978`
- Ochre `#E2A83B`
- Coral `#E06C75`
- Teal `#38B2AC`
- Lavender `#A78BFA`

### 2.3 Typography

- **UI Chrome**: `IBM Plex Sans` (13px body, 12px dense list rows, 15px view headers; crisp legibility and technical warmth).
- **Code / Diffs / SHAs / Logs**: `JetBrains Mono` (12.5px, `font-variant-numeric: tabular-nums` so commit SHAs, line numbers, and timestamps align vertically to the pixel).

---

## 3. Screen Wireframes

### History branch filter

The branch filter is a searchable dropdown: type to narrow local and remote branches, arrow keys and Enter to pick, Escape to close.

### Sidebar groups

Local branches, Remotes, Stashes, Tags and Worktrees each scroll on their own and share the sidebar height (a short list only takes what it needs). Drag the divider between two open groups, or focus it and use the arrow keys, to change their shares; the choice is remembered.

### Publishing a branch (top bar)

A chip beside the current branch shows `Not published` or `→ origin/branch`; clicking it opens the publish / change-upstream dialog (remote, remote branch, the command it will run, Stop tracking). For an unpublished branch the Push button reads Publish, and Push or Sync open the same dialog. Unpublished branches carry a cloud-off icon in the sidebar, and New branch offers "Publish after creating" (off by default).

### Screen 1: Main Shell & Commit History Graph (`History`)

Left 44px Activity Rail switches workspaces; collapsible 220px Repo Sidebar holds refs; center holds virtualized Rail Graph; bottom split holds Commit Inspector & Diff.

```text
+----------------------------------------------------------------------------------------------------------+
| [Railhead]  [ my-api * ] [ web-app ] [ + ]    Branch: feat/oauth-flow   [Fetch] [Pull v2] [Push ^1] [⌘K] |
+----+---------------------+-------------------------------------------------------------------------------+
|    | REPOSITORY          | Filter: [ Search message, author, SHA, path...      ] [All Branches v] [CI v] |
| H* |  Branches (local)   +-------------------------------------------------------------------------------+
|    |   * feat/oauth-flow | GRAPH       COMMIT SUBJECT                       CI   AUTHOR      AGE     SHA |
| C  |     main       v2   |  *          [HEAD][feat/oauth-flow] Add device.. (o)  Sudhananda  4m   a91f3c |
| (3)|     fix/crlf-patch  |  |\         Merge branch 'main' into feat/oauth  (v)  Sudhananda  2h   7c2e10 |
|    |  Remotes (origin)   |  | *        [origin/main][main] Fix token cache  (v)  Alex        5h   4b8d01 |
| A  |     origin/main     |  * |        Persist keyring token on Linux       (x)  Sudhananda  6h   9e11a4 |
|    |     origin/release  |  |/         [v0.4.0] Wire GitHub Actions client  (v)  Sudhananda  1d   3d02f8 |
| R  |  Stashes (2)        |  *          Initial Tauri v2 hybrid engine       (v)  Sudhananda  2d   1a9b4c |
|    |   stash@{0} WIP UI  +-------------------------------------------------------------------------------+
| M  |  Tags (6)           | Commit a91f3c  Add device flow OAuth login       [Checkout] [Cherry-pick] ... |
|    |   v0.4.0            | Sudhananda <dev@...>  •  4m ago  •  CI: CI / build-linux passed, test running |
|    |  Worktrees (1)      +---------------------------+---------------------------------------------------+
|    |                     | Changed Files (4)         | src-tauri/src/forge/auth.rs      [Unified | Split]|
|    |                     |  M src-tauri/.../auth.rs  |  42   pub async fn poll_device_token(...) {       |
|    |                     |  A src-tauri/.../gh.rs    |  43 -   let token = load_legacy_file()?;          |
|    |                     |  M src/lib/ipc.ts         |  43 +   let token = keyring::get_secret(USER)?;   |
|    |                     |  D scripts/old_auth.sh    |  44     Ok(token)                                 |
+----+---------------------+---------------------------+---------------------------------------------------+
| [>_] git fetch origin --prune (0.4s)   •   Branch clean? No (3 changed)   •   GitHub: Connected          |
+----------------------------------------------------------------------------------------------------------+
  Rail Key: H=History, C=Changes (badge 3), A=Actions, R=Releases, M=Merge (auto-highlights on conflict)
  CI Pips:  (v)=Passed (green), (x)=Failed (red), (o)=Running (pulsing blue ring)
```

---

### Screen 2: Working Tree Changes & Surgical Staging (`Changes`)

Split into Unstaged / Staged file lists + Commit Composer on the left, and Hunk/Line-interactive Diff Viewer on the right.

```text
+----+---------------------------+-------------------------------------------------------------------------+
| H  | Unstaged Changes (2) [All]| src-tauri/src/git/diff.rs              [Unified | Split] [Whitespace]   |
|    |  [ ] M src-tauri/.../diff |                                                                         |
| C* |  [ ] ? src/lib/diff.ts    | @@ -84,7 +84,9 @@ impl DiffEngine      [Stage Hunk] [Discard Hunk]      |
| (3)|                           |  84    let mut patch = String::new();                                   |
|    | Staged Changes (1)  [None]|  85    for line in selected_lines {                                     |
| A  |  [x] M src/App.tsx        |  86 -      patch.push_str(&line.raw);            [Stage Line]           |
|    |                           |  86 +      let norm = normalize_eol(&line.raw);  [Stage Line]           |
| R  |---------------------------|  87 +      patch.push_str(&norm);                [Stage Line]           |
|    | Commit Composer           |  88    }                                                                |
| M  | [feat v] (scope) [Amend]  |                                                                         |
|    | +-----------------------+ | @@ -120,4 +122,6 @@ fn parse_hunks      [Stage Hunk] [Discard Hunk]     |
|    | | Normalize CRLF in ... | | 120    let hunks = parse_unified(raw)?;                                 |
|    | |                  48/50| | 121 +  debug_assert!(!hunks.is_empty());                                |
|    | +-----------------------+ | 122    Ok(hunks)                                                        |
|    | | Optional body...      | |                                                                         |
|    | +-----------------------+ |                                                                         |
|    | [v] GPG Sign   [Commit]   |                                                                         |
+----+---------------------------+-------------------------------------------------------------------------+
```

---

### Screen 3: Built-in 3-Way Merge Conflict Resolver (`Merge`)

Top conflict banner tracks progress across conflicted files. Top panes show Ours vs Theirs (with Base toggle); bottom pane is the live editable Result with per-hunk one-click resolution.

```text
+----------------------------------------------------------------------------------------------------------+
| [!] MERGE IN PROGRESS: merging 'main' into 'feat/oauth-flow'  —  1 of 3 files resolved  [Continue] [Abort]
+----+--------------------+--------------------------------------------------------------------------------+
| H  | Conflicted (2)     | src-tauri/src/forge/github.rs    [Show Base]  Conflict 1 of 2  [< Prev] [Next >]|
| C  |  ! github.rs  (2)  +---------------------------------------+----------------------------------------+
| A  |  ! ipc.ts     (1)  | OURS (feat/oauth-flow)                | THEIRS (main)                          |
| R  |                    | 112   let timeout = Duration::secs(30)| 112   let timeout = Duration::secs(15) |
| M* | Resolved (1)       | 113   client.with_device_auth(token)  | 113   client.with_retry_policy(3)      |
| (2)|  v auth.rs         | 114       .send().await?              | 114       .send().await?               |
|    |                    +---------------------------------------+----------------------------------------+
|    |                    | RESULT (Editable)    [Accept Ours] [Accept Theirs] [Accept Both] [Mark Resolved]|
|    |                    | 112   let timeout = Duration::secs(30);                                        |
|    |                    | 113   client.with_device_auth(token)                                           |
|    |                    | 114       .with_retry_policy(3)                                                |
|    |                    | 115       .send().await?                                                       |
+----+--------------------+--------------------------------------------------------------------------------+
```

---

### Screen 4: CI/CD Action Workflows & Live Log Inspector (`Actions`)

Manage GitHub Actions runs, stream ANSI logs, re-run/cancel jobs, dispatch workflows with parsed inputs, or inspect/edit `.github/workflows/*.yml`.

```text
+----+-----------------------+-----------------------------------------------------------------------------+
| H  | WORKFLOWS             | ci.yml — Build & Test            [Run workflow v] [Edit YAML] [Refresh]     |
| C  |  All Workflows        +-----------------------------------------------------------------------------+
| A* | * ci.yml          (o) | RECENT RUNS                                                                 |
|    |   release.yml     (v) |  (o) #142 Add device flow OAuth     feat/oauth-flow   2m14s  [Cancel]       |
| R  |   docker-ghcr.yml (x) |  (v) #141 Fix token cache           main              4m02s  [Re-run]       |
| M  |                       |  (x) #140 Persist keyring on Linux  feat/oauth-flow   1m48s  [Re-run failed]|
|    | [+ New from template] +------------------------+----------------------------------------------------+
|    |                       | JOBS (#142)            | LOGS: test-linux > Run cargo test     [Search Log] |
|    |                       |  (v) lint-frontend 34s |  [00:12]   Compiling railhead-core v0.4.0          |
|    |                       |  (v) build-windows 2m  |  [00:41]   Running unittests src/lib.rs            |
|    |                       |  (o) test-linux   1m12 |  [00:42]   test git::graph::lane_merge ... ok      |
|    |                       |    v Checkout      3s  |  [00:42]   test git::diff::crlf_stage ... ok       |
|    |                       |    v Setup Rust   18s  |  [00:43]   test forge::yaml::parse_inputs ... ok   |
|    |                       |    o cargo test   51s  |  > Streaming live...             [Jump to Error]   |
|    |                       |  ARTIFACTS (2)         |                                                    |
|    |                       | railhead-x64.msi   [v] |                                                    |
+----+-----------------------+------------------------+----------------------------------------------------+
```

#### Dynamic `Run workflow` Modal

Auto-generated from `.github/workflows/*.yml` `on.workflow_dispatch.inputs`:

```text
+-------------------------------------------------------+
| Run workflow: release.yml                         [X] |
+-------------------------------------------------------+
| Branch / Tag:  [ main                             v ] |
| target_env:    [ production                       v ] |
| dry_run:       [ ] Do not publish packages            |
| release_note:  [ Hotfix for Linux keyring           ] |
|                                                       |
|                        [ Cancel ]  [ Run workflow ]   |
+-------------------------------------------------------+
```

---

### Screen 5: Releases & Package Manager (`Releases`)

Unified view for SemVer tagging, GitHub Releases with auto-generated changelogs + asset uploads, and published package versions.

```text
+----+-----------------------+-----------------------------------------------------------------------------+
| H  | RELEASES & PACKAGES   | New Release                                       [Save Draft] [Publish]    |
| C  |  Releases             +-----------------------------------------------------------------------------+
| A  |   * Draft: v0.5.0     | Tag: [ v0.5.0 ]  Bump from v0.4.0: [+Patch] [+Minor] [+Major]   Target: main|
| R* |     v0.4.0  Latest    | Title: [ v0.5.0 — OAuth Device Flow & 3-Way Merge Resolver                ] |
| M  |     v0.3.1            |                                                                             |
|    |                       | Release Notes                           [Auto-generate from 14 commits]     |
|    |  Packages (GHCR/npm)  | +-------------------------------------------------------------------------+ |
|    |  railhead-cli  0.4.0  | | ## What's Changed                                                       | |
|    |  railhead-img  0.4.0  | | - Add GitHub OAuth device flow login (#48)                              | |
|    |                       | | - Fix CRLF line-ending normalization during hunk staging (#45)          | |
|    |                       | +-------------------------------------------------------------------------+ |
|    |                       | Assets  (Drop .msi / .AppImage / .deb files here or [Attach from CI #142])  |
|    |                       | railhead_0.5.0_x64.msi (11.8 MB)[x] railhead_0.5.0_amd64.AppImage (13.1 MB) |
|    |                       | [ ] Mark as pre-release   [x] Trigger release.yml workflow on tag push      |
+----+-----------------------+-----------------------------------------------------------------------------+
```

---

## 4. Keyboard-First Map

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+K` | Command Palette (switch repos, checkout branch, run any Git or CI action) |
| `Ctrl+1` .. `Ctrl+5` | Jump directly to History / Changes / Actions / Releases / Merge |
| `Space` | Stage / unstage selected file or hunk |
| `Ctrl+Enter` | Commit staged changes |
| `Ctrl+Shift+P` | Push current branch |
| `Ctrl+Shift+F` | Fetch all remotes |
| `J` / `K` | Navigate commits, files, or conflict hunks |
| `Alt+1` / `Alt+2` / `Alt+3` | Accept Ours / Accept Theirs / Accept Both in Merge view |
| `Ctrl+\`` | Toggle bottom Git Command Log drawer |
