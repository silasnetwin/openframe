<p align="center">
  <img src="app/public/logo.svg" width="96" height="96" alt="OpenFrame logo" />
</p>

<h1 align="center">OpenFrame</h1>

<p align="center">
  <em>Local-first, open-source UI design &amp; prototyping tool with a built-in MCP server for AI agents</em>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/License-Apache%202.0-blue.svg" /></a>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="MCP Ready" src="https://img.shields.io/badge/MCP-Ready-8B5CF6" />
</p>

<p align="center">
  <img src="docs/screenshot-editor.png" alt="OpenFrame editor showing the OpenFrame icon project, designed with the built-in MCP agent" width="100%" />
</p>

OpenFrame is a slim, local alternative to Figma. It runs entirely on your machine, stores designs as plain JSON files, and ships with a Model Context Protocol (MCP) server so AI agents can create and edit designs live on the canvas.

Built with TypeScript, React 19, Vite, Tailwind CSS 4, Fastify and the official MCP SDK.

## Features

### 🔒 100% Local & Privacy-First
- Designs are human-readable `.openframe.json` files in `./projects` – easy to back up, diff and version with Git.
- No account, no cloud, no telemetry. Nothing leaves your machine.
- Autosave after every change, plus a full undo/redo history.

### 🎨 Figma-Style Editor
- Infinite canvas with cursor-anchored zoom, pan, marquee selection, drag & drop and resize handles.
- Nested frames, groups, rectangles, ellipses, text, SVG/vector nodes and **images** (drag & drop, paste, upload or MCP).
- Frame presets for thumbnails & social posts, app icons and UI devices – one click while the frame tool is active.
- Real multi-line text wrapping with font metrics, weights 300–900, letter spacing, line height and alignment.
- Solid, linear and radial gradients; inside/center/outside strokes (light edges); per-corner radii.
- Drop shadows, inner shadows, layer blur and acrylic background blur.
- Figma-dark UI with blue selection frames, frame titles and drill-down selection (double-click or Ctrl/Cmd+click).
- Header project management: switch, rename, duplicate and delete projects (with confirmation).
- Export as SVG, PNG (2×) or JSON.

### 🤖 AI-Native MCP Server
- Built-in MCP server over stdio (`server/src/mcp.ts`) with 12 design tools.
- Realtime WebSocket sync: when the editor is open, agent changes appear instantly on the canvas – with undo history and autosave.
- Works headless too: without the editor, the server applies changes directly to the project file.
- Export frames as high-resolution SVG or PNG straight from the agent.

## Quick Start

Requirements: Node.js 22+ and npm (`engines` in `package.json` enforces this).

```bash
git clone https://github.com/silasnetwin/openframe.git
cd openframe
npm install
npm run dev
```

| URL | Service |
| --- | --- |
| http://localhost:5173 | Editor UI (Vite) |
| http://127.0.0.1:4321 | REST API, WebSocket bridge and MCP backend |

The app creates a starter project on first launch. Draw with `V` (select), `F` (frame), `R` (rectangle), `O` (ellipse), `T` (text) or insert images with `I` – or let an AI agent do it.

### Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Tools | `V` select · `F` frame · `R` rectangle · `O` ellipse · `T` text |
| Insert image | `I` (or drag & drop / paste an image) |
| Fit canvas / zoom to selection | `Shift+1` / `Shift+2` |
| Copy / paste nodes or images | `Strg+C` / `Strg+V` |
| Duplicate selection | `Strg+D` or `Alt`+drag |
| Nudge selection (1 px / 10 px) | Arrow keys / `Shift`+arrow keys |
| Delete selection | `Entf` / `Backspace` |
| Undo / redo | `Strg+Z` / `Strg+Shift+Z` |
| Select all | `Strg+A` |
| Edit selected text | `Enter` or double-click |

Production build (single port, no Vite):

```bash
npm run build
npm start        # http://127.0.0.1:4321
```

## Desktop App (Windows)

