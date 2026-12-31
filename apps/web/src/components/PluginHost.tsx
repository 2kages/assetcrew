import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../i18n";
import { pickName } from "../types";
import type { EditorContext, EditorDef } from "../../../../packages/plugin-sdk/src/web";
import { editorsFor, usePluginHost } from "../plugins";
import { Modal } from "./common";

export interface PluginTarget { accepts: "image" | "frames" | "map" | "audio" | "glb"; ctx: Omit<EditorContext, "t"> }

/** Lists the editors of active web plugins whose `accepts` matches, mounts the chosen one (a single match opens directly). */
export function PluginHost({ target, onClose }: { target: PluginTarget; onClose: () => void }) {
  const { t, lang } = useT();
  const active = usePluginHost((s) => s.active);
  const list = useMemo(() => editorsFor(active, target.accepts), [active, target.accepts]);
  const [chosen, setChosen] = useState<EditorDef | null>(list.length === 1 ? list[0] : null);
  return (
    <Modal title={chosen ? pickName(chosen.manifest.names, lang) : t("plugin.title")} onClose={onClose} wide>
      {list.length === 0 && <p className="muted">{t("plugin.none")}</p>}
      {!chosen && list.length > 1 && (
        <div className="stack"><p className="muted">{t("plugin.choose")}</p>
          {list.map((p) => <button key={p.manifest.id} className="btn" onClick={() => setChosen(p)}>{pickName(p.manifest.names, lang)}</button>)}</div>
      )}
      {chosen && <Mount plugin={chosen} ctx={target.ctx} />}
    </Modal>
  );
}

function Mount({ plugin, ctx }: { plugin: EditorDef; ctx: PluginTarget["ctx"] }) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  useEffect(() => {
    const el = ref.current!;
    const cleanup = plugin.mount(el, { ...ctxRef.current, t });
    return () => { if (typeof cleanup === "function") cleanup(); };
    // t changes with the language; remounting would lose edits, so mount once per plugin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plugin]);
  return <div ref={ref} className="plugin-mount" />;
}
