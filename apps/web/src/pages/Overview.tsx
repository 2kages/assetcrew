import { Link } from "react-router-dom";
import { useApi } from "../api/hooks";
import { Async, AtButton, mention } from "../components/common";
import { useT } from "../i18n";
import { pickName, seg, REVIEW_STATES, type Overview as OverviewT, type ReviewState } from "../types";
import { entityKinds, kindById, kindRoute, stageIsAudio, useProject } from "../layout/project";
import { ImportDraftBanner } from "./Import";
import { DesignCard } from "./GameUi";

const stageLabel = (t: (k: string) => string, s: string) => (t("stage." + s) === "stage." + s ? s : t("stage." + s));

export function Overview() {
  const { project, reload } = useProject();
  const { t } = useT();
  const ov = useApi<OverviewT>(`/api/p/${seg(project.id)}/overview`);
  return (
    <div className="page">
      <h1>{t("overview.title")}</h1>
      {project.importState === "draft" && <ImportDraftBanner project={project} onDone={() => { reload(); ov.reload(); }} />}
      {project.importState !== "draft" && <DesignCard pid={project.id} />}
      <Async state={ov}>{(o) => <OverviewBody o={o} />}</Async>
    </div>
  );
}

export function OverviewBody({ o }: { o: OverviewT }) {
  const { project } = useProject();
  const { t, lang } = useT();
  const empty = !o.rows.some((r) => r.total > 0) && o.missing.length === 0;
  const stages = [...new Set(o.rows.flatMap((r) => Object.keys(r.byStage)))];
  const limit = o.budget?.weekLimit; // null = the person set none: the spend alone
  const pct = o.budget && limit != null ? Math.min(100, (o.budget.weekSpent / Math.max(0.01, limit)) * 100) : 0;
  return (
    <>
      {o.budget && (
        <section className="card block"><h2>{t(limit == null ? "overview.spentWeek" : "overview.budget")}</h2>
          {limit != null && <div className="meter" role="meter" aria-valuenow={o.budget.weekSpent} aria-valuemax={limit}><i style={{ width: pct + "%" }} className={pct > 85 ? "hot" : ""} /></div>}
          <div className="muted small">{limit == null ? t("overview.spentOnly", { spent: "$" + o.budget.weekSpent.toFixed(2) }) : t("overview.spent", { spent: "$" + o.budget.weekSpent.toFixed(2), limit: "$" + limit.toFixed(limit % 1 ? 2 : 0) })}</div></section>
      )}
      {empty ? <FirstAssets /> : <>
      <section className="card block"><h2>{t("overview.matrix")}</h2>
        <div className="legend">{REVIEW_STATES.map((s) => <span key={s}><i className={`dot dot-${s}`} /> {t("state." + s)}</span>)}</div>
        <div className="scroll-x">
          <table className="matrix">
            <thead><tr><th />{stages.map((s) => <th key={s}>{stageLabel(t, s)}</th>)}</tr></thead>
            <tbody>{o.rows.map((r) => (
              <tr key={r.kind}>
                <th><Link to={kindRoute(project, r.kind)}>{kindById(project, r.kind)?.icon} {pickName(kindById(project, r.kind)?.names, lang, r.kind)} <em>{r.total}</em></Link></th>
                {stages.map((s) => <td key={s}>{r.byStage[s] ? <Cell c={r.byStage[s]} total={r.total} to={(st) => kindRoute(project, r.kind, { stage: s, state: st })} /> : <span className="muted">–</span>}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      <section className="card block"><h2>{t("overview.missing")} <em className="muted">{o.missing.length}</em></h2>
        {o.missing.length === 0 ? <div className="empty">{t("overview.noMissing")}</div> : (
          <ul className="list">{o.missing.map((m, i) => {
            const label = [m.entity, m.slot ?? stageLabel(t, m.stage)].join(" · ");
            const audio = stageIsAudio(project, m.stage);
            return (
              <li key={i}><Link to={audio ? `/p/${project.id}/audio?q=${encodeURIComponent(m.entity)}` : `/p/${project.id}/e/${encodeURIComponent(m.entity)}`}>{label}</Link>
                <span className="grow" /><span className="muted small">{stageLabel(t, m.stage)}</span>
                <AtButton mention={mention(project.id, audio ? "audio" : m.slot ? "slot" : "entity", m.entity, label, m.slot ? { slot: m.slot } : {})} /></li>
            );
          })}</ul>
        )}
      </section>
      </>}
    </>
  );
}

/** A project without a single asset: how the first ones get here. */
function FirstAssets() {
  const { project } = useProject();
  const { t } = useT();
  const kind = entityKinds(project)[0];
  return (
    <section className="card block"><h2>{t("overview.firstTitle")}</h2>
      <ol>
        <li>{t("overview.firstAgent")} <span className="mono small">{project.root}</span></li>
        <li>{t("overview.firstEntity")}</li>
        <li>{t("overview.firstImport")}</li>
      </ol>
      <div className="row wrap gap">
        {kind && <Link className="btn btn-primary" to={kindRoute(project, kind.id)}>＋ {t("entity.add")}</Link>}
        <Link className="btn" to="/import">{t("import.title")}</Link>
      </div>
    </section>
  );
}

function Cell({ c, total, to }: { c: Record<ReviewState, number>; total: number; to: (state: ReviewState) => string }) {
  const { t } = useT();
  return (
    <div className="cell" title={REVIEW_STATES.map((s) => `${t("state." + s)}: ${c[s]}`).join(" · ")}>
      <div className="bar">{REVIEW_STATES.map((s) => c[s] > 0 && <i key={s} className={`seg-${s}`} style={{ flex: c[s] }} />)}</div>
      <div className="nums">{REVIEW_STATES.map((s) => c[s]
        ? <Link key={s} to={to(s)} className="num-link" title={`${t("state." + s)}: ${c[s]}`}><i className={`dot dot-${s}`} />{c[s]}</Link>
        : <span key={s} className="zero"><i className={`dot dot-${s}`} />0</span>)}</div>
      <span className="sr-only">{total}</span>
    </div>
  );
}
