import { useSyncExternalStore } from "react";
import { useT } from "../i18n";

let audio: HTMLAudioElement | null = null;
let playing: string | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function toggle(url: string) {
  if (playing === url && audio) { audio.pause(); playing = null; emit(); return; }
  audio?.pause();
  audio = new Audio(url);
  playing = url;
  audio.onended = audio.onerror = () => { if (playing === url) { playing = null; emit(); } };
  audio.play().catch(() => { playing = null; emit(); });
  emit();
}

/** One shared <audio>: starting a take stops the previous one. */
export function PlayButton({ url, label, onPlay }: { url: string; label: string; onPlay?: () => void }) {
  const { t } = useT();
  const on = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => playing === url, () => false);
  return <button className={`btn play ${on ? "on" : ""}`} onClick={() => { if (!on) onPlay?.(); toggle(url); }} aria-pressed={on} aria-label={`${on ? t("action.pause") : t("action.play")}: ${label}`}>{on ? "■" : "▶"}</button>;
}
