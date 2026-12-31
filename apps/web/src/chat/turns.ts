import type { ChatItem } from "../types";

export type ToolItem = Extract<ChatItem, { type: "tool" }>;
export type ThinkItem = Extract<ChatItem, { type: "thinking" }>;
export type PermItem = Extract<ChatItem, { type: "permission" }>;
export type WorkItem = ToolItem | ThinkItem;

/** What the timeline draws: consecutive tool calls and thoughts inside a turn fold into one `work` row. */
export type Row =
  | { kind: "user"; item: Extract<ChatItem, { type: "user" }> }
  | { kind: "assistant"; item: Extract<ChatItem, { type: "assistant" }> }
  | { kind: "work"; id: string; items: WorkItem[] }
  | { kind: "permission"; item: PermItem; pending: boolean }
  | { kind: "todo"; item: Extract<ChatItem, { type: "todo" }> };

/**
 * Items (upserted by id, in arrival order) → rows. `status` items are ignored (the backend keeps
 * one, updated in place). A permission is pending until it is resolved or anything but status follows it.
 * A permission is never paired with a tool row by guessing: the backend gives no tool id, so the card shows only its own summary.
 */
export function buildRows(items: ChatItem[]): Row[] {
  const rows: Row[] = [];
  const shown = items.filter((x) => x.type !== "status");
  shown.forEach((it, i) => {
    const prev = rows[rows.length - 1];
    switch (it.type) {
      case "tool": case "thinking":
        if (prev?.kind === "work") prev.items.push(it); else rows.push({ kind: "work", id: `w-${it.id}`, items: [it] });
        return;
      case "permission": {
        rows.push({ kind: "permission", item: it, pending: !it.resolved && shown.slice(i + 1).every((x) => x.type === "permission") });
        return;
      }
      case "user": rows.push({ kind: "user", item: it }); return;
      case "assistant": if (it.text.trim()) rows.push({ kind: "assistant", item: it }); return;
      case "todo": if (it.items.length) rows.push({ kind: "todo", item: it }); return;
    }
  });
  return rows;
}

/**
 * Count of steps per kind in a work group, in display order. Only calls that finished count under their verb ("created 1
 * file"); calls still running or failed / denied are their own `running` / `failed` entries, so the label never claims work
 * that did not happen. Thinking counts as one `thinking` entry.
 */
export function summarize(items: WorkItem[]): { kind: string; n: number }[] {
  const order = ["edit", "write", "shell", "read", "search", "fetch", "sub_agent", "plan", "other", "thinking", "running", "failed"];
  const n = new Map<string, number>();
  for (const it of items) {
    const k = it.type === "thinking" ? "thinking" : it.status === "running" ? "running" : it.status === "error" ? "failed" : order.includes(it.kind ?? "") ? it.kind! : "other";
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return order.filter((k) => n.has(k)).map((k) => ({ kind: k, n: n.get(k)! }));
}

/** Tool target for the row's secondary text: paths lose the agent's sandbox / project root prefix. */
export function shortTarget(it: ToolItem, roots: string[]): string {
  let s = (it.kind === "shell" ? it.input : it.path) ?? it.summary ?? "";
  if (s === it.name) return "";
  const box = s.indexOf("/sandbox/"); // the agent's own scratch folder: <data>/sandbox/<project>/
  if (box >= 0) { const rest = s.slice(box + 9); const slash = rest.indexOf("/"); if (slash > 0) return rest.slice(slash + 1).split("\n")[0]; }
  for (const r of roots) {
    const base = r.replace(/\/+$/, "");
    for (const b of [base, base.replace(/^\/private\//, "/"), "/private" + base]) if (b && s.startsWith(b + "/")) { s = s.slice(b.length + 1); break; }
  }
  return s.split("\n")[0];
}

/** `@query` or `/query` being typed at the caret: the trigger, the query and where it starts. */
export function triggerAt(text: string, caret: number): { ch: "@" | "/"; query: string; start: number } | undefined {
  const before = text.slice(0, caret);
  const at = /(^|\s)@([^\s@]{0,40})$/.exec(before);
  if (at) return { ch: "@", query: at[2], start: before.length - at[2].length - 1 };
  const sl = /^\/([^\s/]{0,40})$/.exec(before);
  if (sl) return { ch: "/", query: sl[1], start: 0 };
  return undefined;
}

/** Case- and accent-insensitive "every word appears" match. */
export function fuzzy(q: string, ...hay: (string | undefined)[]): boolean {
  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/đ/g, "d");
  const h = norm(hay.filter(Boolean).join(" "));
  return norm(q).split(/[\s._-]+/).filter(Boolean).every((w) => h.includes(w));
}

/** m:ss for the working timer. */
export const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
