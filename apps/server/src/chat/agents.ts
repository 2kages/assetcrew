import type { ChatAgent } from "../../../../packages/schema/src/index.ts";

/**
 * The agents the studio offers through Paseo, keyed by family (CLIs it runs itself: catalog.ts). A Paseo provider belongs to a family by id (`claude`, `claude-<account>`, …).
 * `modes` maps the provider's mode label (from `paseo provider ls`) to the mode id `paseo run --mode` / `agent mode` accept;
 * a label not listed here (Bypass, Full Access, …) is never offered and refused by the routes.
 * `defaults.mode` is the one that asks before it acts. `defaults.model` is a family name, not an id: the UI takes the first
 * model of that family the provider lists, else its first model (apps/web/src/chat/agentPick.ts), so new versions need no change here.
 * Ids were read from `paseo agent mode <id> --list` on real agents (2026-12-05): codex "Default Permissions" is id `auto`.
 */
export const AGENTS: Record<string, {
  label: string; order: number; match: (provider: string) => boolean;
  modes: Record<string, string>; defaults: { model: string; thinking: string; mode: string };
}> = {
  claude: {
    label: "Claude", order: 0, match: (p) => p === "claude" || p.startsWith("claude-"),
    modes: { "Plan Mode": "plan", "Always Ask": "default", "Accept File Edits": "acceptEdits", "Auto mode": "auto" },
    defaults: { model: "opus", thinking: "medium", mode: "default" },
  },
  codex: {
    label: "Codex", order: 1, match: (p) => p === "codex",
    modes: { "Default Permissions": "auto", "Auto-review": "auto-review" },
    defaults: { model: "sol", thinking: "medium", mode: "auto" },
  },
  // `antigravity-cli` (agy acp) only: the other `antigravity` provider is untested and defaults to full access.
  antigravity: {
    label: "Antigravity", order: 2, match: (p) => p === "antigravity-cli",
    modes: { Default: "default", "Accept edits": "accept-edits", Auto: "auto", Plan: "plan" },
    defaults: { model: "neon", thinking: "medium", mode: "default" },
  },
};

export function agentOf(provider: string): ChatAgent | undefined {
  return Object.keys(AGENTS).find((a) => AGENTS[a].match(provider));
}

/** Mode ids the studio may set for this provider (empty for providers outside the three agents). */
export function allowedModes(provider: string): Set<string> {
  const a = agentOf(provider);
  return new Set(a ? Object.values(AGENTS[a].modes) : []);
}
