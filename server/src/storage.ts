import { promises as fs } from "node:fs";
import path from "node:path";
import type { OpenFrameDocument, ProjectSummary, SceneNode } from "@openframe/shared";
import { countNodes, createDocument, findNode } from "@openframe/shared";

export const PROJECTS_DIR = process.env.OPENFRAME_PROJECTS_DIR
  ? path.resolve(process.env.OPENFRAME_PROJECTS_DIR)
  : path.resolve(import.meta.dirname, "../../projects");

const EXT = ".openframe.json";
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export function isValidProjectId(id: string): boolean {
  return ID_PATTERN.test(id) && id.length > 0 && id.length <= 120;
}

export function projectPath(id: string): string {
  if (!isValidProjectId(id)) throw Object.assign(new Error("Ungültige Projekt-ID"), { statusCode: 400 });
  return path.join(PROJECTS_DIR, `${id}${EXT}`);
}

export async function ensureProjectsDir(): Promise<void> {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
}

/** Aktuelle unterstützte Dokumentversion. Beim nächsten Schema-Bump hier + in migrateDocument erweitern. */
export const CURRENT_DOCUMENT_VERSION = 1;

/**
 * Migriert ein älteres Dokument schrittweise auf CURRENT_DOCUMENT_VERSION.
 * Aktuell gibt es nur Version 1 (Identität). Neue Schema-Versionen fügen
 * hier ihre Schritte hinzu (z.B. `if (doc.version === 1) { ...; doc.version = 2; }`)
 * und erhöhen CURRENT_DOCUMENT_VERSION.
 */
export function migrateDocument<T extends { version?: number }>(doc: T): T {
  const migrated = doc as T & { version?: number };
  while ((migrated.version ?? 0) < CURRENT_DOCUMENT_VERSION) {
    // Platz für Migrationsschritte älterer Versionen (derzeit keine nötig: v1 ist aktuell).
    migrated.version = CURRENT_DOCUMENT_VERSION;
  }
  return migrated;
}

export function assertDocument(value: unknown): asserts value is OpenFrameDocument {
  if (!value || typeof value !== "object") throw Object.assign(new Error("Ungültiges Dokument"), { statusCode: 400 });
  const doc = value as Partial<OpenFrameDocument>;
  const version = typeof doc.version === "number" ? doc.version : NaN;
  if (Number.isNaN(version) || version < 1) {
    throw Object.assign(new Error(`Ungültige Dokumentversion: ${String(doc.version)}`), { statusCode: 400 });
  }
  if (version > CURRENT_DOCUMENT_VERSION) {
    throw Object.assign(
      new Error(
        `Datei wurde mit einer neueren OpenFrame-Version erstellt (Dokumentversion ${version}, unterstützt: bis ${CURRENT_DOCUMENT_VERSION}). Bitte OpenFrame aktualisieren oder die Datei unverändert lassen.`,
      ),
      { statusCode: 400 },
    );
  }
  migrateDocument(doc as { version?: number });
  if (typeof doc.id !== "string" || !Array.isArray(doc.pages) || doc.pages.length === 0) {
    throw Object.assign(new Error("Dokument benötigt id und mindestens eine Seite"), { statusCode: 400 });
  }
  for (const page of doc.pages) {
    if (!page || typeof page.id !== "string" || !Array.isArray(page.children)) {
      throw Object.assign(new Error("Ungültige Seite im Dokument"), { statusCode: 400 });
    }
  }
  if (typeof doc.activePageId !== "string") throw Object.assign(new Error("activePageId fehlt"), { statusCode: 400 });
  if (!doc.pages.some((page) => page.id === doc.activePageId)) {
    throw Object.assign(new Error(`activePageId verweist auf eine unbekannte Seite: ${doc.activePageId}`), { statusCode: 400 });
  }
  for (const page of doc.pages) validateNodeList(page.children, `Seite "${page.name ?? page.id}"`);
}

const NODE_TYPES = new Set(["frame", "group", "rectangle", "ellipse", "text", "vector", "image"]);

/**
 * Tiefe Node-Validierung (#68): defekte Geometrie/Typen werden beim
 * Speichern/Laden mit Node-ID + Feld abgelehnt, statt im Renderer zu crashen.
 * Bewusst permissiv, wo der Renderer tolerant ist (optionale Felder dürfen fehlen).
 */
