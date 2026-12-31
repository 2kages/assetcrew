import type { Check, Names } from "../../../packages/schema/src/index.ts";

const MAX = 20, TEXT = 400, FRAMES = 500;
const line = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, TEXT) || undefined : undefined);

/** `checks` of a meta.json. The file comes from a game repo: entries that are not a check are dropped, sizes are capped. */
export function readChecks(raw: unknown): Check[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Check[] = [];
  for (const c of raw) {
    if (out.length >= MAX) break;
    if (!c || typeof c !== "object" || typeof c.id !== "string" || !c.id || (c.level !== "look" && c.level !== "info")) continue;
    const en = line(c.text?.en), vi = line(c.text?.vi); const text: Names | string | undefined = line(c.text) ?? (en ? { en, ...(vi ? { vi } : {}) } : undefined);
    if (!text) continue;
    const frames = Array.isArray(c.frames) ? c.frames.filter((n: unknown) => Number.isInteger(n) && (n as number) > 0).slice(0, FRAMES) : [];
    const by = line(c.by)?.slice(0, 60);
    out.push({ id: c.id.slice(0, 60), level: c.level, text, ...(frames.length ? { frames } : {}), ...(by ? { by } : {}) });
  }
  return out.length ? out : undefined;
}
