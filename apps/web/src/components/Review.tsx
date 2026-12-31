import { useState } from "react";
import { useT } from "../i18n";
import type { RedoInfo, ReviewState } from "../types";

/** Review controls shared by animation slots, concepts, audio, maps and UI items: approve or send back what is on screen, and the redo loop (docs/contract.md "Notes and redo"). */

/** Files and revision of the version, option or take on screen, as the API gave them. */
export const onScreen = (x: { path?: string; files?: string[]; rev?: string } | undefined): { files?: string[]; rev?: string } => (x ? { files: x.files ?? (x.path ? [x.path] : []), rev: x.rev } : {});
/** Body of "approve what is on screen": names the version, its files and their revision, so the server refuses when an agent wrote others or painted over them after this page was loaded. It becomes the chosen one. `seen`: every version this page lists, so one that came later still waits for the person. */
export const approveBody = (target: string, version: string, shown: { path?: string; files?: string[]; rev?: string } | undefined, seen?: string[]) => ({ target, state: "approved" as const, version, ...onScreen(shown), ...(seen ? { seen } : {}) });

/** Body of "send this back": the version on screen, when the item has versions (the server refuses one it does not know). */
export const redoBody = (version?: string): { state: ReviewState; version?: string } => ({ state: "redo", ...(version ? { version } : {}) });

/**
 * `shown` = name of what Approve is about (the version on screen); undefined = nothing to approve yet, "" = the item has no versions.
 * `isPick` = it is the chosen one, which the state belongs to. `back` = name of what "Send back" is about (default `shown`); `sent` = that one is already sent back and unanswered.
 * `keep` = a newer version waits beside an approved one: approve the old one again, which settles the newer one.
 */
export function ReviewButtons({ state, shown, isPick, back = shown, sent, keep, onApprove, onUnapprove, onRedo }: {
  state: ReviewState; shown?: string; isPick: boolean; back?: string; sent?: boolean; keep?: { id: string; onKeep: () => void }; onApprove: () => void; onUnapprove: () => void; onRedo: () => void;
}) {
  const { t } = useT();
  return (
    <div className="row gap wrap">
      {state === "approved" && isPick
        ? <button className="btn" onClick={onUnapprove}>{t("action.unapprove")}</button>
        : !(keep && keep.id === shown) && <button className="btn btn-ok" disabled={shown === undefined} title={shown === undefined ? t("review.chooseFirst") : undefined} onClick={onApprove}>✓ {shown ? t("action.approveThis", { id: shown }) : t("action.approve")}</button>}
      {keep && <button className="btn" title={t("review.keepHint")} onClick={keep.onKeep}>{t("action.keepThis", { id: keep.id })}</button>}
      {(state !== "redo" || (back && !sent)) && <button className="btn" onClick={onRedo}>↺ {back ? t("action.sendBackThis", { id: back }) : t("action.sendBack")}</button>}
    </div>
  );
}

function NoteBox({ value, onSave, ask }: { value: string; onSave: (v: string) => void; ask?: boolean }) {
  const { t } = useT();
  const [v, setV] = useState(value);
  return <textarea className="note" rows={1} value={v} placeholder={t(ask ? "review.askPlaceholder" : "concept.notePlaceholder")} aria-label={t("concept.note")} onChange={(ev) => setV(ev.target.value)} onBlur={() => { if (v !== value) onSave(v); }} />;
}

/** The note is not about the version on top: it is the finished request, or the remark on the approved one. */
export const noteIsOld = (x: RedoInfo): boolean => { const top = x.answeredBy ?? x.newer; return !!top && x.noteFor !== top; };

/** The note of an item. Folded away when it is not an open request: the item is approved (also beside a newer version), or a newer version answered it (RedoLine shows the text then). */
export function ItemNote({ state, value, answered, onSave }: { state: ReviewState; value: string; answered?: boolean; onSave: (v: string) => void }) {
  const { t } = useT();
  const box = <NoteBox key={value} value={value} onSave={onSave} ask={state === "redo"} />;
  return (state === "approved" || answered) && value ? <details className="sub"><summary>{t("concept.note")}</summary>{box}</details> : box;
}

/** Where the item stands: approved before and changed since, approved with a newer version nobody has looked at, or in the redo loop: which version was sent back, or that a newer one answers the request and waits for the person. */
export function RedoLine({ x, name = (id) => id, onCompare }: { x: { state: ReviewState; note?: string } & RedoInfo; name?: (id: string) => string; /** absent = the two cannot be put side by side */ onCompare?: () => void }) {
  const { t } = useT();
  const on = x.redoOn && name(x.redoOn);
  const stale = () => {
    if (!x.stale) return null;
    const shown = x.stale.files.slice(0, 3).map((f) => f.split("/").slice(-2).join("/")).join(", "); const more = x.stale.files.length - 3;
    return <div className="callout callout-warn" role="note"><span>{t(`review.stale.${x.stale.why}`)} {t("review.staleAgain")}{shown && <> <span className="mono small" title={x.stale.files.join("\n")}>{shown}{more > 0 && ` +${more}`}</span></>}</span></div>;
  };
  if (x.newer) return (<>
    <div className="callout callout-warn redo-answer" role="note">
      <span><b>{t("review.newer", { id: name(x.newer) })}</b>{x.stillApproved && `. ${t("review.stillApproved", { id: name(x.stillApproved) })}`}</span>
      {onCompare && <button type="button" className="btn" onClick={onCompare}>⇄ {t("anim.compare")}</button>}
    </div>
    {stale()}
  </>);
  if (x.stale && !on) return stale();
  const still = x.stale ? stale() : x.stillApproved && <div className="small">✓ {t("review.stillApproved", { id: name(x.stillApproved) })}</div>;
  if (!x.answeredBy) return x.state === "redo" && on ? <><div className="small muted">↺ {t("review.sentBack", { id: on })}</div>{still}</> : null;
  return (<>
    <div className="callout callout-warn redo-answer" role="note">
      <span>{x.note && !x.noteFor ? t("review.asked", { note: x.note }) : t("review.askedPlain")}{on && ` (${on})`}. <b>{t("review.newer", { id: name(x.answeredBy) })}</b></span>
      {onCompare && <button type="button" className="btn" onClick={onCompare}>⇄ {t("anim.compare")}</button>}
    </div>
    {still}
  </>);
}
