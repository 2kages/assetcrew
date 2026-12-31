import { optLabel } from "../i18n";
import type { ChatAgent, ChatModel, ChatProvider, ChatSession } from "../types";

export type AgentPick = { provider?: string; model?: string; thinking?: string; mode?: string };

/** Main provider of an agent (`claude` before `claude-<account>` and `cli:claude`), else its first one. */
export function mainProvider(avail: ChatProvider[], agent: ChatAgent): ChatProvider | undefined {
  return avail.find((p) => p.id === agent) ?? avail.find((p) => p.agent === agent);
}

/** Name of an agent family, never of one account of it. */
export const agentName = (providers: ChatProvider[], agent: ChatAgent): string =>
  providers.find((p) => p.agent === agent && p.agentLabel)?.agentLabel ?? mainProvider(providers, agent)?.label ?? agent.charAt(0).toUpperCase() + agent.slice(1);

/** Name of a mode. "Always ask" is a promise, so an agent whose own settings can overrule its default mode gets its plain name. */
export const modeName = (t: (k: string) => string, p: ChatProvider | undefined, m: { id: string; label: string }): string =>
  (p?.asks === "own" && m.id === "default" ? t("settings.auto") : optLabel(t, "mode", m, p?.agent));

/** The agents behind a list of providers, in the order the server sends them. */
export const agentsOf = (providers: ChatProvider[]): { id: ChatAgent; label: string }[] =>
  [...new Set(providers.map((p) => p.agent))].map((id) => ({ id, label: agentName(providers, id) }));

/** Families whose Paseo ids carry an account or a suffix: `claude-<account>`, `antigravity-cli`. */
const PASEO = ["claude", "codex", "antigravity"];
/** Agent of a provider id, also when that provider is no longer listed. */
export const agentOfId = (providers: ChatProvider[], id: string): ChatAgent =>
  providers.find((p) => p.id === id)?.agent ?? (id.startsWith("cli:") ? id.slice(4) : PASEO.find((a) => id.startsWith(a + "-")) ?? id);

/** The provider of an open session; a stand-in (not available, no models or modes) when it is no longer listed. */
export function sessionProvider(providers: ChatProvider[], id: string): ChatProvider {
  const agent = agentOfId(providers, id), label = agentName(providers, agent);
  return providers.find((p) => p.id === id) ?? { id, label, agent, agentLabel: label, available: false, modes: [], models: [], defaults: { model: "", thinking: "", mode: "" } };
}

/** Model name of a session. "Default" says nothing alone, nor does a bare id of an agent that is gone: the agent's name goes first. */
export function sessionModel(providers: ChatProvider[], s: Pick<ChatSession, "provider" | "model">): string {
  const p = sessionProvider(providers, s.provider), m = p.models.find((x) => x.id === s.model);
  return m && m.id !== "default" ? m.label : [agentName(providers, p.agent), m?.label ?? s.model].filter(Boolean).join(" · ");
}

/** First model of a family ("opus" → claude-opus-5-6): the word must stand alone in the id or label. */
const ofFamily = (family: string | undefined, models: ChatModel[]) =>
  family ? models.find((m) => `${m.id} ${m.label}`.toLowerCase().split(/[^a-z]+/).includes(family.toLowerCase())) : undefined;

/**
 * Effective agent / model / thinking / mode for a new session: what was picked in the composer, then each layer
 * (Settings, project config), then the agent's own defaults (a model id or family, medium thinking, the mode that asks first).
 * A layer only counts when its provider is the same agent: a model / mode id means something else on another agent.
 * A provider that is gone (Paseo turned off, another account) gives way to another one of the same agent.
 */
export function resolvePick(providers: ChatProvider[], sel: AgentPick, layers: AgentPick[]) {
  const avail = providers.filter((p) => p.available);
  const find = (id?: string) => (id ? avail.find((p) => p.id === id) ?? mainProvider(avail, agentOfId(providers, id)) : undefined);
  const provider = [sel.provider, ...layers.map((l) => l.provider)].map(find).find(Boolean) ?? mainProvider(avail, "claude") ?? avail[0];
  if (!provider) return { avail, provider: undefined, model: undefined, thinking: undefined, mode: undefined };
  const same = layers.filter((l) => find(l.provider)?.agent === provider.agent);
  const ids = (k: "model" | "thinking" | "mode") => [sel[k], ...same.map((l) => l[k]), provider.defaults?.[k]];
  const first = <T extends { id: string }>(cands: (string | undefined)[], list: T[]) => cands.map((id) => list.find((x) => x.id === id)).find(Boolean);
  const model: ChatModel | undefined = first(ids("model"), provider.models) ?? ofFamily(provider.defaults?.model, provider.models) ?? provider.models[0];
  const thinking = (first([...ids("thinking"), "medium"], model?.thinking ?? []) ?? model?.thinking[0])?.id;
  // defaults.mode "" = the agent decides itself: never put it in a mode nobody picked
  const mode = (first(ids("mode"), provider.modes) ?? (provider.defaults?.mode ? provider.modes[0] : undefined))?.id;
  return { avail, provider, model, thinking, mode };
}
