import fs from "node:fs";
import type { TestProject } from "vitest/node";

export default function setup(project: TestProject) {
  const dir = String((project.config.provide as Record<string, unknown> | undefined)?.dataDir ?? "");
  return () => { if (dir.includes("assetcrew-test-data-")) fs.rmSync(dir, { recursive: true, force: true }); };
}
