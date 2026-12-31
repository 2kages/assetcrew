import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { useApi } from "../api/hooks";
import { mention } from "../components/common";
import { useT } from "../i18n";
import { pickName, seg, type AudioItem, type EntityDetail, type EntitySummary, type Lang, type MapItem, type MentionRef } from "../types";
import { Icon, type IconName } from "./icons";
import { fuzzy } from "./turns";

/** One row of the @ / slash popover. `drill` rows (entities) open their slots with → or the chevron. */
export type SuggestItem = { key: string; label: string; sub?: string; icon?: IconName; thumb?: string; drill?: string } &
  ({ mention: MentionRef; text?: undefined } | { text: string; mention?: undefined });

type Skill = { id: string; description: string; scope: "project" | "global" };
const MAX = 40;

/** Items for `@query` (assets of the project) and `/query` (quick actions + project skills). */
export function useSuggestItems(pid: string, lang: Lang, trig: { ch: "@" | "/"; query: string } | undefined,
  data: { entities?: EntitySummary[]; audio?: AudioItem[]; maps?: MapItem[] }, quick: string[]) {
  const { t } = useT();
  const [drill, setDrill] = useState<{ id: string; detail?: EntityDetail; error?: boolean } | null>(null);
  const skills = useApi<Skill[]>(trig?.ch === "/" ? `/api/p/${seg(pid)}/skills` : null);
  useEffect(() => { if (!trig) setDrill(null); }, [trig?.ch, !trig]); // eslint-disable-line react-hooks/exhaustive-deps

  const openDrill = (id: string) => {
    setDrill({ id });
    api.get<EntityDetail>(`/api/p/${seg(pid)}/entities/${seg(id)}`).then((d) => setDrill((cur) => (cur?.id === id ? { id, detail: d } : cur)), () => setDrill((cur) => (cur?.id === id ? { id, error: true } : cur)));
  };

  const items = useMemo((): SuggestItem[] => {
    if (!trig) return [];
    const q = trig.query;
    if (trig.ch === "/") {
      const quickItems: SuggestItem[] = quick.map((k) => ({ key: "q:" + k, label: k, icon: "slash", text: k }));
      const sk: SuggestItem[] = (skills.data ?? []).map((s) => ({ key: "s:" + s.id, label: s.id, sub: s.description, icon: "bot", text: t("agent.useSkill", { id: s.id }) }));
      return [...quickItems, ...sk].filter((x) => !q || fuzzy(q, x.label)).slice(0, MAX);
    }
    if (drill) {
      const d = drill.detail; if (!d) return [];
      const name = pickName(d.names, lang, d.id);
      return [
        { key: "e:" + d.id, label: name, sub: t("chat.wholeEntity"), thumb: d.thumb, mention: mention(pid, "entity", d.id, name) },
        ...d.slots.map((s): SuggestItem => {
          const sn = pickName(s.names, lang, s.id);
          return { key: `s:${d.id}:${s.id}`, label: `${name} · ${sn}`, sub: t("state." + s.state), icon: "image", mention: mention(pid, "slot", d.id, `${name} · ${sn}`, { slot: s.id }) };
        }),
      ].filter((x, i) => i === 0 || !q || fuzzy(q, x.label));
    }
    const ents: SuggestItem[] = (data.entities ?? []).filter((e) => !e.archived).map((e) => {
      const name = pickName(e.names, lang, e.id);
      return { key: "e:" + e.id, label: name, sub: e.id !== name ? `${e.kind} · ${e.id}` : e.kind, thumb: e.thumb, drill: e.id, mention: mention(pid, "entity", e.id, name) };
    });
    const aud: SuggestItem[] = (data.audio ?? []).filter((a) => !a.archived).map((a) => {
      const name = pickName(a.names, lang, a.id);
      return { key: "a:" + a.id, label: name, sub: t("audio." + a.kind), icon: "music", mention: mention(pid, "audio", a.id, name) };
    });
    const mp: SuggestItem[] = (data.maps ?? []).map((m) => {
      const name = pickName(m.names, lang, m.id);
      return { key: "m:" + m.id, label: name, sub: t("nav.maps"), icon: "map", thumb: m.thumb, mention: mention(pid, "map", m.id, name) };
    });
    return [...ents, ...aud, ...mp].filter((x) => !q || fuzzy(q, x.label, x.key.slice(2))).slice(0, MAX);
  }, [trig?.ch, trig?.query, drill, data.entities, data.audio, data.maps, skills.data, quick.join("|"), lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const loading = !!trig && (trig.ch === "/" ? !skills.data && !skills.error : drill ? !drill.detail && !drill.error : !data.entities);
  return { items, loading, drill, openDrill, closeDrill: () => setDrill(null) };
}

export function SuggestList({ items, active, setActive, onPick, onDrill, loading, title, onBack }: {
  items: SuggestItem[]; active: number; setActive: (i: number) => void; onPick: (it: SuggestItem) => void; onDrill: (id: string) => void;
  loading: boolean; title?: string; onBack?: () => void;
}) {
  const { t } = useT();
  useEffect(() => { document.getElementById(`sg-${active}`)?.scrollIntoView({ block: "nearest" }); }, [active]);
  return (
    <div className="sg" role="listbox" aria-label={t("chat.suggestions")} onMouseDown={(e) => e.preventDefault() /* keep the caret in the textarea */}>
      {title && <button type="button" className="sg-back" onClick={onBack}><Icon name="chevron" size={14} className="flip" /> {title}</button>}
      {loading && <div className="sg-note"><i className="spin" />{t("app.loading")}</div>}
      {!loading && items.length === 0 && <div className="sg-note">{t("chat.noMatch")}</div>}
      {items.map((it, i) => (
        <div key={it.key} id={`sg-${i}`} role="option" aria-selected={i === active} className={`sg-row ${i === active ? "on" : ""}`}
          onMouseEnter={() => setActive(i)} onClick={() => onPick(it)}>
          <span className="sg-ic">{it.thumb ? <img src={it.thumb} alt="" /> : <Icon name={it.icon ?? "at"} size={14} />}</span>
          <span className="sg-label">{it.label}</span>
          {it.sub && <span className="sg-sub">{it.sub}</span>}
          {it.drill && <button type="button" className="sg-drill" aria-label={t("chat.showSlots", { label: it.label })} title={t("chat.showSlots", { label: it.label })}
            onClick={(e) => { e.stopPropagation(); onDrill(it.drill!); }}><Icon name="chevron" size={14} /></button>}
        </div>
      ))}
    </div>
  );
}
