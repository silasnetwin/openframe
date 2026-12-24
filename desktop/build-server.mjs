/**
 * Bündelt Server + MCP-Server zu je einer .mjs-Datei für die Desktop-App.
 * Aufruf: node desktop/build-server.mjs  (von npm run desktop:bundle)
 */
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(desktopDir, "..");
const outdir = path.join(desktopDir, "dist-server");

const shared = {
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  logLevel: "info",
  // Optionale native ws-Beschleuniger sind nicht nötig.
  external: ["bufferutil", "utf-8-validate"],
  // CJS-Dependencies (Fastify/MCP-SDK) brauchen im ESM-Bundle ein require.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
};

await build({
  ...shared,
  entryPoints: [path.join(root, "server/src/index.ts")],
  outfile: path.join(outdir, "server.mjs"),
});
await build({
  ...shared,
  entryPoints: [path.join(root, "server/src/mcp.ts")],
  outfile: path.join(outdir, "mcp.mjs"),
});
console.log(`[desktop] Server-Bundle gebaut: ${outdir}`);
