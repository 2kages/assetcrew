import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Tests never touch the studio's real data folder: chat sessions, sandboxes and thumbs go to a temp dir, removed after the run.
const data = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-test-data-"));
export default defineConfig({
  // testTimeout: image tests are slow on small CI runners.
  test: { testTimeout: 20_000, dir: "../..", include: ["apps/server/test/**/*.test.ts", "plugins/*/test/**/*.test.ts"], env: { ASSETCREW_DATA: data }, globalSetup: ["./test/global-setup.ts"], provide: { dataDir: data } },
});
