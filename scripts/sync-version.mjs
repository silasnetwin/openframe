#!/usr/bin/env node
/**
 * Versions-Synchronisation (#80):
 * Die Root-package.json ist die einzige manuell gepflegte Version. Dieses
 * Skript überträgt sie auf alle Workspace-Pakete (shared/server/app) und die
 * Desktop-App. Mit `--check` wird nur geprüft (CI), ob alle übereinstimmen.
 *
 * Nutzung:
 *   node scripts/sync-version.mjs          # synchronisieren + schreiben
 *   node scripts/sync-version.mjs --check  # nur prüfen, Exit 1 bei Drift
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checkOnly = process.argv.includes("--check");

const rootPkgPath = path.join(root, "package.json");
const rootPkg = JSON.parse(readFileSync(rootPkgPath, "utf8"));
const version = rootPkg.version;

const targets = [
  "shared/package.json",
  "server/package.json",
  "app/package.json",
  "desktop/package.json",
];

let drift = false;
for (const rel of targets) {
  const file = path.join(root, rel);
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  if (pkg.version === version) {
    console.log(`✓ ${rel} (${pkg.version})`);
    continue;
  }
  drift = true;
  if (checkOnly) {
    console.error(`✗ ${rel}: ${pkg.version} ≠ root ${version}`);
  } else {
    pkg.version = version;
    writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n", "utf8");
    console.log(`→ ${rel}: auf ${version} gesetzt`);
  }
}

if (drift && checkOnly) {
  console.error("\nVersions-Drift erkannt. Bitte `npm run version:sync` ausführen.");
  process.exit(1);
}
if (!checkOnly) console.log(`\nAlle Pakete auf Version ${version} synchronisiert.`);