No Node.js needed. Download from the [latest GitHub Release](https://github.com/silasnetwin/openframe/releases):

- **`OpenFrame-Setup-<version>.exe`** – installer (creates desktop/start-menu shortcuts), or
- **`OpenFrame-Portable-<version>.exe`** – portable, no installation.

The desktop app starts the local server automatically and opens the editor in its own frameless window.
Its custom titlebar is integrated into the toolbar: drag the header to move the window, double-click to
maximize, and use the window buttons at the top-right. The **“Connect Agent”** button (top-right) turns into
**“Agent Connected”** with the agent’s name as soon as an AI agent connects.
Projects and exports live in `%APPDATA%\OpenFrame\projects` / `%APPDATA%\OpenFrame\exports`.

Build it yourself:

```bash
npm install
npm --prefix desktop install   # Electron + electron-builder (once)
npm run desktop:dev            # build, bundle server, open desktop window
npm run desktop:dist           # builds Setup + Portable .exe into desktop/release/
```

### Connect your agent (one prompt)

Top-right in the editor, click **“Connect Agent”** → **Copy Prompt** → paste it into your AI agent
(OpenCode, Claude, Codex, …). The prompt registers the OpenFrame MCP server with your real local
paths, verifies the connection via `list_projects`, and reports back. A green dot on the button
means an agent is connected; the panel also offers copyable OpenCode / Claude Desktop / generic
MCP config snippets.

> Note: without code signing, Windows SmartScreen may warn on first launch
> (“More info” → “Run anyway”).

## MCP Integration

The MCP server speaks **stdio** with your AI client and connects to the running OpenFrame server over WebSocket. Start the app first (`npm run dev`), then register the server.

**Easiest way:** click **“Connect Agent”** (top-right in the editor) and copy the prompt – it contains the correct absolute paths and config blocks for your machine (works for the desktop app and for a source checkout). The manual snippets below are the same content, generated for this repo.

### OpenCode

A ready-to-use [`opencode.json`](opencode.json) is included in the repository:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "openframe": {
        "type": "local",
        "command": ["node", "--import", "tsx", "server/src/mcp.ts"],
        "environment": {
          "OPENFRAME_URL": "http://127.0.0.1:4321"
        }
      }
    }
  }
}
```

Or add it from the CLI, inside the OpenFrame folder:

```bash
opencode mcp add openframe --env OPENFRAME_URL=http://127.0.0.1:4321 -- node --import tsx server/src/mcp.ts
```

#### Global setup (recommended on Windows)

To use OpenFrame from **any** project folder, register it once in the global config at
`%USERPROFILE%\.config\opencode\opencode.json` (or `~/.config/opencode/opencode.json`) using absolute paths:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "openframe": {
        "type": "local",
        "command": ["node", "--import", "tsx", "C:/path/to/OpenFrame/server/src/mcp.ts"],
        "cwd": "C:/path/to/OpenFrame",
        "environment": {
          "OPENFRAME_URL": "http://127.0.0.1:4321",
          "OPENFRAME_UI_URL": "http://localhost:5173"
        }
      }
    }
  }
}
```

`cwd` makes sure `tsx` resolves from OpenFrame's `node_modules`, no matter which project the agent is running in.
If the local server or the editor UI is not running, the MCP server starts them automatically in the background on the first tool call.

#### MCP server lifecycle & local security

- **Auto-start:** on the first tool call the MCP server probes `GET /api/health`. If an OpenFrame server already answers, it is reused (starting a second MCP server therefore does not start a second backend). If the port answers with something that is not OpenFrame, the MCP server fails with a clear error instead of spawning a duplicate that would crash on the occupied port. Missing server/UI processes are started **detached** (`detached: true`, `unref()`): they intentionally keep running after the MCP client disconnects so the editor stays available – stop them like any other dev server (close the terminal / end the `tsx`/Vite processes). In desktop mode (`OPENFRAME_DESKTOP=1`) no auto-start happens; the desktop app owns the server lifecycle.
- **CORS:** the REST API only allows loopback browser origins (`localhost`/`127.0.0.1`, any port) plus origins listed in `OPENFRAME_CORS_ORIGINS` (comma-separated). Requests without an `Origin` header (MCP server, curl) are treated as local clients.
- **WebSocket hub:** connections from non-loopback origins are rejected (close code 4403, logged). Optionally set `OPENFRAME_HUB_TOKEN` on the server and pass the same value to MCP clients via the `OPENFRAME_HUB_TOKEN` environment variable to require a shared secret for hub connections.
- **Document versions:** `server/src/storage.ts` keeps `CURRENT_DOCUMENT_VERSION` and `migrateDocument()`. Files from newer versions produce a clear “created with a newer OpenFrame version” error instead of a generic failure.

### Claude Desktop

```json
{
  "mcpServers": {
    "openframe": {
      "command": "node",
      "args": ["--import", "tsx", "C:/path/to/OpenFrame/server/src/mcp.ts"],
      "env": { "OPENFRAME_URL": "http://127.0.0.1:4321" }
    }
  }
}
```