function validateNodeList(nodes: unknown[], where: string): void {
  if (!Array.isArray(nodes)) {
    throw Object.assign(new Error(`Ungültige children-Liste in ${where} (erwartet: Array)`), { statusCode: 400 });
  }
  for (const node of nodes) validateNode(node, where);
}

function validateNode(node: unknown, where: string): void {
  const fail = (message: string): never => {
    throw Object.assign(new Error(`Ungültige Node in ${where}: ${message}`), { statusCode: 400 });
  };
  if (!node || typeof node !== "object" || Array.isArray(node)) fail("Eintrag ist kein Objekt");
  const n = node as Record<string, unknown>;
  const idLabel = typeof n.id === "string" && n.id ? `"${n.id}"` : "(ohne ID)";
  if (typeof n.id !== "string" || !n.id) fail(`${idLabel} besitzt keine gültige id`);
  if (typeof n.type !== "string" || !NODE_TYPES.has(n.type)) {
    fail(`Node ${idLabel} besitzt einen ungültigen type: ${String(n.type)}`);
  }
  for (const field of ["x", "y", "width", "height"] as const) {
    const value = n[field];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      fail(`Node ${idLabel} (${String(n.type)}): Feld "${field}" muss eine endliche Zahl sein, war: ${String(value)}`);
    }
    if ((field === "width" || field === "height") && (value as number) < 0) {
      fail(`Node ${idLabel} (${String(n.type)}): Feld "${field}" darf nicht negativ sein`);
    }
  }
  for (const field of ["rotation", "opacity"] as const) {
    if (n[field] !== undefined && (typeof n[field] !== "number" || !Number.isFinite(n[field] as number))) {
      fail(`Node ${idLabel}: Feld "${field}" muss eine endliche Zahl sein`);
    }
  }
  for (const field of ["fills", "strokes", "effects"] as const) {
    if (n[field] !== undefined && !Array.isArray(n[field])) {
      fail(`Node ${idLabel}: Feld "${field}" muss ein Array sein`);
    }
  }
  if (n.cornerRadius !== undefined) {
    if (!n.cornerRadius || typeof n.cornerRadius !== "object" || Array.isArray(n.cornerRadius)) {
      fail(`Node ${idLabel}: cornerRadius muss ein Objekt sein`);
    }
    for (const [key, value] of Object.entries(n.cornerRadius as Record<string, unknown>)) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        fail(`Node ${idLabel}: cornerRadius.${key} muss eine endliche Zahl sein`);
      }
    }
  }
  if (n.text !== undefined) {
    if (!n.text || typeof n.text !== "object" || Array.isArray(n.text)) {
      fail(`Node ${idLabel}: text muss ein Objekt sein`);
    }
    const text = n.text as Record<string, unknown>;
    if (text.content !== undefined && typeof text.content !== "string") {
      fail(`Node ${idLabel}: text.content muss ein String sein`);
    }
  }
  if (n.children !== undefined) validateNodeList(n.children as unknown[], `Node ${idLabel}`);
}

export function summarizeProject(doc: OpenFrameDocument): ProjectSummary {
  return {
    id: doc.id,
    name: doc.name,
    updatedAt: doc.updatedAt,
    nodeCount: doc.pages.reduce((sum, page) => sum + countNodes(page.children), 0),
  };
}

export async function listProjects(): Promise<ProjectSummary[]> {
  await ensureProjectsDir();
  const entries = await fs.readdir(PROJECTS_DIR);
  const projects: ProjectSummary[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(EXT)) continue;
    try {
      const raw = await fs.readFile(path.join(PROJECTS_DIR, entry), "utf8");
      const doc = JSON.parse(raw) as OpenFrameDocument;
      assertDocument(doc);
      projects.push(summarizeProject(doc));
    } catch (error) {
      console.error(`[storage] Überspringe ungültige Datei ${entry}:`, error instanceof Error ? error.message : error);
    }
  }
  return projects.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export async function readProject(id: string): Promise<OpenFrameDocument> {
  const target = projectPath(id);
  let raw: string;
  try {
    raw = await fs.readFile(target, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw Object.assign(new Error(`Projekt ${id} nicht gefunden`), { statusCode: 404 });
    }
    throw error;
  }
  let doc: OpenFrameDocument;
  try {
    doc = JSON.parse(raw) as OpenFrameDocument;
  } catch {
    throw Object.assign(
      new Error(
        `Projektdatei ist beschädigt (kein gültiges JSON): ${target}. Bitte aus Git oder aus projects/.history/<projekt-id>/ wiederherstellen.`,
      ),
      { statusCode: 400 },
    );
  }
  assertDocument(doc);
  return doc;
}

