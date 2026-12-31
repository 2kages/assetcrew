import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { Modal } from "../components/common";
import { useT } from "../i18n";
import { useStudio } from "../store";
import type { ImportReport, ProjectInfo } from "../types";
import { seg } from "../types";

type Scan = ImportReport & { suggestedId: string; suggestedNames: { en: string; vi?: string }; existing?: string };

/** Rule list + counts + unmatched folders of an import report (also used by the draft banner on the overview). */
export function ImportReportView({ r }: { r: ImportReport }) {
  const { t } = useT();
  const kinds = Object.entries(r.counts.byKind);
  return (
    <div className="import-report">
      <div className={`callout ${r.standard ? "" : "callout-error"}`} role="status">
        <b>{r.standard ? t("import.standard") : t("import.notStandard")}</b>
        <div className="small muted">{t("import.coverage", { matched: r.matchedAssets, total: r.assetFiles, pct: Math.round(r.coverage * 100) })}{r.truncated ? ` · ${t("import.truncated")}` : ""}</div>
      </div>
      <ul className="import-rules">
        {r.rules.map((x) => <li key={x.id}><span className={x.ok ? "ok" : "err"}>{x.ok ? "✓" : "✗"}</span> <b>{t(`import.rule.${x.id}`)}</b> <span className="muted small">{x.detail}</span></li>)}
      </ul>
      {(kinds.length > 0 || r.counts.audio + r.counts.maps + r.counts.ui > 0) && (
        <div className="chips">
          {kinds.map(([k, n]) => <span key={k} className="badge">{k} · {n}</span>)}
          {r.counts.audio > 0 && <span className="badge">🔊 {r.counts.audio}</span>}
          {r.counts.maps > 0 && <span className="badge">🗺️ {r.counts.maps}</span>}
          {r.counts.ui > 0 && <span className="badge">🎛️ {r.counts.ui}</span>}
        </div>
      )}
      {r.unmatched.topDirs.length > 0 && (
        <details>
          <summary className="small">{t("import.unmatched", { n: r.unmatched.count })}</summary>
          <ul className="small muted">{r.unmatched.topDirs.map((d) => <li key={d.dir}><code>{d.dir}/</code> · {d.files}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** Start the agent import: open the new draft project with the chat composer pre-filled with the server's brief. */
export function openImportChat(brief: string) {
  useStudio.setState({ sessionId: null, chips: [], draft: brief, chatOpen: true, chatCollapsed: false });
}

type DirList = { path: string; home: string; parent: string | null; dirs: { name: string; standard: boolean }[] };

/** Browse the server's folders (the browser can't give a real path) and pick one as the game root. */
export function FolderPicker({ start, onPick, onClose }: { start: string; onPick: (p: string) => void; onClose: () => void }) {
  const { t } = useT();
  const [list, setList] = useState<DirList | null>(null);
  const [err, setErr] = useState("");
  const open = async (p: string, fallback = false) => {
    setErr("");
    try { setList(await api.get<DirList>(`/api/import/dirs?path=${encodeURIComponent(p)}`)); }
    catch (e: any) { if (fallback) open("~"); else setErr(e.message); }
  };
  useEffect(() => { open(start.trim() || "~", true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const short = (p: string) => list && (p === list.home ? "~" : p.startsWith(list.home + "/") ? "~" + p.slice(list.home.length) : p);
  return (
    <Modal title={t("import.pickTitle")} onClose={onClose} wide>
      <div className="folder-picker">
        <div className="row">
          <button className="btn" disabled={!list?.parent} onClick={() => list?.parent && open(list.parent)} title={t("import.pickUp")}>↑</button>
          <button className="btn" onClick={() => open("~")} title="~">🏠</button>
          <code className="grow folder-path">{list ? short(list.path) : "…"}</code>
        </div>
        {err && <div className="callout callout-error" role="alert">{err}</div>}
        <ul className="folder-list">
          {list?.dirs.map((d) => (
            <li key={d.name}><button className="btn btn-ghost" onClick={() => open(`${list.path}/${d.name}`)}>
              📁 {d.name}{d.standard && <span className="badge">asset-studio</span>}
            </button></li>
          ))}
          {list && list.dirs.length === 0 && <li className="muted small">{t("import.pickEmpty")}</li>}
        </ul>
        <div className="row end">
          <button className="btn" onClick={onClose}>{t("app.cancel")}</button>
          <button className="btn btn-primary" disabled={!list} onClick={() => list && onPick(short(list.path)!)}>{t("import.pickThis")}</button>
        </div>
      </div>
    </Modal>
  );
}

export function ImportPage() {
  const { t } = useT();
  const nav = useNavigate();
  const [root, setRoot] = useState("");
  const [scan, setScan] = useState<Scan | null>(null);
  const [id, setId] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [nameVi, setNameVi] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [picking, setPicking] = useState(false);
  const theme = useStudio((x) => x.theme);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]); // outside the Shell, which sets it elsewhere

  const check = async () => {
    setBusy(true); setErr(""); setScan(null);
    try {
      const r = await api.post<Scan>("/api/import/scan", { root });
      setScan(r); setId(r.suggestedId); setNameEn(r.suggestedNames.en); setNameVi(r.suggestedNames.vi ?? "");
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const go = async (mode: "auto" | "force" | "agent") => {
    setBusy(true); setErr("");
    try {
      const r = await api.post<{ project: ProjectInfo; report: ImportReport }>("/api/import", { root, id, names: { en: nameEn || id, vi: nameVi || undefined }, mode });
      if (mode === "agent" && r.report.brief) openImportChat(r.report.brief);
      nav(`/p/${seg(r.project.id)}/overview`);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="page narrow import-page">
      <div className="row"><Link to="/" className="btn btn-ghost">← {t("app.back")}</Link></div>
      <h1>{t("import.title")}</h1>
      <p className="muted">{t("import.intro")}</p>
      <section className="card block form">
        <label className="field"><span>{t("import.root")}</span>
          <div className="row">
            <input className="grow" value={root} placeholder="~/projects/my-game" onChange={(e) => { setRoot(e.target.value); setScan(null); }} onKeyDown={(e) => { if (e.key === "Enter" && root.trim()) check(); }} autoFocus />
            <button className="btn" type="button" onClick={() => setPicking(true)}>📁 {t("import.pick")}</button>
          </div></label>
        {picking && <FolderPicker start={root} onClose={() => setPicking(false)} onPick={(p) => { setRoot(p); setScan(null); setPicking(false); }} />}
        <div className="row end"><button className="btn btn-primary" disabled={!root.trim() || busy} onClick={check}>{busy && !scan ? t("app.loading") : t("import.check")}</button></div>
        {err && <div className="callout callout-error" role="alert">{err}</div>}
      </section>

      {scan && (
        <section className="card block form">
          <ImportReportView r={scan} />
          {scan.existing ? <div className="callout callout-error">{t("import.exists", { id: scan.existing })}</div> : (
            <>
              <div className="row wrap">
                <label className="field"><span>{t("import.id")}</span><input value={id} onChange={(e) => setId(e.target.value.toLowerCase())} /></label>
                <label className="field"><span>{t("import.nameEn")}</span><input value={nameEn} onChange={(e) => setNameEn(e.target.value)} /></label>
                <label className="field"><span>{t("import.nameVi")}</span><input value={nameVi} onChange={(e) => setNameVi(e.target.value)} /></label>
              </div>
              {scan.standard ? (
                <div className="row end"><button className="btn btn-primary" disabled={busy || !id} onClick={() => go("auto")}>{t("import.import")}</button></div>
              ) : (
                <>
                  <p className="small muted">{t("import.agentHint")}</p>
                  <div className="row end wrap">
                    <button className="btn" disabled={busy || !id} onClick={() => go("force")} title={t("import.asIsHint")}>{t("import.asIs")}</button>
                    <button className="btn btn-primary" disabled={busy || !id} onClick={() => go("agent")}>🤖 {t("import.withAgent")}</button>
                  </div>
                </>
              )}
            </>
          )}
        </section>
      )}

      <details className="card block small">
        <summary>{t("import.layoutTitle")}</summary>
        <pre className="import-layout">{`asset-studio/
  project.yaml                         (optional)
  entities/<id>/entity.json            {kind, names, group, level, fields}
  entities/<id>/concept/r<N>/A.png     B.png C.png
  entities/<id>/anim/<slot>/v01/0001.png …  meta.json {fps}
  entities/<id>/model/<name>.glb
  audio/<sound|music|voice>/<id>/v01/a.ogg
  maps/<id>.png
  ui/<group>/<name>.png
  ui/tokens.json                       (optional)`}</pre>
        <p className="muted">{t("import.layoutDoc")}</p>
      </details>
    </div>
  );
}

/** Banner on the overview of a draft (agent import in progress): re-check the mapping, apply it, or reopen the brief. */
export function ImportDraftBanner({ project, onDone }: { project: ProjectInfo; onDone: () => void }) {
  const { t } = useT();
  const [r, setR] = useState<(ImportReport & { hasMapping: boolean }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(""); try { await f(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const check = () => run(async () => setR(await api.get(`/api/import/${seg(project.id)}/check`)));
  const apply = () => run(async () => { await api.post(`/api/import/${seg(project.id)}/apply`); onDone(); });
  const brief = () => run(async () => { const x = await api.get<ImportReport>(`/api/import/${seg(project.id)}/check`); if (x.brief) openImportChat(x.brief); });
  return (
    <section className="card block form" role="status">
      <h2>{t("import.draftTitle")}</h2>
      <p className="small muted">{t("import.draftHint")}</p>
      <div className="row wrap">
        <button className="btn" disabled={busy} onClick={check}>{t("import.recheck")}</button>
        <button className="btn" disabled={busy} onClick={brief}>🤖 {t("import.reopenBrief")}</button>
        <span className="grow" />
        <button className="btn btn-primary" disabled={busy || (r !== null && !r.hasMapping)} onClick={apply}>{t("import.apply")}</button>
      </div>
      {err && <div className="callout callout-error" role="alert">{err}</div>}
      {r && (r.hasMapping ? <ImportReportView r={r} /> : <div className="small muted">{t("import.noMapping")}</div>)}
    </section>
  );
}
