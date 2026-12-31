import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useT } from "../i18n";
import { pickName, thumbUrl, type EntitySummary, type KindDef } from "../types";
import { openImage } from "./ImageLightbox";
import { AtButton, StateDot, mention } from "./common";

/** Minimal card: image, name, one status dot per kind stage, @. Everything else lives in the detail page. */
export function EntityCard({ e, kind, pid, onRestore, children }: { e: EntitySummary; kind?: KindDef; pid: string; onRestore?: () => void; children?: ReactNode }) {
  const { t, lang } = useT();
  const name = pickName(e.names, lang, e.id);
  const stages = kind?.stages ?? Object.keys(e.stages);
  return (
    <Link to={`/p/${pid}/e/${e.id}`} className={`card ecard ${e.archived ? "is-archived" : ""}`}>
      <div className="ecard-img stage-checker">
        {e.thumb ? <><img src={thumbUrl(e.thumb, 320)} alt="" loading="lazy" />
          <button className="btn ecard-zoom" onClick={(ev) => { ev.preventDefault(); ev.stopPropagation(); openImage(e.thumb!); }} aria-label={t("lightbox.open")} title={t("lightbox.open")}>⤢</button></>
          : <span className="muted small">{t("entity.missingTitle")}</span>}
      </div>
      <div className="ecard-foot">
        <span className="ecard-name" title={name}>{name}</span>
        <div className="ecard-row"><span className="dots">{stages.map((s) => <StateDot key={s} state={e.stages[s] ?? "missing"} label={t("stage." + s) === "stage." + s ? s : t("stage." + s)} />)}</span><span className="grow" />
        {e.archived && onRestore
          ? <button className="btn" onClick={(ev) => { ev.preventDefault(); ev.stopPropagation(); onRestore(); }}>{t("action.restore")}</button>
          : <AtButton mention={mention(pid, "entity", e.id, name)} />}</div>
        {children}
      </div>
    </Link>
  );
}
