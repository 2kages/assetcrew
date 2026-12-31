import { useEffect, useState, type ReactNode } from "react";
import { useT } from "../../i18n";
import { resetDemo, useDemo } from ".";
import "./demo.css";

/** A visitor lands on an answered request: note, new version, compare, approve. Runs before the router reads the address. */
if (!location.hash || location.hash === "#/") history.replaceState(null, "", "#/p/lanternwood/e/thornhound");

/** Slim bar above the page: what this is, who made it, the install link, Reset. An action that needs a server turns it into "install to use" for a while. */
function DemoBar() {
  const { t } = useT();
  const { repo, by, changed, asked } = useDemo();
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (!asked) return;
    setAsk(true);
    const id = setTimeout(() => setAsk(false), 10000);
    return () => clearTimeout(id);
  }, [asked]);
  return (
    <div className={`demo-bar${ask ? " demo-ask" : ""}`} role="status">
      <span>{ask ? t("demo.install", { repo: repo.replace(/^https:\/\//, "") }) : t("demo.what")}</span>
      {by && <a href={by} target="_blank" rel="noreferrer">{t("demo.by", { name: new URL(by).host })} ↗</a>}
      {repo && <a href={repo} target="_blank" rel="noreferrer">{t("demo.source")} ↗</a>}
      <button className="btn small" onClick={resetDemo} disabled={!changed} title={t("demo.resetHint")}>↺ {t("demo.reset")}</button>
    </div>
  );
}

export default function DemoFrame({ children }: { children: ReactNode }) {
  return <div className="demo-frame"><DemoBar /><div className="demo-page">{children}</div></div>;
}
