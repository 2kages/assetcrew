import { useCallback, useEffect, useRef, useState } from "react";
import { api, onProjectChange } from "./client";

export interface ApiState<T> { data: T | undefined; error: string | undefined; loading: boolean; reload: () => void; set: (d: T) => void }

/** GET with stale-while-reload; refetches when the project emits a change. path=null → idle. */
export function useApi<T>(path: string | null): ApiState<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);
  const cur = useRef(path);
  cur.current = path;

  const load = useCallback(() => {
    if (!path) return;
    const n = ++seq.current;
    setLoading(true);
    api.get<T>(path).then(
      (d) => { if (n === seq.current) { setData(d); setError(undefined); setLoading(false); } },
      (e: Error) => { if (n === seq.current) { setError(e.message); setLoading(false); } },
    );
  }, [path]);

  useEffect(() => {
    setData(undefined);
    setError(undefined);
    load();
  }, [load]);

  useEffect(() => {
    const off = onProjectChange((pid) => {
      if (cur.current && cur.current.includes(`/p/${pid}/`)) load();
    });
    return () => { off(); };
  }, [load]);

  return { data, error, loading, reload: load, set: setData };
}