const HISTORY_LIMIT = 20;

/** Sichert den bisherigen Dateistand unter projects/.history/<id>/ (rotierend, zuletzt 20). */
async function snapshotBeforeOverwrite(id: string): Promise<void> {
  const target = projectPath(id);
  let previous: string;
  try {
    previous = await fs.readFile(target, "utf8");
  } catch {
    return; // neues Projekt – nichts zu sichern
  }
  const dir = path.join(PROJECTS_DIR, ".history", id);
  await fs.mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await fs.writeFile(path.join(dir, `${stamp}${EXT}`), previous, "utf8");
  const entries = (await fs.readdir(dir)).filter((e) => e.endsWith(EXT)).sort();
  for (const stale of entries.slice(0, Math.max(0, entries.length - HISTORY_LIMIT))) {
    await fs.unlink(path.join(dir, stale)).catch(() => {});
  }
}

export async function writeProject(id: string, doc: OpenFrameDocument): Promise<OpenFrameDocument> {
  assertDocument(doc);
  await ensureProjectsDir();
  await snapshotBeforeOverwrite(id);
  const normalized: OpenFrameDocument = {
    ...structuredClone(doc),
    id,
    updatedAt: new Date().toISOString(),
  };
  // Atomar schreiben (#30): erst Temp-Datei im selben Verzeichnis (fsync),
  // dann Rename auf den Zielnamen – ein Crash lässt nie eine halb
  // geschriebene Datei am Ziel zurück, höchstens eine alte Temp-Datei.
  const target = projectPath(id);
  const tmp = `${target}.tmp-${process.pid}-${Date.now().toString(36)}`;
  try {
    const handle = await fs.open(tmp, "w");
    try {
      await handle.writeFile(JSON.stringify(normalized, null, 2), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tmp, target);
  } catch (error) {
    await fs.unlink(tmp).catch(() => {});
    throw error;
  }
  return normalized;
}

export const TRASH_DIR = path.join(PROJECTS_DIR, ".trash");
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const TRASH_FILE_PATTERN = /^([a-zA-Z0-9_-]+)__(\d+)\.openframe\.json$/;

function trashFilePath(name: string): string {
  if (!TRASH_FILE_PATTERN.test(name)) {
    throw Object.assign(new Error("Ungültiger Papierkorb-Dateiname"), { statusCode: 400 });
  }
  return path.join(TRASH_DIR, name);
}

/** Alte Papierkorb-Einträge (älter als die Aufbewahrungsfrist) endgültig entfernen (#54). */
export async function cleanupTrash(): Promise<void> {
  let entries: string[];
  try {
    entries = await fs.readdir(TRASH_DIR);
  } catch {
    return;
  }
  const now = Date.now();
  for (const entry of entries) {
    const match = TRASH_FILE_PATTERN.exec(entry);
    if (!match) continue;
    if (now - Number(match[2]) > TRASH_RETENTION_MS) {
      await fs.unlink(path.join(TRASH_DIR, entry)).catch(() => {});
    }
  }
}

export interface TrashItem {
  file: string;
  projectId: string;
  deletedAt: string;
  name: string;
  nodeCount: number;
}

export async function listTrash(): Promise<TrashItem[]> {
  await cleanupTrash();
  await fs.mkdir(TRASH_DIR, { recursive: true });
  const entries = await fs.readdir(TRASH_DIR);
  const items: TrashItem[] = [];
  for (const entry of entries) {
    const match = TRASH_FILE_PATTERN.exec(entry);
    if (!match) continue;
    let name = match[1]!;
    let nodeCount = 0;
    try {
      const doc = JSON.parse(await fs.readFile(path.join(TRASH_DIR, entry), "utf8")) as OpenFrameDocument;
      name = doc.name || name;
      nodeCount = doc.pages?.reduce((sum, page) => sum + countNodes(page.children ?? []), 0) ?? 0;
    } catch {
      /* Metadaten optional – Eintrag bleibt listbar */
    }
    items.push({
      file: entry,
      projectId: match[1]!,
      deletedAt: new Date(Number(match[2])).toISOString(),
      name,
      nodeCount,
    });
  }
  return items.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
}

/** Soft-Delete (#54): Projekt in den Papierkorb verschieben statt endgültig zu löschen. */
export async function deleteProject(id: string): Promise<void> {
  const source = projectPath(id);
  await fs.mkdir(TRASH_DIR, { recursive: true });
  const target = path.join(TRASH_DIR, `${id}__${Date.now()}${EXT}`);
  try {
    await fs.rename(source, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw Object.assign(new Error(`Projekt ${id} nicht gefunden`), { statusCode: 404 });
    }
    throw error;
  }
  await cleanupTrash();
}

/** Ehemaliges Projekt aus dem Papierkorb wiederherstellen (#54). */
export async function restoreTrashItem(file: string): Promise<OpenFrameDocument> {
  const source = trashFilePath(file);
  let raw: string;
  try {
    raw = await fs.readFile(source, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw Object.assign(new Error(`Papierkorb-Eintrag ${file} nicht gefunden`), { statusCode: 404 });
    }
    throw error;
  }
  const doc = JSON.parse(raw) as OpenFrameDocument;
  assertDocument(doc);
  const originalId = TRASH_FILE_PATTERN.exec(file)![1]!;
  let targetId = originalId;
  try {
    await fs.access(projectPath(targetId));
    targetId = await uniqueProjectId(doc.name || originalId);
  } catch {
    /* ID ist frei */
  }
  doc.id = targetId;
  const restored = await writeProject(targetId, doc);
  await fs.unlink(source).catch(() => {});
  return restored;
}

/** Papierkorb-Eintrag endgültig löschen (#54). */
export async function deleteTrashItemPermanently(file: string): Promise<void> {
  try {
    await fs.unlink(trashFilePath(file));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw Object.assign(new Error(`Papierkorb-Eintrag ${file} nicht gefunden`), { statusCode: 404 });
    }
    throw error;
  }
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "design"
  );
}

