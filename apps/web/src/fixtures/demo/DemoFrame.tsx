import { useEffect, useState, type ReactNode } from "react";
import { Modal } from "../../components/common";
import { useT } from "../../i18n";
import { pickName } from "../../types";
import { resetDemo, useDemo } from ".";
import type { DemoGame } from "./handler";
import "./demo.css";

/** A visitor lands on an answered request: note, new version, compare, approve. Runs before the router reads the address. */
if (!location.hash || location.hash === "#/") history.replaceState(null, "", "#/p/lanternwood/e/thornhound");

/** Real games made with the studio, as pictures and links. */
export function DemoGames({ games, onClose }: { games: DemoGame[]; onClose: () => void }) {
  const { t, lang } = useT();
  return (
    <Modal title={t("demo.games")} onClose={onClose} wide>
      <p className="muted">{t("demo.gamesLead")}</p>
      <div className="demo-games">
        {games.map((g) => (
          <section key={g.name}>
            <img src={g.image} alt="" loading="lazy" />
            <h4>{g.name}</h4>
            <p>{pickName(g.text, lang, g.name)}</p>
            <div className="row wrap gap">{g.links.map((l, i) => <a key={l.url} className={`btn ${i ? "" : "btn-primary"}`} href={l.url} target="_blank" rel="noreferrer">{pickName(l.label, lang, l.url)} ↗</a>)}</div>
          </section>
        ))}
      </div>
    </Modal>
  );
}

/** Slim bar above the page: what this is, who made it, the install link, Reset. An action that needs a server turns it into "install to use" for a while. */
function DemoBar() {
  const { t } = useT();
  const { repo, by, games, changed, asked } = useDemo();
  const [ask, setAsk] = useState(false); const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!asked) return;
    setAsk(true);
    const id = setTimeout(() => setAsk(false), 10000);
    return () => clearTimeout(id);
  }, [asked]);
  return (
    <div className={`demo-bar${ask ? " demo-ask" : ""}`} role="status">
      <span>{ask ? t("demo.install", { repo: repo.replace(/^https:\/\//, "") }) : t("demo.what")}</span>
      {games.length > 0 && <button className="btn small" onClick={() => setOpen(true)} aria-haspopup="dialog">🎮 {t("demo.games")}</button>}
      {by && <a href={by} target="_blank" rel="noreferrer">{t("demo.by", { name: new URL(by).host })} ↗</a>}
      {repo && <a href={repo} target="_blank" rel="noreferrer">{t("demo.source")} ↗</a>}
      <button className="btn small" onClick={resetDemo} disabled={!changed} title={t("demo.resetHint")}>↺ {t("demo.reset")}</button>
      {open && <DemoGames games={games} onClose={() => setOpen(false)} />}
    </div>
  );
}

export default function DemoFrame({ children }: { children: ReactNode }) {
  return <div className="demo-frame"><DemoBar /><div className="demo-page">{children}</div></div>;
}
