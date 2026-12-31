import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, notifyProject } from "../api/client";
import { Switch } from "../components/common";
import { Viewer } from "../components/Viewer";
import { useT } from "../i18n";
import { pickName, seg, type Names, type ToolInfo, type ToolMedia, type ToolParam, type ToolRunOutput, type ToolRunResult } from "../types";
import { canSaveTo, defaultValues, fileName, formatBytes, formatMs, paramProblem, paramsBody, refKey, sliderFits, toolTarget, type FormValue, type ToolRef } from "./helpers";

const text = (v: Names | string | undefined, lang: "en" | "vi") => (typeof v === "string" ? v : pickName(v, lang));

/** Param form + Run + results of one tool on one asset. Used by the Tools page and the asset "Tools" dialog. Key it by tool. `media` = what the target gives the tool. */
export function ToolRunner({ pid, tool, target, fps, media }: { pid: string; tool: ToolInfo; target: ToolRef | null; fps?: number; media?: ToolMedia }) {
  const { t, lang } = useT();
  const [values, setValues] = useState<Record<string, FormValue>>(() => defaultValues(tool.params));
  const [save, setSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ToolRunResult>();
  const [error, setError] = useState<string>();
  const seq = useRef(0);
  const key = target ? refKey(target) : "";
  // another asset: what was shown belongs to the old one
  useEffect(() => { seq.current++; setResult(undefined); setError(undefined); setBusy(false); setSave(false); }, [key]);

  const saveable = tool.canSave && canSaveTo(target);
  // a slot version's frames are saved back as frames (all outputs, in order); anything else saves its first image
  const savesFrames = target?.kind === "version" && media === "frames";
  const problems = Object.fromEntries(tool.params.map((p) => [p.id, paramProblem(p, values[p.id])]).filter(([, v]) => v));
  const blocked = !tool.available ? t("tools.whyUnavailable", { reason: tool.reason ?? t("tools.unavailable") })
    : !target ? t("tools.whyNoTarget")
    : Object.keys(problems).length ? t("tools.whyParams") : "";

  const run = async () => {
    if (!target || blocked) return;
    const n = ++seq.current;
    setBusy(true); setError(undefined); setResult(undefined);
    try {
      const r = await api.post<ToolRunResult>(`/api/p/${seg(pid)}/tools/${seg(tool.plugin)}/${seg(tool.id)}/run`,
        { target: toolTarget(target), params: paramsBody(tool.params, values), ...(saveable && save ? { saveAs: "edit-version" } : {}) });
      if (n !== seq.current) return;
      setResult(r);
      if (r.saved) notifyProject(pid);
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    } finally {
      if (n === seq.current) setBusy(false);
    }
  };

  return (
    <div className="stack tool-runner">
      <fieldset className="tool-form" disabled={busy}>
        {tool.params.length === 0 && <p className="muted small">{t("tools.noParams")}</p>}
        {tool.params.map((p) => (
          <ParamField key={p.id} p={p} value={values[p.id]} problem={problems[p.id] && t(problems[p.id]!.key, problems[p.id]!.params)}
            onChange={(v) => setValues({ ...values, [p.id]: v })} />
        ))}
        {tool.params.length > 0 && <div><button type="button" className="btn btn-ghost small" onClick={() => setValues(defaultValues(tool.params))}>↺ {t("tools.resetParams")}</button></div>}
        {saveable && (
          <Switch checked={save} onChange={setSave} label={t(savesFrames ? "tools.saveAsFrames" : "tools.saveAs")} hint={t(savesFrames ? "tools.saveAsFramesHint" : "tools.saveAsHint")} />
        )}
      </fieldset>
      <div className="row wrap gap">
        <button className="btn btn-primary" onClick={run} disabled={busy || !!blocked} aria-busy={busy} title={blocked || undefined}>
          {busy ? <><i className="spin" />{t("tools.running")}</> : <>▶ {t("tools.run", { name: pickName(tool.names, lang, tool.id) })}</>}
        </button>
        {blocked && !busy && <span className="muted small">{blocked}</span>}
        {busy && <span className="muted small">{t("tools.runningHint")}</span>}
      </div>
      {error && <div className="callout callout-error" role="alert"><b>{t("tools.failed")}</b> {error}</div>}
      {result && <ToolResultView pid={pid} result={result} fps={fps} />}
    </div>
  );
}

function ParamField({ p, value, problem, onChange }: { p: ToolParam; value: FormValue | undefined; problem?: string; onChange: (v: FormValue) => void }) {
  const { lang } = useT();
  const label = pickName(p.label, lang, p.id);
  const desc = text(p.description, lang);
  const id = `tp-${p.id}`;
  if (p.type === "boolean") return <Switch checked={value === true} onChange={onChange} label={label} hint={desc} />;
  let input;
  if (p.type === "select") {
    input = <select id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
      {(p.options ?? []).map((o) => <option key={o.value} value={o.value}>{typeof o.label === "string" ? o.label : pickName(o.label, lang, o.value)}</option>)}</select>;
  } else if (p.type === "number") {
    const num = <input id={id} type="number" inputMode="decimal" className="tool-num" value={String(value ?? "")} min={p.min} max={p.max} step={p.step ?? "any"} aria-invalid={!!problem} onChange={(e) => onChange(e.target.value)} />;
    input = sliderFits(p)
      ? <div className="row gap"><input type="range" className="grow" aria-label={label} min={p.min} max={p.max} step={p.step ?? 1} value={Number.isFinite(Number(value)) ? Number(value) : p.min} onChange={(e) => onChange(e.target.value)} />{num}</div>
      : num;
  } else {
    input = <input id={id} type="text" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}{p.type === "number" && p.min !== undefined && p.max !== undefined && <em className="muted"> {p.min}–{p.max}</em>}</label>
      {input}
      {desc && <span className="muted small">{desc}</span>}
      {problem && <span className="err small">{problem}</span>}
    </div>
  );
}