### Deep links

Every project-scoped MCP tool returns a direct browser link, and the editor understands these URL parameters:

| URL | Opens |
| --- | --- |
| `http://localhost:5173/?project=<id-or-slug>` | The given project (ID, ID prefix, name or slug) |
| `http://localhost:5173/?project=<id>&frame=<nodeId>` | The project, selects the node and zooms to it |
| `http://localhost:5173/?project=<id>&select=<nodeId>` | The project with the node selected |

### Available tools

| Tool | What it does |
| --- | --- |
| `list_projects` | List local projects |
| `create_project` | Create and activate a project |
| `open_project` | Activate an existing project |
| `get_document` | Read the full scene graph as JSON |
| `create_frame` | Add a frame/artboard to the active page |
| `add_node` | Add frame, rectangle, ellipse, text, vector, group or card – with fills, gradients, effects, radius and text |
| `add_image` | Add an image from a local file path, data URL or Base64 (stored under `projects/assets`) |
| `update_node` | Patch node properties (nested objects merge, arrays replace) |
| `delete_node` | Delete a node and all of its children |
| `add_page` | Add a page to the project |
| `apply_ops` | Apply several scene operations (add/update/delete nodes, pages) atomically in one call – the efficient path for larger changes |
| `export_frame` | Export a frame as SVG or high-resolution PNG to `./exports` |

### Example prompt

> Build a 1440×900 landing page in OpenFrame: a dark hero frame with a glassmorphism card (gradient fill, 24 px radius, soft shadow, background blur), a 48 px headline and three feature tiles. Export the frame as PNG afterwards.

The agent will typically call `create_project` → `create_frame` → several `add_node` calls → `export_frame`.

## Architecture

```
OpenFrame/
├─ app/       React 19 editor UI: canvas, layers, inspector, toolbar
├─ server/    Fastify API, WebSocket hub, project storage, MCP server
├─ shared/    Scene-graph model, ops, geometry, SVG renderer
├─ projects/  Local .openframe.json design files + assets/ (images)
├─ exports/   Generated SVG/PNG exports
└─ opencode.json
```

- **`shared/`** – framework-agnostic types and logic used by both the editor and the server: the scene graph model, immutable operations, hit-testing and the SVG renderer (the same renderer powers the canvas and the exports).
- **`server/`** – Fastify REST API for project files, a WebSocket hub that bridges agents and the editor, and the MCP server exposed over stdio.
- **`app/`** – the React editor. The canvas renders the shared SVG output; the inspector edits the document through the same store that handles undo/redo and autosave.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Server + Vite frontend |
| `npm run dev:server` | Fastify server only (port 4321) |
| `npm run dev:app` | Vite frontend only (port 5173) |
| `npm run build` | Build the frontend |
| `npm start` | Server incl. built frontend |
| `npm run mcp` | Run the MCP server manually |
| `npm run smoke:mcp` | End-to-end MCP smoke test |
| `npm run desktop:dev` | Desktop app (Electron) in a window |
| `npm run desktop:dist` | Build Windows Setup + Portable `.exe` |
| `npm run typecheck` | Type-check all workspaces |
| `npm test` | Unit tests for `shared/` (Vitest) |
| `npm run lint` | ESLint over all workspaces (Prettier config included) |

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and guidelines, and [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Known Limitations & Roadmap

- **Background blur** is rendered in the live editor via `backdrop-filter`; it is omitted from SVG/PNG exports (SVG has no backdrop access). The export panel warns when the exported target contains background blur.
- **Auto layout** reflows children immediately when nodes are added, deleted or resized inside an enabled auto-layout frame (as part of the same undo step); manual positioning inside such a frame is overridden by the layout.
- **Text wrapping** uses exact canvas metrics in the browser; headless exports approximate glyph widths.
- **Rotated nodes**: the selection box and resize handles follow the rotation; west/north resizing on rotated nodes is approximate (the center shift is computed in unrotated coordinates).
- **Images** are stored under `projects/assets` and served by the local server; standalone exports inline them automatically.
- **Single-user editing**: the WebSocket link synchronizes AI agents, not multiple human collaborators.

Planned: multiplayer collaboration, components & variants, a plugin API, and more MCP tools (batch operations, comments).

## License

[Apache License 2.0](LICENSE) – Copyright 2026 OpenFrame contributors.
