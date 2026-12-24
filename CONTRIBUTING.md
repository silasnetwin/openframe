# Contributing to OpenFrame

Thanks for helping improve OpenFrame! This is a local-first tool: no account, no telemetry, designs are plain `.openframe.json` files.

## Setup

Requirements: **Node.js 22+** and npm. Check with `node --version`.

```bash
git clone https://github.com/silasnetwin/openframe.git
cd openframe
npm install
npm run dev        # editor at http://localhost:5173, server at http://127.0.0.1:4321
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Server + Vite editor |
| `npm run typecheck` | Type-check all workspaces (`shared`, `server`, `app`) |
| `npm test` | Unit tests for `shared/` (Vitest) |
| `npm run lint` | ESLint over all workspaces |
| `npm run build` | Production frontend build |
| `npm run smoke:mcp` | End-to-end MCP smoke test (server must be running) |
| `npm run desktop:dev` / `desktop:dist` | Electron desktop app (Windows) |

CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests, build and the MCP smoke test on every PR and push to `main` — please make sure they pass locally first.

## Code guidelines

- TypeScript everywhere; `shared/` is framework-agnostic logic used by both editor and server. Keep DOM/browser APIs out of `shared/`.
- Document changes go through the ops in `shared/src/ops.ts` (`applyOps`) so editor, undo/redo and MCP agents share one path.
- If you change the document schema, bump the version handling in `server/src/storage.ts` (`CURRENT_DOCUMENT_VERSION` + `migrateDocument`) and add/extend a test.
- New MCP tools: register them in `server/src/mcp.ts`, add them to the README tool table, and keep the smoke test meaningful.
- Prefer small, focused PRs with a clear description of what changed and why. Include screenshots for UI changes.

## Reporting bugs / requesting features

Use the issue templates. For security issues, see [SECURITY.md](SECURITY.md) — please do not open a public issue.
