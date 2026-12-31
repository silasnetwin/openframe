<p align="center">
  <img src="app/public/logo.png" alt="OpenFrame Logo" width="200" />
</p>

# OpenFrame

Lokales, Open-Source Design-Tool (Figma-Style) mit Canvas, Inspector und MCP-Integration für KI-Agenten. Deine Designs liegen als `.openframe.json` im Projektordner.

## Schnellstart

```bash
npm install
npm run dev
```

- Editor: `http://127.0.0.1:5173`
- Server/API: `http://127.0.0.1:4321` (`/api/health`)

> Voraussetzung: Node.js 22+ (LTS). Für die Desktop-App zusätzlich der Rust-Toolchain (`rustup`).

## Desktop-App (Windows)

Installer/Portable unter [Releases](https://github.com/silasnetwin/openframe/releases/latest) herunterladen (`OpenFrame-Setup-*.exe` empfohlen). Die App startet den lokalen Server automatisch; Projekte liegen unter `%APPDATA%\OpenFrame\projects`.

- Auto-Update: eingebaut (prüft GitHub Releases, lädt im Hintergrund). Für vertrauenswürdige Windows-Updates muss der Release signiert sein (`WINDOWS_CSC_LINK`/`WINDOWS_CSC_KEY_PASSWORD`).
- Entwicklung lokal: `npm run desktop:dev` · Build: `npm run desktop:dist`

## KI-Agent verbinden (MCP)

Im Editor oben rechts **Connect Agent** klicken und den Prompt kopieren. Der Agent registriert den MCP-Server automatisch (`list_projects` zum Prüfen).

Manuell (OpenCode, `opencode.json` im Repo-Root):

```json
{
  "mcp": {
    "openframe": {
      "type": "local",
      "command": ["node", "C:/ABSOLUTER/PFAD/ZU/openframe/server/scripts/mcp.mjs"],
      "environment": { "OPENFRAME_URL": "http://127.0.0.1:4321" },
      "enabled": true,
      "timeout": 10000
    }
  }
}
```

> `cwd` auf den OpenFrame-Ordner setzen, falls `tsx` nicht gefunden wird. Details/Beispiele: [docs/MCP_PROMPT.md](docs/MCP_PROMPT.md) und [CONTRIBUTING.md](CONTRIBUTING.md).

## Was kann OpenFrame?

- Canvas: Frames/Shapes/Text/Bild, Multi-Select, Gruppieren, Auto-Layout, Snapping/Align & Distribute, Zoom/Pan.
- Styling: Fills/Stroke/Effekte, Farbverläufe, Blend-Modes, Flip, Typografie.
- Export: PNG/SVG/JPG/WEBP/ICO, Qualitätsregler, Metadaten, ZIP (Auswahl/Seite/alle Frames), Copy as PNG/SVG.
- Workflow: Undo/Redo, Autosave mit Revisionsschutz (Konflikt-Dialog), Kommentare, Assets, lokale `.openframe.json`-Projekte.
- MCP: Projekte/Nodes lesen & ändern, `apply_ops`, `export_frame`, Live-Sync über WebSocket.

## Wichtige Shortcuts

| Shortcut | Aktion |
| --- | --- |
| `V` / `R` / `O` / `T` / `K` / `H` | Select / Rechteck / Ellipse / Text / Skalieren / Hand |
| `Strg + D` / `Strg + G` | Duplizieren / Gruppieren |
| `Strg + Z` / `Strg + Shift + Z` | Undo / Redo |
| `Strg + Scroll` / `Strg + 0` / `Strg + 1` | Zoom / Auf Auswahl / 100% |
| `Pfeile` (`Shift` = 10px) | Nudge |

Mehr: [`docs/SHORTCUTS.md`](docs/SHORTCUTS.md)

## Scripts

| Befehl | Zweck |
| --- | --- |
| `npm run dev` | Server + Web-App |
| `npm run build` | Production-Build |
| `npm run typecheck` / `npm run lint` / `npm test` | Qualität |
| `npm run smoke:mcp` | MCP-Smoke-Test |
| `npm run desktop:dist` | Windows Desktop-Build |

## Hinweise

- **Speicherort:** `projects/*.openframe.json` (Desktop: `%APPDATA%\OpenFrame\projects`). Historie/Snapshots: `projects/.history/`, Papierkorb: `projects/.trash/`.
- **Bekannte Grenzen:** Hintergrund-Blur wird nicht in SVG/PNG exportiert; Textumbruch im Headless-Export ist approximiert; Single-User-Editing (MCP-Sync, keine Echtzeit-Kollaboration).
- **Troubleshooting:** Port belegt → anderen Port/Prozess stoppen. MCP verbindet nicht → absolute Pfade + `cwd` prüfen. Details: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache License 2.0](LICENSE) - Copyright 2026 OpenFrame contributors.

## Danksagung

Ein herzlicher Dank geht an [@syphon161](https://github.com/syphon161) für die zahlreichen Issues und Pull Requests. Die sorgfältigen Fehlermeldungen, Verbesserungsvorschläge und Codebeiträge sind eine wertvolle Unterstützung für das Projekt.

Weitere Beiträge sind jederzeit willkommen. Der Ablauf ist in [CONTRIBUTING.md](CONTRIBUTING.md) beschrieben.