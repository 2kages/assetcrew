import { memo, useState, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import { Link } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { useT } from "../i18n";
import { useAssetLink } from "./assetLinks";
import { Icon } from "./icons";
import "./chat.css"; // also used outside the chat panel (design-system notes)

// Raw HTML in messages is never rendered (react-markdown default); unsafe link schemes are dropped by its urlTransform.
/** Local files (`file:///…`, `/Users/…`) cannot load in a browser: the server streams allowed images. App URLs (/files, /api) stay. */
export function chatImageSrc(src: string, w?: number): string {
  const local = src.startsWith("file://") || (src.startsWith("/") && !/^\/(files|api)\//.test(src));
  return local ? `/api/chat/image?path=${encodeURIComponent(src)}${w ? `&w=${w}` : ""}` : src;
}
// file:// survives for images (served by /api/chat/image) and for links (matched to a project asset, else shown as plain text)
const urlTransform = (url: string) => (url.startsWith("file://") ? url : defaultUrlTransform(url));
const textOf = (n: ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n)
    : Array.isArray(n) ? n.map(textOf).join("")
      : n && typeof n === "object" && "props" in n ? textOf((n.props as { children?: ReactNode }).children) : "";
/** Looks like a file path: a slash inside, no spaces, not a URL with a scheme (file:// aside). */
const PATHISH = /^(file:\/\/)?[\w.~@-]*\/\S*$/;
const isPath = (s: string) => PATHISH.test(s) && (s.startsWith("file://") || !/^[a-z][a-z0-9+.-]*:/i.test(s));

/** A path the agent printed: a studio link when it belongs to a project asset, else the plain children. */
export function AssetPath({ path, children, fallback }: { path: string; children: ReactNode; fallback?: ReactNode }) {
  const hit = useAssetLink(path);
  if (!hit) return <>{fallback ?? children}</>;
  return <Link className="md-asset" to={hit.route} title={`${hit.label} · ${path}`}>{children}</Link>;
}

function CodeBlock({ children }: { children: ReactNode }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(textOf(children).replace(/\n$/, ""));
      setCopied(true); setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked (http on a LAN address): the button simply does nothing */ }
  };
  const label = copied ? t("chat.copied") : t("chat.copy");
  return (
    <div className="md-pre">
      <pre>{children}</pre>
      <button type="button" className={`md-copy ${copied ? "on" : ""}`} onClick={copy} aria-label={label} title={label}><Icon name={copied ? "check" : "copy"} size={14} /></button>
    </div>
  );
}

const components: Components = {
  img: ({ node: _n, src, alt }) => {
    if (typeof src !== "string" || !src) return null;
    const full = chatImageSrc(src);
    return <a className="md-img" href={full} target="_blank" rel="noopener noreferrer"><img src={chatImageSrc(src, 640)} alt={alt ?? ""} loading="lazy" /></a>;
  },
  a: ({ node: _n, href, children, ...p }) => {
    const link = <a {...p} href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
    if (!href || !isPath(href)) return link;
    // a project file → its asset page; file:// cannot open in a browser → plain text; app URLs (/files, /api) and other links stay links
    return <AssetPath path={href} fallback={href.startsWith("file://") ? <span className="md-path">{children}</span> : link}><span className="md-path">{children}</span></AssetPath>;
  },
  code: ({ node: _n, className, children, ...p }) => {
    const text = textOf(children);
    if (!className && !text.includes("\n") && isPath(text)) return <AssetPath path={text}><code {...p}>{children}</code></AssetPath>;
    return <code className={className} {...p}>{children}</code>;
  },
  pre: ({ node: _n, children }) => <CodeBlock>{children}</CodeBlock>,
  table: ({ node: _n, ...p }) => <div className="md-table"><table {...p} /></div>,
};

/** Chat message body as GitHub-flavoured markdown. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm]} components={components} urlTransform={urlTransform}>{text}</ReactMarkdown></div>;
});
