import { translate } from "../i18n";
import { useStudio } from "../store";

type Real = { kind: "ok"; data: unknown } | { kind: "missing" } | { kind: "down" } | { kind: "error"; message: string; status: number };

/** An error answer of the server: its message, plus the HTTP status (403 = only allowed from the computer running the studio). */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}


/** Changes to the plugin set and to the chat agents carry a token only this origin can read (docs/contract.md "Plugins"). It is new on every server start. */
let pluginToken = "";
/** Asking an agent CLI for its models changes no setting: it works from another computer too, which cannot read the token. */
const CHECK = /^\/api\/chat\/agents\/[^/]+\/check$/;
const needsToken = (method: string, path: string) => method !== "GET" && (path.startsWith("/api/plugin-host/") || path.startsWith("/api/chat/agents")) && !CHECK.test(path);
async function refreshPluginToken(): Promise<boolean> {
  const old = pluginToken;
  try { pluginToken = (await (await fetch("/api/plugin-token", { credentials: "same-origin" })).json())?.token ?? ""; } catch { pluginToken = ""; }
  return !!pluginToken && pluginToken !== old;
}

async function realFetch(method: string, path: string, body?: unknown): Promise<Real> {
  let res: Response;
  const guarded = needsToken(method, path);
  const send = () => fetch(path, {
    method,
    headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(guarded && pluginToken ? { "X-Studio-Token": pluginToken } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  try {
    if (guarded && !pluginToken) await refreshPluginToken();
    res = await send();
    if (guarded && res.status === 403 && await refreshPluginToken()) res = await send(); // the server restarted
  } catch {
    return { kind: "down" };
  }
  const json = (res.headers.get("content-type") || "").includes("json");
  if (res.ok && json) return { kind: "ok", data: await res.json() };
  if (res.ok) return { kind: "missing" }; // HTML fallback of the dev server
  if (!json && res.status === 404) return { kind: "missing" }; // route not implemented
  if (!json && res.status >= 500) return { kind: "down" };    // proxy cannot reach the server, or it crashed
  let message = `${res.status}`;
  try {
    const j = await res.json();
    message = (j && (j.error || j.message)) || message;
  } catch { /* keep status */ }
  return { kind: "error", message, status: res.status };
}

/** The online demo (`pnpm build:demo`, vite mode "demo") has no server: src/fixtures/demo answers instead. Spelled out at each use so other builds drop the code. */
export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (import.meta.env.MODE === "demo") return (await import("../fixtures/demo")).demoRequest<T>(method, path, body);
  const r = await realFetch(method, path, body);
  if (r.kind === "ok") return r.data as T;
  if (r.kind === "error") throw new ApiError(r.message, r.status);
  const tr = (k: string) => translate(useStudio.getState().lang, k);
  if (r.kind === "down") throw new Error(tr("app.serverDown"));
  throw new Error(`${tr("app.routeMissing")}: ${method} ${path.split("?")[0]}`);
}

export const api = {
  get: <T,>(path: string) => request<T>("GET", path),
  post: <T,>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
  put: <T,>(path: string, body?: unknown) => request<T>("PUT", path, body ?? {}),
  del: <T,>(path: string, body?: unknown) => request<T>("DELETE", path, body),
};

/** Project change bus: server SSE (or the demo) notifies it; hooks reload on it. */
const listeners = new Set<(pid: string) => void>();
export function onProjectChange(fn: (pid: string) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function notifyProject(pid: string) {
  listeners.forEach((fn) => fn(pid));
}

/** Server SSE of one project; reopens every 20 s while the route is missing. Events sent while it was down are lost, so a reopened stream counts as a change. */
export function watchProject(pid: string): () => void {
  if (import.meta.env.MODE === "demo") return () => {};
  let es: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let dropped = false;
  const open = () => {
    if (stopped) return;
    es = new EventSource(`/api/p/${encodeURIComponent(pid)}/events`);
    es.onmessage = () => notifyProject(pid);
    es.onopen = () => { if (dropped) { dropped = false; notifyProject(pid); } };
    es.onerror = () => {
      dropped = true;
      if (es && es.readyState === EventSource.CLOSED) timer = setTimeout(open, 20000);
    };
  };
  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    es?.close();
  };
}

/** Chat stream (history first, then live). */
export function openStream(sessionId: string, onItem: (i: import("../types").ChatItem) => void, onError: () => void): () => void {
  if (import.meta.env.MODE === "demo") return () => {};
  const es = new EventSource(`/api/chat/sessions/${encodeURIComponent(sessionId)}/stream`);
  es.onmessage = (e) => {
    try { onItem(JSON.parse(e.data)); } catch { /* ignore malformed line */ }
  };
  es.onerror = () => {
    if (es.readyState === EventSource.CLOSED) onError();
  };
  return () => es.close();
}

/** Upload one composer attachment (raw body). Clipboard images all come as "image.png": give them a unique name. */
export async function uploadChatFile(project: string, file: File): Promise<import("../types").ChatAttachment> {
  if (import.meta.env.MODE === "demo") return request("POST", "/api/chat/uploads");
  const ext = (file.type.split("/")[1] || "bin").replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "");
  const name = !file.name || /^image\.(png|jpe?g|gif|webp)$/i.test(file.name) ? `pasted-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}.${ext}` : file.name;
  let res: Response;
  try {
    res = await fetch(`/api/chat/uploads?project=${encodeURIComponent(project)}&name=${encodeURIComponent(name)}`, {
      method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file, credentials: "same-origin",
    });
  } catch { throw new Error(translate(useStudio.getState().lang, "app.serverDown")); }
  const j = await res.json().catch(() => null);
  if (!res.ok || !j) throw new Error(`${name}: ${j?.error || res.status}`);
  return j;
}
