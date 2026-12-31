import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useT } from "../i18n";
import { useStudio } from "../store";
import type { MentionRef, Provenance, ReviewState } from "../types";
import type { ApiState } from "../api/hooks";

/** "Chạy nhanh" → "chay_nhanh": id suggested from a name (strips accents). */
export function slugId(s: string, sep = "_"): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, sep).replace(new RegExp(`^${sep}+|${sep}+$`, "g"), "");
}

export function StateDot({ state, label }: { state: ReviewState; label?: string }) {
  const { t } = useT();
  return <span className={`dot dot-${state}`} role="img" aria-label={`${label ? label + ": " : ""}${t("state." + state)}`} title={`${label ? label + ": " : ""}${t("state." + state)}`} />;
}

export function StateBadge({ state }: { state: ReviewState }) {
  const { t } = useT();
  return <span className={`badge badge-${state}`}><i className={`dot dot-${state}`} />{t("state." + state)}</span>;
}

export function AtButton({ mention, text, className = "" }: { mention: MentionRef; text?: string; className?: string }) {
  const { t } = useT();
  const add = useStudio((s) => s.addMention);
  return (
    <button type="button" className={`at-btn ${className}`} title={`${t("action.mention")}: ${mention.label}`} aria-label={`${t("action.mention")}: ${mention.label}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); add(mention, text !== undefined ? { text } : undefined); }}>@</button>
  );
}

export function Async<T>({ state, children }: { state: ApiState<T>; children: (data: T) => ReactNode }) {
  const { t } = useT();
  if (state.data !== undefined) return <>{children(state.data)}</>;
  if (state.error) return <div className="callout callout-error">{t("app.error")}: {state.error} <button className="btn" onClick={state.reload}>{t("app.retry")}</button></div>;
  return <div className="muted pad">{t("app.loading")}</div>;
}

/** Any address no page answers to, inside a project or outside of one. */
export function NotFound() {
  const { t } = useT();
  const { pid } = useParams();
  const { pathname } = useLocation();
  const theme = useStudio((s) => s.theme);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]); // outside a project the Shell does not set it
  return (
    <div className="page narrow">
      <section className="card block">
        <h1>{t("app.notFound")}</h1>
        <p>{t("app.notFoundLead")} <span className="mono small">{pathname}</span></p>
        <Link className="btn btn-primary" to={pid ? `/p/${encodeURIComponent(pid)}/overview` : "/"}>← {t(pid ? "app.toOverview" : "app.toStart")}</Link>
      </section>
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { t } = useT();
  useEffect(() => {
    // Escape closes the image viewer first when it is open above the dialog
    const k = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector(".lightbox") && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head"><h3>{title}</h3><button className="btn btn-ghost" onClick={onClose} aria-label={t("app.close")}>✕</button></header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

/** Global saving / saved / error indicator (bottom of the screen). */
export function SaveToast() {
  const save = useStudio((s) => s.save);
  const { t } = useT();
  if (!save) return null;
  return (
    <div className={`toast toast-${save.kind}`} role="status" aria-live="polite">
      {save.kind === "saving" && <i className="spin" />}
      {save.kind === "saved" ? "✓ " : save.kind === "error" ? "⚠ " : ""}
      {save.kind === "saving" ? save.text || t("app.saving") : save.text}
    </div>
  );
}

export function mention(project: string, type: MentionRef["type"], id: string, label: string, extra: Partial<MentionRef> = {}): MentionRef {
  return { project, type, id, label, ...extra };
}

/** On/off switch with a label (and an optional hint line). `busy` shows a spinner and blocks changes. */
export function Switch({ checked, onChange, label, hint, disabled, busy }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean; busy?: boolean }) {
  return (
    <label className={`switch-row ${disabled || busy ? "is-disabled" : ""}`}>
      <span className="switch"><input type="checkbox" role="switch" checked={checked} disabled={disabled || busy} aria-busy={busy} onChange={(e) => onChange(e.target.checked)} /><i aria-hidden /></span>
      <span className="switch-text"><span>{busy && <i className="spin" />}{label}</span>{hint && <span className="muted small">{hint}</span>}</span>
    </label>
  );
}

/** "Details" drawer of a generated file: model, cost, time, prompt, note (round.json / meta.json / a sidecar), like the concept and version details. */
export function MadeDetails({ p, title }: { p: Provenance; title?: string }) {
  const { t, lang } = useT();
  const when = p.time && !Number.isNaN(Date.parse(p.time)) ? new Date(p.time).toLocaleString(lang) : p.time;
  return (
    <details className="sub"><summary>{title ?? t("app.details")}</summary>
      <dl className="kv"><dt>{t("concept.model")}</dt><dd>{p.model ?? "-"}</dd>
        <dt>{t("concept.cost")}</dt><dd>{p.cost !== undefined ? `$${p.cost.toFixed(p.cost > 0 && p.cost < 0.1 ? 4 : 2)}` : "-"}</dd>
        {when && <><dt>{t("app.made")}</dt><dd>{when}</dd></>}
        {p.prompt && <><dt>{t("concept.prompt")}</dt><dd>{p.prompt}</dd></>}
        {p.note && <><dt>{t("concept.note")}</dt><dd>{p.note}</dd></>}</dl></details>
  );
}
