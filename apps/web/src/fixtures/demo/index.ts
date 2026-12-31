// Glue between the app and the demo handler: loads snapshot.json, puts the page's folder in front of file URLs, tells the bar.
import { create } from "zustand";
import { ApiError, notifyProject } from "../../api/client";
import { translate } from "../../i18n";
import { useStudio } from "../../store";
import { Demo, NeedsInstall, type DemoGame, type Snapshot } from "./handler";

/** `asked`: the last action that needs the installed studio (time), so the bar can point at the install link. */
export const useDemo = create<{ repo: string; by: string; games: DemoGame[]; changed: boolean; asked: number }>()(() => ({ repo: "", by: "", games: [], changed: false, asked: 0 }));

let demo: Promise<Demo> | undefined;
async function load(): Promise<Demo> {
  // The demo may live in any folder of a site; the app itself only uses the URL hash.
  const base = new URL("./", location.href).pathname;
  const res = await fetch(`${base}snapshot.json`);
  if (!res.ok) throw new Error(`snapshot.json: ${res.status}`);
  const snap = JSON.parse((await res.text()).replaceAll('"/files/', `"${base}files/`)) as Snapshot;
  let store: Storage | undefined;
  try { store = localStorage; } catch { /* blocked: changes last until the page closes */ }
  const d = new Demo(snap, store);
  useDemo.setState({ repo: snap.repo, by: snap.by ?? "", games: snap.games ?? [], changed: d.changed });
  return d;
}
const ready = () => (demo ??= load().catch((e) => { demo = undefined; throw e; }));

export async function demoRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const d = await ready();
  try {
    const r = d.handle(method, path, body) as T;
    if (method !== "GET") {
      useDemo.setState({ changed: d.changed });
      const pid = /^\/api\/p\/([^/]+)\//.exec(path)?.[1];
      if (pid) setTimeout(() => notifyProject(decodeURIComponent(pid)), 0); // what the server's event stream does
    }
    return r;
  } catch (e) {
    if (!(e instanceof NeedsInstall)) throw new ApiError((e as Error).message, 400);
    useDemo.setState({ asked: Date.now() });
    throw new ApiError(translate(useStudio.getState().lang, "demo.install", { repo: useDemo.getState().repo.replace(/^https:\/\//, "") }), 501);
  }
}

export async function resetDemo() { (await ready()).reset(); location.reload(); }
