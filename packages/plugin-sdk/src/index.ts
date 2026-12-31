// @assetcrew/plugin-sdk — what a plugin's server entry imports. Contract: docs/plugins.md.
// External plugins import it by package name; the studio's plugin loader links it into each plugin folder.
export type * from "../../schema/src/index.ts";
export type * from "./types.ts";
import type { PluginServerEntry, ToolDef } from "./types.ts";

/** Typed identity: `export default definePlugin((ctx) => { … })`. */
export const definePlugin = (fn: PluginServerEntry): PluginServerEntry => fn;
/** Typed identity for a tool definition. */
export const defineTool = (def: ToolDef): ToolDef => def;

// Helpers for adapters (read game files, cached by mtime) and tools (run programs, images).
export { exists, expandHome, ls, natural, readCached, readJson, readJsonl, readYaml, safeJoin, worst, writeJsonAtomic } from "../../../apps/server/src/util.ts";
/** `checks` of a meta.json, as an adapter hands them to the studio (`VersionInfo.checks`). */
export { readChecks } from "../../../apps/server/src/checks.ts";
export { run, sharp, which } from "../../../apps/server/src/plugins/runtime.ts";
