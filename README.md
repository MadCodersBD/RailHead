# Railhead — Desktop Git & CI/CD Manager

A fast, cross-platform desktop Git Manager for **Windows and Linux** designed for everyday Git workflows, interactive commit history visualization, 3-way merge conflict resolution, and CI/CD Action workflow & Release management.

> **Project Status:** Phase 2 Complete — Commit Graph, Surgical Diff Staging & Daily Git Operations. See [docs/implementation-plan.md](./docs/implementation-plan.md) for the full architecture and roadmap.

## Planned Capabilities

- **Daily Git Operations**: Multi-repository tabs, hunk & line-level staging, commit composer (amend, conventional commits, hooks, GPG/SSH signing), branches, tags, stashes, remotes, worktrees, interactive rebase, cherry-pick, and blame.
- **Interactive Commit Graph**: High-performance DAG visualization with deterministic branch lanes, ref pills, search/filter, and inline CI status pips.
- **3-Way Merge Conflict Resolver**: Automatic detection of `MERGE_HEAD` / `REBASE_HEAD` / `CHERRY_PICK_HEAD` / `REVERT_HEAD` with Ours / Theirs / Base / editable Result panes and per-hunk actions.
- **CI/CD Action Workflows & Releases**: Inspect GitHub Actions in Phase 4 (with GitLab CI / Forgejo planned for Phase 5+ via `ForgeProvider`), stream live ANSI job logs, trigger `workflow_dispatch` runs from auto-parsed YAML forms, draft/publish Releases with auto-generated notes & asset uploads, inspect GHCR/Packages, and trigger CI-driven publishing for `npm`, `cargo`/crates.io, `PyPI`, and Docker Hub.

## Confirmed Stack & Platforms

- **Desktop Shell & Backend**: Tauri v2 (Rust + `git2` + `git` CLI hybrid engine + OS Keyring)
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, CodeMirror 6 (follows OS system theme with Slate Foundry dark / Drafting Vellum light toggle)
- **Platforms**: Windows (`.msi`, `.exe`) & Linux (`.AppImage`, `.deb`, `.rpm`)

## Prerequisites

- **Git** (`2.40+`)
- **Node.js** (`20+`) and `npm` (on Windows PowerShell with restricted execution policy, use `npm.cmd` / `npx.cmd`)
- **Rust & Cargo** (`stable`, `rustc` / `cargo`)
- **Platform WebView & Build Tools**:
  - **Windows**: Microsoft Edge WebView2 + Visual Studio C++ Build Tools (run Cargo/Tauri from a Developer Command Prompt or call `vcvars64.bat` if `link.exe` is not on `PATH`)
  - **Linux**: `libwebkit2gtk-4.1-dev`, `libssl-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`

## Development & Testing

```powershell
# Install frontend dependencies
npm.cmd install

# Run the desktop app in development mode
npm.cmd run tauri dev

# Frontend typecheck, unit tests, and production bundle
npm.cmd run typecheck
npm.cmd run test
npm.cmd run build

# Rust tests and linter (from Visual Studio Developer shell on Windows)
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

## Documentation

All architecture, design tokens, UI wireframes, and roadmap updates live in [`docs/`](./docs/README.md):

- [Documentation Index](./docs/README.md)
- [Technical Implementation Plan](./docs/implementation-plan.md)
- [UI Mock Plan & Design System](./docs/ui-mock-plan.md)

### Maintaining Documentation

Documentation is maintained alongside every feature, architectural decision, and UI update. Whenever code, commands, workflows, or UI screens change, update the corresponding document in `docs/` and this `README.md` as part of the same change.
