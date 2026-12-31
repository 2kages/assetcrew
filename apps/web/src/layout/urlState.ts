import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Query changed earlier in the same tick. react-router hands every functional `setSearchParams` the params of the
 * last render, so two setters called back to back (tree: `cat` then `feat`; "clear filters": six keys) would each start
 * from the old URL and the last call would drop the others. Chaining through `pending` makes them add up.
 */
let pending: URLSearchParams | null = null;

/** Applies `edit` on top of the latest query, including changes made earlier in the same tick. */
export function nextQuery(prev: URLSearchParams, edit: (q: URLSearchParams) => void): URLSearchParams {
  const q = new URLSearchParams(pending ?? prev);
  edit(q);
  if (!pending) queueMicrotask(() => { pending = null; });
  pending = q;
  return q;
}

/** One string filter kept in the URL query (replace, not push), so the filter survives navigation and "back". */
export function useQueryParam(key: string, def = ""): [string, (v: string) => void] {
  const [sp, setSp] = useSearchParams();
  const set = useCallback((v: string) => setSp((prev) => nextQuery(prev, (q) => {
    if (v && v !== def) q.set(key, v); else q.delete(key);
  }), { replace: true }), [key, def, setSp]);
  return [sp.get(key) ?? def, set];
}
