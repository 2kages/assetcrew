import en from "./en.json";
import vi from "./vi.json";
import { useStudio } from "../store";
import type { Lang } from "../types";

const dict: Record<Lang, Record<string, string>> = { en, vi };

/** Strings added by web plugins (`ctx.addStrings`), per plugin id. Studio strings win over them. */
const extra: Record<string, Partial<Record<Lang, Record<string, string>>>> = {};
export function setPluginStrings(id: string, strings: Partial<Record<Lang, Record<string, string>>> | undefined) {
  if (strings) extra[id] = strings; else delete extra[id];
}
function pluginString(lang: Lang, key: string): string | undefined {
  for (const s of Object.values(extra)) { const v = s[lang]?.[key]; if (v !== undefined) return v; }
  return undefined;
}

export function translate(lang: Lang, key: string, params?: Record<string, string | number>): string {
  let s = dict[lang][key] ?? pluginString(lang, key) ?? dict.en[key] ?? pluginString("en", key) ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function useT() {
  const lang = useStudio((s) => s.lang);
  return {
    lang,
    t: (key: string, params?: Record<string, string | number>) => translate(lang, key, params),
  };
}

export const dictionaries = dict;

/** Label of a backend option (provider mode, thinking level): dictionary entry `<family>.<agent>.<id>` or `<family>.<id>` when we have one, else the backend label.
 * The agent-scoped key exists because ids clash: codex mode `auto` is "Default permissions", not Claude's auto mode. */
export function optLabel(t: (k: string) => string, family: "mode" | "thinking", o: { id: string; label: string }, agent?: string): string {
  for (const k of [agent && `${family}.${agent}.${o.id}`, `${family}.${o.id}`]) {
    if (!k) continue;
    const v = t(k);
    if (v !== k) return v;
  }
  return o.label;
}
