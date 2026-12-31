# Changelog

## 0.5.0


All notable changes to OpenFrame are documented here, following
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Release binaries are
attached to the corresponding [GitHub Releases](https://github.com/silasnetwin/openframe/releases).

## [Unreleased]

### Added
- Optimistic concurrency for project saves (#31): every document carries a monotonic server-side `revision`. `PUT /api/projects/:id` accepts `If-Match` and answers `409 revision_conflict` (with the current server document) instead of silently overwriting a newer stand – the editor shows an adopt/overwrite dialog, MCP/Hub paths get an atomic per-project read-modify-write, and a rejected save creates no history snapshot. `GET`/`PUT` responses expose `ETag`/`X-Revision` headers.
- MCP tool `convert_to_frame` (#157) plus the shared `wrap_in_frame` scene op: wraps a selection into a new frame (single group converts in place), mirroring the editor's Ctrl+Alt+G.
- Asset garbage collection (#33): `npm run cleanup:assets` lists (dry-run) or deletes (`--apply`, 7-day grace by default) assets not referenced by any active document, `.history/` snapshot or trash entry.
- `listProjects` summary cache keyed by mtime+size (#78), so project listing no longer re-parses every project file on each call.
- SVG export metadata (#97): optional `<title>`/`<desc>` plus an RDF Dublin-Core/`xmp:CreatorTool` block (title, description, author when present, created/modified, generator) for editor and MCP exports; the export panel has a metadata toggle (on by default).
- JPG/WEBP quality control per export preset (#128): a quality slider is shown for lossy formats and passed through to the rasterizer (defaults 0.92/0.95).
- “Copy as SVG” in the node context menu (#83), offering `image/svg+xml` plus a plain-text SVG fallback.
- Node blend modes (#69): 16 CSS/SVG blend modes (multiply, screen, overlay, …) selectable in the inspector and rendered in canvas, SVG and raster exports.
- Horizontal/vertical node flipping (#71): `flipH`/`flipV` render as center-anchored negative scale (transform + matrix), with inspector toggle buttons.
- Stroke dash patterns, line caps and line joins (#73): new `Stroke` fields render as `stroke-dasharray`/`stroke-linecap`/`stroke-linejoin`, survive MCP normalization and are editable in the inspector.
- Layers panel search/filter (#82): live filter by name/type with ancestor context, match highlighting, `X/Y` count and an empty state.
- Selection breadcrumb (#87): `Page › Frame › Group › Node` overlay above the canvas; clicking a segment selects that node (page segment clears selection).
- Visible `:focus-visible` accent ring and missing control labels (#51/#133/#158): layer rows carry `title`/`aria-label`, the collapse button exposes `aria-expanded`, switches and the HEX field have accessible names.
- ZIP export (#122): export the current selection, the active page or all frames as a ZIP archive (respects the selected presets/formats and naming). 
- Align/distribute actions (#8): align left/center/right/top/middle/bottom and distribute horizontally/vertically for multi-selection (context menu, undoable).
- Desktop auto-updater (#45): packaged app checks GitHub Releases on startup, downloads updates in background, and offers restart-to-install; manual "Nach Updates suchen…" menu item and preload/IPC hooks included (NSIS update metadata `latest.yml` is published by the release workflow).

### Fixed
- Headless `apply_ops` queue could silently drop operations requested while another task was running for the same project; the read-modify-write now runs through one serialized per-project lock in the storage layer (#31).
- TypeScript 7 dependency PRs (#188/#189/#191) are blocked upstream by `typescript-eslint`'s peer range (`<6.1.0`); the major is ignored in Dependabot until the ecosystem supports TS 7, while 6.x minor/patch updates continue.

## [0.4.0] – 2026-12-31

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
- MCP tools for project rename/duplicate/delete and page rename/delete (17 tools total) (#66)
- `move_node` / `move_page` scene ops (reorder + reparent via agent/`apply_ops`) (#67)
- Deep document validation in `assertDocument` with node/field-specific errors (#68)
- Trash for deleted projects: soft-delete, restore, permanent delete, 30-day retention (#54)
- Desktop log file (`%APPDATA%\OpenFrame\logs\openframe.log`) incl. crash handlers and server output (#46)
- Seven more MCP tools (24 total): `list_pages`, `rename_node`, `duplicate_node`, `duplicate_page`, `move_node`, `reorder_node` (front/back), `import_project` (#137, #140, #145, #147, #152, #163, #171)
- Standard zoom shortcuts Ctrl/Cmd + `+`/`-`/`0` (plus numpad); browser zoom suppressed while focused on the app (#84)
- Security response headers for all routes: CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (#79)
- Graceful shutdown on SIGINT/SIGTERM: in-flight requests/writes drain, forced exit after 8 s (#77, #185)
- Desktop window geometry (position, size, maximized) persisted to `userData/window-state.json`, with off-screen-monitor validation (#98, #178)
- CI: production dependency audit (`npm audit --omit=dev --audit-level=high`), uploadable full audit JSON artifact, version-consistency check, and a desktop server-bundle build check (#80, #85, #100, #176)
- `npm run version:sync` / `version:check` to keep all five package versions aligned from the root (#80)

### Fixed
- Inner-shadow SVG filter rendered as an outer shadow (or was hidden under opaque fills): corrected alpha-mask recipe and merge order so inset shadows render as real inner shadows
- Long unbroken words in text now wrap character-by-character instead of overflowing (#786f13e from #70)
- Copy/paste and duplicate preserve the original parent (children no longer jump to the page root); nested multi-selection is de-duplicated via top-level selection
- Toolbar SVG/PNG export now uses the same `resolveExportTarget` path as the inspector, so multi-selection exports the selection instead of only the first node
- Inspector number inputs re-sync their draft after min/max clamping and commit on blur; inspector controls gained ARIA wiring (`aria-expanded/controls`, `aria-pressed`, labels)
- Headless `apply_ops` runs are serialized per project, preventing lost updates from parallel agent requests; the per-project queue no longer creates an unhandled rejection that could crash the server
- `OPENFRAME_WS_TIMEOUT` is validated and clamped to 1–60 s; invalid values fall back to 20 s
- Hex color parser now handles `#rgb`/`#rgba`/`#rrggbb`/`#rrggbbaa` explicitly with correct alpha scaling

### Changed
- Dependabot updates merged: GitHub Actions (checkout/setup-node v7, action-gh-release v3), concurrently 10, Vitest 5, Electron 45 (desktop smoke-tested)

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
