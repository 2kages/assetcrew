/** The chat panel stays open next to Settings: it hears here that agents were turned on, checked or removed. */
const listeners = new Set<() => void>();
export function onAgentsChanged(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export const notifyAgentsChanged = () => listeners.forEach((fn) => fn());
