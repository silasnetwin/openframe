/**
 * Tests für die revisionsbasierte Nebenläufigkeitsprüfung (#31), den
 * Projekt-Summary-Cache (#78) und die Asset-GC (#33).
 *
 * Wichtig: OPENFRAME_PROJECTS_DIR wird vor dem Import von storage.js auf ein
 * frisches Temp-Verzeichnis gesetzt (Storage liest die Env beim Modul-Load).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createNode } from "@openframe/shared";
import type { OpenFrameDocument } from "@openframe/shared";

let dir: string;
let storage: typeof import("./storage");

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "openframe-revision-"));
  process.env.OPENFRAME_PROJECTS_DIR = dir;
  storage = await import("./storage");
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function addNode(doc: OpenFrameDocument, name: string): OpenFrameDocument {
  doc.pages[0]!.children.push(createNode("rectangle", { name, x: 0, y: 0, width: 12, height: 12 }));
  return doc;
}

async function historySnapshots(projectId: string): Promise<string[]> {
  const historyDir = path.join(dir, ".history", projectId);
  try {
    return (await readdir(historyDir)).filter((f) => f.endsWith(".openframe.json"));
  } catch {
    return [];
  }
}

describe("Revisionen und optimistische Sperre (#31)", () => {
  it("vergibt monoton wachsende Revisionen – auch ohne Zeitstempel-Unterschied", async () => {
    const created = await storage.createProject("Revision Monotonie");
    const id = created.id;

    const first = await storage.writeProject(id, await storage.readProject(id));
    const second = await storage.writeProject(id, await storage.readProject(id));

    expect(first.revision).toBeGreaterThanOrEqual(1);
    expect(second.revision).toBe((first.revision ?? 0) + 1);
    // Der Token ist ein Zähler und ändert sich damit garantiert auch dann,
    // wenn zwei Writes in dieselbe Millisekunde fallen (updatedAt gleich).
    const onDisk = await storage.readProject(id);
    expect(onDisk.revision).toBe(second.revision);
  });

  it("lehnt einen veralteten zweiten Save mit 409 + aktuellem Stand ab und erzeugt keinen History-Snapshot", async () => {
    const created = await storage.createProject("Konflikt Regression");
    const id = created.id;
    const baseRevision = (await storage.readProject(id)).revision ?? 0;

    // Client A und B lesen denselben Stand.
    const docA = addNode(await storage.readProject(id), "A-Node");
    const staleB = addNode(structuredClone(await storage.readProject(id)), "B-Node");

    // A speichert erfolgreich auf Basis der gemeinsamen Revision.
    const savedA = await storage.saveProjectWithRevision(id, docA, baseRevision);
    expect(savedA.revision).toBe(baseRevision + 1);

    // Ein erfolgreicher Save sichert den vorherigen Stand genau einmal.
    const snapshotsAfterA = await historySnapshots(id);
    expect(snapshotsAfterA).toHaveLength(1);

    // B ist veraltet und bekommt einen Konflikt mit aktuellem Serverstand.
    await expect(storage.saveProjectWithRevision(id, staleB, baseRevision)).rejects.toMatchObject({
      statusCode: 409,
      code: "revision_conflict",
      revision: baseRevision + 1,
    });

    // Abgelehnter Save: kein zusätzlicher Snapshot …
    expect(await historySnapshots(id)).toHaveLength(1);

    // … und B's Änderung steht NICHT auf der Platte, A's Änderung schon.
    const afterReject = await storage.readProject(id);
    const names = afterReject.pages[0]!.children.map((n) => n.name);
    expect(names).toContain("A-Node");
    expect(names).not.toContain("B-Node");

    // B lädt neu (bekommt A's Stand), wendet seine Änderung erneut an → beide bleiben.
    const reloaded = await storage.readProject(id);
    expect(reloaded.revision).toBe(baseRevision + 1);
    addNode(reloaded, "B-Node");
    const merged = await storage.saveProjectWithRevision(id, reloaded, reloaded.revision ?? 0);
    expect(merged.revision).toBe(baseRevision + 2);

    const finalDoc = await storage.readProject(id);
    const finalNames = finalDoc.pages[0]!.children.map((n) => n.name);
    expect(finalNames).toContain("A-Node");
    expect(finalNames).toContain("B-Node");
  });

  it("serialisiert parallele Read-Modify-Writes (modifyProject) ohne verlorene Updates", async () => {
    const created = await storage.createProject("Parallel RMW");
    const id = created.id;
    const count = 25;

    await Promise.all(
      Array.from({ length: count }, (_, i) =>
        storage.modifyProject(id, (doc) => {
          doc.pages[0]!.children.push(
            createNode("rectangle", { name: `Parallel-${i}`, x: i, y: 0, width: 8, height: 8 }),
          );
          return doc;
        }),
      ),
    );

    const finalDoc = await storage.readProject(id);
    const added = finalDoc.pages[0]!.children.filter((n) => n.name.startsWith("Parallel-"));
    expect(added).toHaveLength(count);
    expect(finalDoc.revision).toBe(count + 1); // createProject = 1, dann 25 Modifies
  });

  it("erzwingt mit erwarteter Revision null/undefined keine Prüfung (Force/Alt-Clients)", async () => {
    const created = await storage.createProject("Force");
    const id = created.id;
    const doc = await storage.readProject(id);
    doc.name = "Forced";
    const saved = await storage.saveProjectWithRevision(id, doc, null);
    expect(saved.name).toBe("Forced");
    expect(saved.revision).toBeGreaterThan(0);
  });
});

describe("listProjects Cache (#78)", () => {
  it("liefert aktualisierte Zusammenfassungen nach einem Write (mtime/Size-Invalidierung)", async () => {
    const created = await storage.createProject("Cache Name");
    const first = (await storage.listProjects()).find((p) => p.id === created.id);
    expect(first?.name).toBe("Cache Name");

    const doc = await storage.readProject(created.id);
    doc.name = "Cache Name Geaendert"; // andere Länge → andere Dateigröße
    await storage.writeProject(created.id, doc);

    const second = (await storage.listProjects()).find((p) => p.id === created.id);
    expect(second?.name).toBe("Cache Name Geaendert");
  });
});

describe("Asset-GC (#33)", () => {
  it("findet unreferenzierte Assets und entfernt sie; referenzierte bleiben", async () => {
    const stored = await storage.saveAsset("gc-test.png", Buffer.from("fake-png-bytes"));

    const before = await storage.findOrphanAssets();
    expect(before.orphans.map((o) => o.name)).toContain(stored.file);

    // In einem Projektdokument referenzieren → kein Orphan mehr.
    const project = await storage.createProject("Asset Referenz");
    const doc = await storage.readProject(project.id);
    doc.pages[0]!.children.push(
      createNode("image", { name: "Bild", image: { src: `/api/assets/${stored.file}`, fit: "cover" } }),
    );
    await storage.writeProject(project.id, doc);

    const after = await storage.findOrphanAssets();
    expect(after.orphans.map((o) => o.name)).not.toContain(stored.file);

    await storage.deleteAssetFile(stored.file);
    const files = await storage.listAssetFiles();
    expect(files.map((f) => f.name)).not.toContain(stored.file);
  });
});
