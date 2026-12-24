# Changelog

All notable changes to OpenFrame are documented here, following
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Release binaries are
attached to the corresponding [GitHub Releases](https://github.com/silasnetwin/openframe/releases).

## [Unreleased]

### Added
- CI pipeline (typecheck, lint, unit tests, build, MCP smoke test) on every PR/push (#1, #4)
- Unit tests for `shared/` (ops, geometry, renderer snapshot) via Vitest; ESLint + Prettier (#2, #3, #43)
- Dependabot for npm workspaces and GitHub Actions (#27)
- Community files: `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, issue/PR templates (#23)
- Loopback-only CORS allowlist with hard 403 guard for foreign origins; optional hub token via `OPENFRAME_HUB_TOKEN` (#5, #6)
- Document migration path (`migrateDocument`, `CURRENT_DOCUMENT_VERSION`) with a clear newer-version error (#26)
- `apply_ops` as an official MCP tool – several operations atomically in one call (12 tools total) (#21, #22)
- MCP lifecycle hardening: foreign-process-on-port detection instead of blind duplicate start (#28)
- Multi-selection X/Y/W/H in the inspector actually move/scale the selection (#7)
- Auto-layout reflows immediately on add/update/delete, as part of the same undo step (#12)
- Rotated selection frame and handles; resize deltas computed in rotated space (#11)
- 8 px grid snapping while dragging (Shift disables) (#8, partial)
- Export panel warns when the target contains background blur (#13, partial)
- “Export all frames” batch export (#10)
- Resonant project history snapshots on disk (`projects/.history/`, rotating, last 20) (#15, partial)
- Atomic project writes (temp file + fsync + rename) (#30)
- Per-asset size limit (15 MB) with a clear error (#34)
- Project import (`.openframe.json`) via the project menu (#56)
- Project search + sorting (name / last changed / node count) (#53)
- Save errors show message, last-saved time and a retry button (#32)
- WebSocket reconnect with exponential backoff + jitter; offline pill shows the next attempt (#55)
- Performance baseline script (`npm run bench`) (#44)
- MCP negative-case checks in the smoke test (#57)
- `engines: node >=22` in all packages; single-source app version for health endpoint and MCP info (#24, #25)

## [0.3.0] – 2026-12-24

### Changed
- Lightweight desktop build: Chromium locales trimmed, maximum compression, lazy-loaded panels.

## [0.2.3] – 2026-12-24

### Added
- New professional Fluent-style OpenFrame icon.

## [0.2.2] – 2026-12-24

### Added
- Integrated titlebar, agent status list in the editor.

### Changed
- Custom frameless titlebar for the desktop app.

## [0.2.1] – 2026-12-24

### Fixed
- Fluent icon details: arrow SVG tips, tray stroke widths, text fonts and positions.

## [0.2.0] – 2026-12-24

### Added
- Desktop app (Windows Setup + Portable) with release workflow.
- “Connect Agent” prompt button and one-prompt MCP registration.
- Image nodes/assets, project management (switch/rename/duplicate/delete), frame presets, real text wrapping.
- Deep links (`?project=`, `?frame=`), global MCP registration, auto-start of local services from the MCP server.

## [0.1.0]

### Added
- Initial release: local-first design editor (React 19, canvas, layers, inspector), Fastify REST/WebSocket backend, MCP server for AI agents, `.openframe.json` project files, SVG/PNG/JSON export.
