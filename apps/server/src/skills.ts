import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { HOME, ls } from "./util.ts";

export interface SkillInfo { id: string; description: string; scope: "project" | "global" | "plugin"; plugin?: string }
function scan(dir: string, scope: SkillInfo["scope"], single = false): SkillInfo[] {
  const out: SkillInfo[] = [];
  for (const d of single ? [path.basename(dir)] : ls(dir)) {
    const f = single ? path.join(dir, "SKILL.md") : path.join(dir, d, "SKILL.md");
    let text: string; try { text = fs.readFileSync(f, "utf8").slice(0, 4000); } catch { continue; }
    const m = /^---\n([\s\S]*?)\n---/.exec(text);
    let fm: any = {}; try { fm = m ? YAML.parse(m[1]) ?? {} : {}; } catch { /* keep partial */ }
    out.push({ id: String(fm.name ?? d), description: String(fm.description ?? "").slice(0, 400), scope });
  }
  return out;
}
/** Where agents keep skills: Claude Code reads \`.claude/skills\`, Codex / OpenCode / Gemini read \`.agents/skills\`. \`ASSETCREW_SKILL_DIRS\` (path-separated) adds more global dirs. */
const PROJECT_DIRS = [".claude/skills", ".agents/skills"];
const globalDirs = () => [...(process.env.ASSETCREW_SKILL_DIRS ?? "").split(path.delimiter).filter(Boolean), path.join(HOME, ".claude/skills"), path.join(HOME, ".agents/skills")];
/** Project skills, then skills shipped by enabled plugins (`plugins`: their skill folders), then global ones. First id wins. */
export function listSkills(root: string, plugins: Array<{ plugin: string; dir: string }> = []): SkillInfo[] {
  const out: SkillInfo[] = []; const have = new Set<string>();
  const add = (l: SkillInfo[]) => { for (const s of l) if (!have.has(s.id)) { have.add(s.id); out.push(s); } };
  for (const d of PROJECT_DIRS) add(scan(path.join(root, d), "project"));
  for (const p of plugins) add(scan(p.dir, "plugin", true).map((s) => ({ ...s, plugin: p.plugin })));
  for (const d of globalDirs()) add(scan(d, "global"));
  return out;
}
