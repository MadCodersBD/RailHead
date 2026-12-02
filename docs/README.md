# Documentation Index

Welcome to the documentation for **Keel** *(working codename)* — a cross-platform desktop Git Manager for Windows and Linux with built-in CI/CD Action workflow management, 3-way merge conflict resolution, and release/package publishing.

## Documents

- **[Implementation Plan](./implementation-plan.md)** — Name candidates, desktop stack recommendation (Tauri v2 vs Electron), system architecture, hybrid Git engine, deterministic commit graph algorithm, 3-way merge resolver, CI/CD & release integration, phased roadmap, verification strategy, and open decisions.
- **[UI Mock Plan](./ui-mock-plan.md)** — Visual design system (*"Draftsman's Instrument"*), design restraint principles, color & typography tokens (Slate Foundry dark & Drafting Vellum light), ASCII wireframes for all core screens, and keyboard-first shortcuts.

## Documentation Maintenance Policy

Documentation in `docs/` and the root [README.md](../README.md) must be kept continuously synchronized with the codebase:

1. **Architecture & IPC changes**: Update `docs/implementation-plan.md` whenever backend modules, Tauri commands, forge providers, or project structure change.
2. **UI & interaction changes**: Update `docs/ui-mock-plan.md` when adding or modifying views, design tokens, or keyboard shortcuts.
3. **Roadmap progress**: Update phase statuses and checklists in `docs/implementation-plan.md` as milestones are completed and verified.
4. **User-facing setup & usage**: Keep the root `README.md` accurate for prerequisites, build commands, and supported platforms.
