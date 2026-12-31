import { create } from "zustand";
import type { ChatAttachment, MentionRef } from "../types";

/** A message written while the agent was busy: held in the browser and sent when the turn ends (or now, on request). */
export type Queued = { id: string; text: string; chips: MentionRef[]; atts: ChatAttachment[]; error?: string; sending?: boolean };

type QueueState = {
  bySession: Record<string, Queued[]>;
  /** Sessions the person stopped: their queue waits for an explicit "send now" instead of flushing on idle. */
  paused: Record<string, boolean>;
  add(sid: string, q: Omit<Queued, "id">): void;
  update(sid: string, id: string, patch: Partial<Queued>): void;
  remove(sid: string, id: string): void;
  setPaused(sid: string, v: boolean): void;
};

let n = 0;
export const useQueue = create<QueueState>()((set) => ({
  bySession: {},
  paused: {},
  add: (sid, q) => set((s) => ({ bySession: { ...s.bySession, [sid]: [...(s.bySession[sid] ?? []), { ...q, id: `q${++n}` }] } })),
  update: (sid, id, patch) => set((s) => ({ bySession: { ...s.bySession, [sid]: (s.bySession[sid] ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) } })),
  remove: (sid, id) => set((s) => ({ bySession: { ...s.bySession, [sid]: (s.bySession[sid] ?? []).filter((x) => x.id !== id) } })),
  setPaused: (sid, v) => set((s) => ({ paused: { ...s.paused, [sid]: v } })),
}));
