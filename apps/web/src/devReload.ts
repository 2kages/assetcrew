/**
 * Dev server only. The Vite client reloads the page whenever its hot-reload socket drops and the server answers again.
 * A phone or tablet cuts that socket each time the browser goes to the background, so every return to the page was a
 * reload that lost scroll, drafts and open dialogs. Pages opened from another device stay as they are instead; hot
 * reload is then off in that page until it is reloaded by hand. On the dev machine itself a drop means the server
 * restarted, and the page still reloads.
 */
export function keepsPageOnDrop(hostname: string): boolean {
  return !(hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "[::1]" || /^127\./.test(hostname));
}

if (import.meta.hot && typeof location !== "undefined" && keepsPageOnDrop(location.hostname)) {
  // Vite waits for its listeners before it reloads: one that never settles holds the reload.
  import.meta.hot.on("vite:ws:disconnect", () => new Promise<void>(() => {}));
}
