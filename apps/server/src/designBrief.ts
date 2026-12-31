/** Briefs the studio pre-fills in the chat when the user asks an agent to build the design system or make a UI component. */
import path from "node:path";
import type { DesignSystem, DsSection, UiComponent } from "../../../packages/schema/src/index.ts";
import { findDesignSources } from "./design.ts";
import type { Studio } from "./studio.ts";
import { STUDIO_ROOT } from "./util.ts";

const port = () => process.env.PORT || 8790;
const checkCmd = (pid: string) => `curl -s http://127.0.0.1:${port()}/api/p/${pid}/design/check`;
const has = (s: DsSection) => s.state !== "missing";

/** Two or three lines every UI-making agent gets: where the design system is and the style prompt. Appended to `ui` mentions too. */
export function designPointer(d: DesignSystem): string[] {
  const style = d.sections.find((s) => s.id === "style");
  const filled = d.sections.filter(has).length;
  return [
    `design system: ${d.files.studio}${d.files.game ? ` + game file ${d.files.game}` : ""} (${filled}/${d.sections.length} sections filled${d.tokenFiles.length ? `; tokens: ${d.tokenFiles.join(", ")}` : ""}) — follow it for any UI work`,
    ...(style?.prompt ? [`style prompt: ${style.prompt}`] : []),
  ];
}

function stateLines(d: DesignSystem): string[] {
  const filled = d.sections.filter(has).map((s) => s.id);
  const empty = d.sections.filter((s) => !has(s)).map((s) => s.id);
  const errors = d.problems.filter((p) => p.level === "error");
  return [
    `Sections with content: ${filled.join(", ") || "none"}. Empty: ${empty.join(", ") || "none"}.`,
    ...(errors.length ? [`Problems to fix: ${errors.slice(0, 5).map((p) => `${p.where}: ${p.msg}`).join(" · ")}`] : []),
  ];
}

export function designSystemBrief(st: Studio, sectionId?: string): string {
  const cfg = st.cfg; const d = st.design();
  const sec = sectionId ? d.sections.find((s) => s.id === sectionId) : undefined;
  const examples = st.ui().components.filter((c) => c.source !== "spec").slice(0, 6).map((c) => c.path);
  const src = findDesignSources(cfg.root);
  const scratch = !src.files.some((f) => !/\.(ttf|otf|woff2?)$/i.test(f)) && !src.dirs.length && !d.files.game && d.sections.every((s) => s.source === "template");
  return [
    sec ? `Fill the "${sec.names.en}" section (\`${sec.id}\`) of the design system of the game "${cfg.names.en}" (${cfg.root}), project \`${cfg.id}\` in AssetCrew.`
      : `Build the design system of the game "${cfg.names.en}" (${cfg.root}), project \`${cfg.id}\` in AssetCrew: complete every section you can.`,
    `The design system is the style and the rules every UI of this game is made by; agents read it before drawing any UI.`,
    ...(sec?.hint ? [`What belongs in this section: ${sec.hint.en}`] : []),
    `1. Read ${path.join(STUDIO_ROOT, "docs/design-system.md")} (file format, standard sections, how paths work).`,
    `2. Look through the game repo READ-ONLY for what already exists: design docs and galleries (HTML), token files (tokens.json, theme, colors), fonts, UI art, mockups, GDD notes on UI, owner decisions. Never write, move or rename anything inside ${cfg.root}.`,
    ...(src.dirs.length || src.files.length ? [`   Likely sources found by a quick scan: ${[...src.dirs.map((x) => x + "/"), ...src.files].slice(0, 30).join(", ")}. When the same file exists in several copies, find which one the game code really imports (or the newest, by git log) and point at that one; say which you chose.`] : []),
    ...(scratch && !sec ? [`   Nothing design-related was found: this game starts from scratch. Do NOT invent the whole style. Write only a \`style\` section holding 3 clearly different directions (each: name, mood, keywords, a style prompt, and one sample image of the same screen saved under ${d.files.studioDir}/ref/), with state pending, then stop and ask the owner to pick one before filling the other sections.`] : []),
    `3. Write ${d.files.studio} (create the folder if needed). Point at the game's files by repo-relative path (tokens:, images:, pages:) instead of copying values, so the studio reads them live. Content must come from the game's files or the owner's decisions; where nothing exists, write a draft and set \`state: pending\` with a note. Keep sections you were not asked to change.`,
    `4. Current state. ${stateLines(d).join(" ")}${examples.length ? ` Existing UI art, for reference: ${examples.join(", ")}.` : ""}`,
    `5. Check: ${checkCmd(cfg.id)} — fix every error and repeat. Reply with what each section now holds, what is still missing and why.`,
  ].join("\n");
}

export interface ComponentAsk { id?: string; group?: string; name?: string; text?: string }

export function componentBrief(st: Studio, ask: ComponentAsk): string {
  const cfg = st.cfg; const kit = st.ui(); const d = kit.design;
  const id = ask.id ?? (ask.group && ask.name ? `${slug(ask.group)}/${slug(ask.name)}` : undefined);
  const c: UiComponent | undefined = id ? kit.components.find((x) => x.id === id) : undefined;
  const spec = c?.spec;
  const [group, name] = id ? [id.split("/")[0], id.split("/").slice(1).join("/")] : ["<group>", "<name>"];
  const title = spec?.title ?? c?.names.en ?? ask.name ?? name;
  const states = spec?.states?.length ? spec.states : undefined;
  const out = `${d.files.studioDir}/ui/${group}/${name}/`;
  const peers = kit.components.filter((x) => x.source !== "spec" && x.group === group && x.id !== id).slice(0, 4).map((x) => x.path);
  return [
    c && c.source !== "spec" ? `Make a new version of the UI component "${title}" (\`${id}\`) for the game "${cfg.names.en}" (${cfg.root}), project \`${cfg.id}\` in AssetCrew. Current files: ${c.variants.map((v) => v.path).join(", ")}.`
      : `Create the UI component "${title}"${id ? ` (\`${id}\`)` : ""} for the game "${cfg.names.en}" (${cfg.root}), project \`${cfg.id}\` in AssetCrew.`,
    ...(spec?.text ? [`Spec: ${spec.text}`] : []),
    ...(ask.text ? [`Request: ${ask.text}`] : []),
    `States to draw: ${states ? states.join(", ") : "decide from the design system (at least normal; pressed / disabled for anything tappable)"}.`,
    `1. Read the design system first: ${designPointer(d).join(" · ")}. Use its style section, tokens, component rules and checklist.${peers.length ? ` Match the existing parts of the same group: ${peers.join(", ")}.` : ""}`,
    `2. Draw it with this machine's usual image tools (free routes first; paid spend follows the weekly budget). Check the prompt against the design-system rules before sending, and the result against its checklist.`,
    `3. Save one PNG per state, transparent background, in ${out} (<state>.png; default.png if it has one state). The studio shows it at once under Game UI → Components. Never write inside the game repo.`,
    `4. If the component is not yet in the design system, add its spec (id ${id ?? "<group>/<name>"}, title, text, states) to the \`components\` section of ${d.files.studio}, keeping the rest of the file.`,
    `5. Check: ${checkCmd(cfg.id)} — no errors. Reply with the files and one line per state.`,
  ].join("\n");
}

const slug = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "item";