/** Outputs of one run: images in a grid, frames as a player + strip, audio / video players, files as download links. */
export function ToolResultView({ pid, result, fps }: { pid: string; result: ToolRunResult; fps?: number }) {
  const { t } = useT();
  const images = result.outputs.filter((o) => o.media === "image");
  // a per-frame transform returns one unlabelled image per frame; labelled outputs (atlas, preview…) are separate files
  const asFrames = result.media === "frames" && images.length > 1 && images.every((o) => !o.label);
  const players = result.outputs.filter((o) => o.media === "audio" || o.media === "video");
  const files = result.outputs.filter((o) => !images.includes(o) && !players.includes(o));
  const total = result.outputs.reduce((n, o) => n + o.bytes, 0);
  const saved = result.saved;
  return (
    <section className="tool-result" aria-live="polite">
      <div className="row wrap gap">
        <b className="ok">✓ {t("tools.done", { time: formatMs(result.ms) })}</b>
        <span className="muted small">{t(result.outputs.length === 1 ? "tools.outputs1" : "tools.outputs", { n: result.outputs.length, size: formatBytes(total) })}</span>
        {result.cost !== undefined && <span className="tag">{t("tools.cost", { cost: `$${result.cost.toFixed(result.cost < 0.1 ? 3 : 2)}` })}</span>}
      </div>
      {result.note && <div className="callout small">{result.note}</div>}
      {saved && (
        <div className="callout callout-ok">
          {t(saved.target === "concept" ? "tools.savedConcept" : saved.frames ? "tools.savedSlotFrames" : "tools.savedSlot", { key: saved.key, slot: saved.target.replace(/^slot:/, ""), n: saved.frames ?? 1 })}{" "}
          <Link to={`/p/${seg(pid)}/e/${seg(saved.entity)}`}>{t("tools.openEntity")} →</Link>
        </div>
      )}
      {result.outputs.length === 0 && <div className="empty">{t("tools.noOutputs")}</div>}
      {asFrames && (
        <div className="stack">
          <Viewer media={{ type: "frames", urls: images.map((o) => o.url), fps: fps ?? 12 }} compact />
          <div className="frame-strip" role="list" aria-label={t("tools.frames", { n: images.length })}>
            {images.map((o, i) => <OutFigure key={o.url} o={o} small index={i + 1} />)}
          </div>
        </div>
      )}
      {!asFrames && images.length > 0 && <div className="out-grid">{images.map((o) => <OutFigure key={o.url} o={o} />)}</div>}
      {players.map((o) => (
        <figure key={o.url} className="out-player">
          {o.media === "audio" ? <audio controls preload="metadata" src={o.url} /> : <video controls playsInline preload="metadata" src={o.url} />}
          <figcaption><OutCaption o={o} /></figcaption>
        </figure>
      ))}
      {files.length > 0 && (
        <ul className="list out-files">{files.map((o) => (
          <li key={o.url}><span aria-hidden>📄</span><span className="mono grow">{o.label || fileName(o.url)}</span><span className="muted small">{formatBytes(o.bytes)}</span>
            <a className="btn" href={o.url} download={fileName(o.url)}>↓ {t("tools.download")}</a></li>
        ))}</ul>
      )}
    </section>
  );
}

function OutFigure({ o, small, index }: { o: ToolRunOutput; small?: boolean; index?: number }) {
  return (
    <figure className={`out-fig ${small ? "out-fig-sm" : ""}`} role={small ? "listitem" : undefined}>
      <div className="stage-checker out-img"><img src={o.url} alt={o.label || fileName(o.url)} loading="lazy" /></div>
      <figcaption>{small ? <span className="muted small">{index}</span> : <OutCaption o={o} />}</figcaption>
    </figure>
  );
}

function OutCaption({ o }: { o: ToolRunOutput }) {
  const { t } = useT();
  return (
    <>
      <span className="mono small out-name" title={o.file}>{o.label || fileName(o.url)}</span>
      <span className="muted small">{formatBytes(o.bytes)}</span>
      <a className="btn btn-ghost small" href={o.url} download={fileName(o.url)} title={t("tools.download")} aria-label={`${t("tools.download")}: ${fileName(o.url)}`}>↓</a>
    </>
  );
}
