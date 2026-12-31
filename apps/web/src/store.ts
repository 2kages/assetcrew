import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Lang, MentionRef } from "./types";

export type Theme = "dark" | "light";
export type SaveStatus = { kind: "saving" | "saved" | "error"; text: string } | null;

interface State {
  lang: Lang;
  theme: Theme;
  defaults: { provider?: string; model?: string; thinking?: string; mode?: string };
  chatCollapsed: boolean; // desktop: collapsed column
  chatOpen: boolean;      // tablet slide-in / phone sheet
  navOpen: boolean;       // phone "more" sheet
  chips: MentionRef[];
  draft: string;
  sessionId: string | null;
  save: SaveStatus;
  setLang(l: Lang): void;
  setTheme(t: Theme): void;
  setDefaults(d: State["defaults"]): void;
  setChatCollapsed(v: boolean): void;
  setChatOpen(v: boolean): void;
  setNavOpen(v: boolean): void;
  setDraft(t: string): void;
  setSession(id: string | null): void;
  addMention(m: MentionRef, opts?: { text?: string }): void;
  removeMention(i: number): void;
  clearComposer(): void;
  setSave(s: SaveStatus): void;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const useStudio = create<State>()(
  persist(
    (set, get) => ({
      lang: (navigator.language || "").toLowerCase().startsWith("vi") ? "vi" : "en",
      theme: "dark",
      defaults: {},
      chatCollapsed: import.meta.env.MODE === "demo", // a visitor sees the assets first
      chatOpen: false,
      navOpen: false,
      chips: [],
      draft: "",
      sessionId: null,
      save: null,
      setLang: (lang) => set({ lang }),
      setTheme: (theme) => set({ theme }),
      setDefaults: (defaults) => set({ defaults }),
      setChatCollapsed: (chatCollapsed) => set({ chatCollapsed }),
      setChatOpen: (chatOpen) => set({ chatOpen }),
      setNavOpen: (navOpen) => set({ navOpen }),
      setDraft: (draft) => set({ draft }),
      setSession: (sessionId) => set({ sessionId }),
      addMention: (m, opts) => {
        const s = get();
        const dup = s.chips.some((c) => c.type === m.type && c.id === m.id && c.slot === m.slot && c.version === m.version);
        set({
          chips: dup ? s.chips : [...s.chips, m],
          draft: opts?.text !== undefined ? opts.text : s.draft,
          chatOpen: true,
          chatCollapsed: false,
        });
      },
      removeMention: (i) => set({ chips: get().chips.filter((_, j) => j !== i) }),
      clearComposer: () => set({ chips: [], draft: "" }),
      setSave: (save) => {
        clearTimeout(saveTimer);
        set({ save });
        if (save && save.kind === "saved") saveTimer = setTimeout(() => set({ save: null }), 1800);
        if (save && save.kind === "error") saveTimer = setTimeout(() => set({ save: null }), 6000);
      },
    }),
    {
      name: "assetcrew",
      // v1 (2026-12-05): the default agent became Claude Opus 5.5 · medium · auto; drop defaults saved under the old ones
      version: 1,
      migrate: (old, version) => (version < 1 ? { ...(old as object), defaults: {} } : old) as State,
      partialize: (s) => ({ lang: s.lang, theme: s.theme, defaults: s.defaults, chatCollapsed: s.chatCollapsed, sessionId: s.sessionId }),
    },
  ),
);

/** Run a user action with visible feedback: saving → saved / error. Never leaves the spinner running. */
export async function act<T>(savingText: string, savedText: string, fn: () => Promise<T>): Promise<T | undefined> {
  const { setSave } = useStudio.getState();
  setSave({ kind: "saving", text: savingText });
  try {
    const r = await fn();
    setSave({ kind: "saved", text: savedText });
    return r;
  } catch (e) {
    setSave({ kind: "error", text: (e as Error).message || String(e) });
    return undefined;
  }
}
