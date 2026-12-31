import { useState } from "react";
import { useT } from "../i18n";
import { pickName, type Check } from "../types";

/** The frame to show next: the one after `at` in the list, then from the start again. */
export const nextFrame = (frames: number[], at?: number): number => frames[(frames.indexOf(at ?? -1) + 1) % frames.length];

/**
 * What tools measured and agents noticed in the version on screen. It points, the person decides: there is no pass or fail,
 * and Approve works the same with or without it. `note` = the text of an open request on this version.
 */
export function Checks({ checks, note, onFrame, onSendBack }: { checks?: Check[]; note?: string; onFrame?: (frame: number) => void; onSendBack?: (text: string) => void }) {
  const { t, lang } = useT();
  const [at, setAt] = useState<Record<number, number>>({});
  if (!checks?.length) return null;
  const say = (c: Check) => (typeof c.text === "string" ? c.text : pickName(c.text, lang));
  const look = checks.filter((c) => c.level === "look"), info = checks.filter((c) => c.level !== "look");
  const row = (c: Check, i: number) => {
    const next = c.frames?.length ? nextFrame(c.frames, at[i]) : undefined;
    return (
      <li key={i}>
        <span className="check-text">{say(c)}{c.by && <span className="muted small"> · {c.by}</span>}</span>
        {onFrame && next !== undefined && <button type="button" className="btn" onClick={() => { setAt({ ...at, [i]: next }); onFrame(next); }}>{t("checks.frame", { n: next })}</button>}
        {onSendBack && c.level === "look" && (note?.includes(say(c))
          ? <span className="badge badge-redo">{t("checks.inNote")}</span>
          : <button type="button" className="btn" onClick={() => onSendBack(say(c))}>↺ {t("checks.sendBack")}</button>)}
      </li>
    );
  };
  return (
    <div className="checks">
      {look.length > 0 && <section className="callout" aria-label={t("checks.look")}><b>{t("checks.look")}</b><ul>{look.map(row)}</ul></section>}
      {info.length > 0 && <details className="sub"><summary>{t("checks.info", { n: info.length })}</summary><ul>{info.map((c, i) => row(c, look.length + i))}</ul></details>}
    </div>
  );
}
