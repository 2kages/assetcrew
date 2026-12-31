export type * from "../../../packages/schema/src";
import type { Lang, Names, ReviewState } from "../../../packages/schema/src";

export const REVIEW_STATES: ReviewState[] = ["missing", "pending", "approved", "redo"];

/** Encode one path segment of an API URL (ids come from the URL hash, never trust them). */
export const seg = (v: string | number): string => encodeURIComponent(String(v));

/** names[lang], falling back to en. */
export function pickName(n: Names | undefined, lang: Lang, fallback = ""): string {
  if (!n) return fallback;
  return (lang === "vi" ? n.vi : n.en) || n.en || n.vi || fallback;
}

/** Repo-relative path from a /files/<pid>/… URL (empty when the URL is not a files URL). */
export function pathFromUrl(url: string, pid: string): string {
  const prefix = `/files/${pid}/`;
  if (!url.startsWith(prefix)) return "";
  return decodeURIComponent(url.slice(prefix.length).split("?")[0]);
}

/** Append ?w= to server file URLs so the server returns a resized copy. */
export function thumbUrl(url: string | undefined, w = 320): string | undefined {
  if (!url) return url;
  if (!url.startsWith("/files/")) return url;
  return url + (url.includes("?") ? "&" : "?") + `w=${w}`;
}