async function uniqueProjectId(name: string): Promise<string> {
  await ensureProjectsDir();
  const base = slugify(name);
  for (let attempt = 0; attempt < 50; attempt++) {
    const suffix = Math.random().toString(36).slice(2, 7);
    const id = `${base}-${suffix}`;
    try {
      await fs.access(projectPath(id));
    } catch {
      return id;
    }
  }
  return `${base}-${Date.now().toString(36)}`;
}

/** Importiert ein exportiertes Dokument (#56): neue ID, Namens-Kollision via „(importiert)“ kennzeichnen. */
export async function importProject(doc: OpenFrameDocument): Promise<OpenFrameDocument> {
  assertDocument(doc);
  const existing = await listProjects();
  const cleanName = (doc.name?.trim() || "Importiertes Design").slice(0, 120);
  const name = existing.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())
    ? `${cleanName} (importiert)`
    : cleanName;
  const id = await uniqueProjectId(name);
  const copy: OpenFrameDocument = {
    ...structuredClone(doc),
    id,
    name,
    version: CURRENT_DOCUMENT_VERSION,
    createdAt: new Date().toISOString(),
  };
  return writeProject(id, copy);
}

export async function createProject(name: string): Promise<OpenFrameDocument> {
  const cleanName = name.trim() || "Unbenannt";
  const id = await uniqueProjectId(cleanName);
  const doc = createDocument(cleanName);
  doc.id = id;
  return writeProject(id, doc);
}

/* ------------------------------------------------------------------ */
/* Assets (Bilder unter projects/assets)                                */
/* ------------------------------------------------------------------ */

export const ASSETS_DIR = path.join(PROJECTS_DIR, "assets");
const ASSET_PATTERN = /^[a-zA-Z0-9._-]+$/;

