import { useEffect, useRef, useState } from "react";
import { openStream } from "../api/client";
import type { ChatItem, ChatSession } from "../types";

/** Subscribes to a session stream; items with an existing id replace the old one (streamed text). */
export function useChatStream(sessionId: string | null) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [live, setLive] = useState<ChatSession["status"] | null>(null);
  const [broken, setBroken] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const buf = useRef<ChatItem[]>([]);
  useEffect(() => {
    buf.current = []; setItems([]); setLive(null); setBroken(false);
    if (!sessionId) return;
    let raf = 0;
    const flush = () => { raf = 0; setItems([...buf.current]); };
    const close = openStream(
      sessionId,
      (it) => {
        if (it.type === "status") setLive(it.status);
        const i = buf.current.findIndex((x) => x.id === it.id);
        if (i >= 0) buf.current[i] = it; else buf.current.push(it);
        if (!raf) raf = requestAnimationFrame(flush);
      },
      () => setBroken(true),
    );
    return () => { close(); if (raf) cancelAnimationFrame(raf); };
  }, [sessionId, attempt]);
  // A stream that closed for good (e.g. while the phone had the page in the background) reopens when the page is shown again.
  useEffect(() => {
    if (!broken) return;
    const again = () => { if (document.visibilityState === "visible") setAttempt((n) => n + 1); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [broken]);
  return { items, live, broken };
}
