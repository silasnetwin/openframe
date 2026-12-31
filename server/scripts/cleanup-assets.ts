/**
 * Asset-GC: listet oder löscht Bilder, die in keinem Projektdokument mehr
 * referenziert werden (#33).
 *
 * Referenzscan umfasst aktive Projekte, `.history/`-Snapshots und den
 * Papierkorb (`.trash/`), damit keine Dateien gelöscht werden, die eine
 * Wiederherstellung oder einen alten Stand noch braucht.
 *
 *   npm run cleanup:assets                      # Dry-Run: nur auflisten
 *   npm run cleanup:assets -- --apply           # löschen (Standard: älter als 7 Tage)
 *   npm run cleanup:assets -- --apply --grace-days 0
 *
 * Ohne `--apply` wird nie etwas gelöscht.
 */
import { deleteAssetFile, findOrphanAssets } from "../src/storage.js";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const graceIndex = process.argv.indexOf("--grace-days");
const graceDays = graceIndex >= 0 ? Number(process.argv[graceIndex + 1]) : apply ? 7 : 0;
const minAgeMs = Number.isFinite(graceDays) && graceDays > 0 ? graceDays * 86_400_000 : 0;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

const report = await findOrphanAssets();
const candidates = report.orphans.filter((asset) => asset.mtimeMs <= Date.now() - minAgeMs);
const skippedByGrace = report.orphans.length - candidates.length;

console.log(`\nAsset-GC (#33)`);
console.log(`  gescannte Projektdateien : ${report.scannedProjects}`);
console.log(`  referenzierte Assets     : ${report.referencedCount}`);
console.log(`  verwaiste Assets         : ${report.orphans.length}`);
if (skippedByGrace > 0) console.log(`  davon in Schonfrist      : ${skippedByGrace} (jünger als ${graceDays} Tage)`);

if (!report.orphans.length) {
  console.log("\nKeine verwaisten Assets – alles sauber.\n");
  process.exit(0);
}

let freed = 0;
for (const asset of candidates) {
  console.log(
    `  ${apply ? "Lösche" : "Würde löschen"}: ${asset.name}  (${formatBytes(asset.sizeBytes)}, ${asset.ageDays.toFixed(1)} Tage alt)`,
  );
  if (apply) {
    await deleteAssetFile(asset.name);
    freed += asset.sizeBytes;
  }
}

if (!apply) {
  const total = candidates.reduce((sum, a) => sum + a.sizeBytes, 0);
  console.log(
    `\nDry-Run: ${candidates.length} Datei(en) (${formatBytes(total)}) wären löschbar. ` +
      `Mit --apply tatsächlich entfernen${graceDays > 0 ? ` (nur älter als ${graceDays} Tage)` : ""}.\n`,
  );
} else {
  console.log(`\nFertig: ${candidates.length} Datei(en) gelöscht, ${formatBytes(freed)} freigegeben.\n`);
}
