import { defineConfig } from "vitest/config";
import os from "node:os";
import path from "node:path";

// Server-Tests dürfen niemals in das echte ./projects des Checkouts schreiben.
// (Einzelne Testdateien können das vor dem dynamischen Storage-Import noch
// auf ein eigenes mkdtemp-Verzeichnis überschreiben.)
process.env.OPENFRAME_PROJECTS_DIR ??= path.join(os.tmpdir(), "openframe-vitest-projects");
process.env.OPENFRAME_EXPORTS_DIR ??= path.join(os.tmpdir(), "openframe-vitest-exports");

export default defineConfig({
  test: {
    include: ["shared/src/**/*.test.ts", "server/src/**/*.test.ts"],
  },
});