export async function ensureAssetsDir(): Promise<void> {
  await fs.mkdir(ASSETS_DIR, { recursive: true });
}

export function assetFilePath(name: string): string {
  if (!ASSET_PATTERN.test(name) || name.includes("..")) {
    throw Object.assign(new Error("Ungültiger Asset-Name"), { statusCode: 400 });
  }
  return path.join(ASSETS_DIR, name);
}

/** Hartes Limit pro Asset (#34) – darüber wird mit klarer Meldung abgelehnt statt unbegrenzt zu speichern. */
export const MAX_ASSET_BYTES = 15 * 1024 * 1024;

export async function saveAsset(originalName: string, data: Buffer): Promise<{ file: string; url: string }> {
  if (!data.length) throw Object.assign(new Error("Leere Bilddaten"), { statusCode: 400 });
  if (data.length > MAX_ASSET_BYTES) {
    throw Object.assign(
      new Error(
        `Bild ist zu groß (${(data.length / 1024 / 1024).toFixed(1)} MB, Limit ${MAX_ASSET_BYTES / 1024 / 1024} MB). Bitte vorher verkleinern/komprimieren (z. B. längste Kante ≤ 4096 px).`,
      ),
      { statusCode: 400 },
    );
  }
  await ensureAssetsDir();
  const ext = path.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, "") || ".png";
  const base =
    path
      .basename(originalName, path.extname(originalName))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "asset";
  const name = `${base}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${ext}`;
  await fs.writeFile(path.join(ASSETS_DIR, name), data);
  return { file: name, url: `/api/assets/${name}` };
}

export async function readAsset(name: string): Promise<Buffer> {
  try {
    return await fs.readFile(assetFilePath(name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw Object.assign(new Error(`Asset ${name} nicht gefunden`), { statusCode: 404 });
    }
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Projekt-Verwaltung                                                  */
/* ------------------------------------------------------------------ */

export async function renameProject(id: string, name: string): Promise<OpenFrameDocument> {
  const clean = name.trim();
  if (!clean) throw Object.assign(new Error("Projektname darf nicht leer sein"), { statusCode: 400 });
  const doc = await readProject(id);
  doc.name = clean;
  return writeProject(id, doc);
}

export async function duplicateProject(sourceId: string, name?: string): Promise<OpenFrameDocument> {
  const source = await readProject(sourceId);
  const copyName = (name?.trim() || `${source.name} Kopie`).slice(0, 120);
  const id = await uniqueProjectId(copyName);
  const copy: OpenFrameDocument = {
    ...structuredClone(source),
    id,
    name: copyName,
    createdAt: new Date().toISOString(),
  };
  return writeProject(id, copy);
}

/* ------------------------------------------------------------------ */
/* Exporte (Kopien unter ./exports)                                     */
/* ------------------------------------------------------------------ */

export const EXPORTS_DIR = process.env.OPENFRAME_EXPORTS_DIR
  ? path.resolve(process.env.OPENFRAME_EXPORTS_DIR)
  : path.resolve(import.meta.dirname, "../../exports");

const EXPORT_FILE_PATTERN = /^[a-zA-Z0-9._@-]+$/;

export async function saveExport(filename: string, data: string): Promise<{ file: string; bytes: number }> {
  const base = path.basename(filename || "export.png");
  if (!EXPORT_FILE_PATTERN.test(base) || base.includes("..")) {
    throw Object.assign(new Error("Ungültiger Export-Dateiname"), { statusCode: 400 });
  }
  const raw = String(data ?? "");
  const base64 = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
  const buffer = Buffer.from(base64, "base64");
  if (!buffer.length) throw Object.assign(new Error("Leere Exportdaten"), { statusCode: 400 });
  await fs.mkdir(EXPORTS_DIR, { recursive: true });
  await fs.writeFile(path.join(EXPORTS_DIR, base), buffer);
  return { file: base, bytes: buffer.length };
}

export function findNodeInDocument(doc: OpenFrameDocument, nodeId: string): SceneNode | null {
  for (const page of doc.pages) {
    const node = findNode(page.children, nodeId);
    if (node) return node;
  }
  return null;
}
