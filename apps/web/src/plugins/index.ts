// Web plugin host. Two kinds of web entries, both written against @assetcrew/plugin-sdk/web (`contribute(ctx)`):
// - built-ins under src/plugins/<id>/: part of the studio, always on (the image editor and the map editor);
// - bundled plugins: plugins/<id>/index.web.tsx at the repo root, compiled into the app and loaded on demand, active only
//   while the server reports that plugin `running` (GET /api/plugins). Disabling or breaking it removes its pages / editors.
import { create } from "zustand";
import type { EditorDef, PluginPageDef, PluginWebContext, PluginWebEntry } from "../../../../packages/plugin-sdk/src/web";
import { api } from "../api/client";
import { setPluginStrings } from "../i18n";
import type { EditorPluginManifest, Lang, PluginInfo } from "../types";
import imageEdit from "./image-edit";
import mapSpots from "./map-spots";

type Strings = Partial<Record<Lang, Record<string, string>>>;
export interface WebContribution { id: string; builtin: boolean; pages: PluginPageDef[]; editors: EditorDef[]; strings: Strings; cleanup?: () => void }

const BUILTINS: Array<{ id: string; entry: PluginWebEntry }> = [
  { id: "image-edit", entry: imageEdit },
  { id: "map-spots", entry: mapSpots },
];

/** plugins/<id>/index.web.tsx of every bundled plugin; the key's folder name is the plugin id. */
const BUNDLED = import.meta.glob<{ default: PluginWebEntry }>("../../../../plugins/*/index.web.tsx");
const idOfKey = (k: string) => k.split("/").at(-2)!;
export const bundledWebIds: string[] = Object.keys(BUNDLED).map(idOfKey);

interface HostState {
  /** GET /api/plugins; undefined until the first answer */
  plugins: PluginInfo[] | undefined;
  error: string | undefined;
  active: Record<string, WebContribution>;
  /** bundled web entries being imported */
  loading: string[];
  /** web entries that failed to load or threw in contribute() */
  webErrors: Record<string, string>;
}

/** Run one web entry against a fresh context and collect what it adds. Throws what the entry throws. */
export function contribute(id: string, entry: PluginWebEntry, builtin = false): WebContribution {
  const c: WebContribution = { id, builtin, pages: [], editors: [], strings: {} };
  const ctx: PluginWebContext = {
    id,
    addPage: (def) => { if (/^[a-z0-9-]+$/.test(def.id) && !c.pages.some((p) => p.id === def.id)) c.pages.push(def); },
    addEditor: (def) => { c.editors.push(def); },
    addStrings: (lang, dict) => { c.strings[lang] = { ...c.strings[lang], ...dict }; },
  };
  const r = entry(ctx);
  if (typeof r === "function") c.cleanup = r;
  setPluginStrings(id, c.strings);
  return c;
}

export const usePluginHost = create<HostState>()(() => ({
  plugins: undefined, error: undefined, loading: [], webErrors: {},
  active: Object.fromEntries(BUILTINS.map((b) => [b.id, contribute(b.id, b.entry, true)])),
}));

const omit = <T,>(o: Record<string, T>, k: string) => { const r = { ...o }; delete r[k]; return r; };
const isRunning = (list: PluginInfo[] | undefined, id: string) => !!list?.some((p) => p.id === id && p.status === "running");

function deactivate(id: string) {
  const c = usePluginHost.getState().active[id];
  if (!c || c.builtin) return;
  try { c.cleanup?.(); } catch (e) { console.error(`plugin ${id}: cleanup failed`, e); }
  setPluginStrings(id, undefined);
  usePluginHost.setState((s) => ({ active: omit(s.active, id) }));
}

/** Load the web entries of running bundled plugins, drop the ones whose plugin stopped. */
async function sync(list: PluginInfo[]) {
  await Promise.all(bundledWebIds.map(async (id) => {
    const s = usePluginHost.getState();
    if (!isRunning(list, id)) return deactivate(id);
    if (s.active[id] || s.loading.includes(id)) return;
    usePluginHost.setState((x) => ({ loading: [...x.loading, id] }));
    try {
      const load = Object.entries(BUNDLED).find(([k]) => idOfKey(k) === id)![1];
      const mod = await load();
      if (!isRunning(usePluginHost.getState().plugins, id)) return; // stopped while loading
      const c = contribute(id, mod.default);
      usePluginHost.setState((x) => ({ active: { ...x.active, [id]: c }, webErrors: omit(x.webErrors, id) }));
    } catch (e) {
      console.error(`plugin ${id}: web entry failed`, e);
      usePluginHost.setState((x) => ({ webErrors: { ...x.webErrors, [id]: (e as Error)?.message ?? String(e) } }));
    } finally {
      usePluginHost.setState((x) => ({ loading: x.loading.filter((l) => l !== id) }));
    }
  }));
}

/** Fetch the plugin list (app start, and after anything that changes plugins) and apply it. */
export async function refreshPlugins(): Promise<PluginInfo[] | undefined> {
  try {
    const list = await api.get<PluginInfo[]>("/api/plugins");
    usePluginHost.setState({ plugins: list, error: undefined });
    await sync(list);
    return list;
  } catch (e) {
    usePluginHost.setState({ error: (e as Error).message });
    return undefined;
  }
}

/** Put one changed plugin into the list (answers of enable / reload) and apply it. */
export function applyPluginInfo(p: PluginInfo) {
  const list = usePluginHost.getState().plugins ?? [];
  const next = list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p];
  usePluginHost.setState({ plugins: next });
  void sync(next);
}

export interface PluginPageEntry { plugin: string; page: PluginPageDef }
/** Pages added by active web entries, in plugin order. */
export function pagesOf(active: Record<string, WebContribution>): PluginPageEntry[] {
  return Object.values(active).flatMap((c) => c.pages.map((page) => ({ plugin: c.id, page })));
}
export function editorsFor(active: Record<string, WebContribution>, media: EditorPluginManifest["accepts"][number]): EditorDef[] {
  return Object.values(active).flatMap((c) => c.editors).filter((e) => e.manifest.accepts.includes(media));
}
