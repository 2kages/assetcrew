/**
 * The agent CLIs the studio can start itself. Each speaks ACP (Agent Client Protocol: JSON-RPC over stdin / stdout), either
 * by itself or through a small adapter program from npm. Commands are those of the public ACP registry
 * (https://agentclientprotocol.com). `tested` ones were run by the AssetCrew authors, with a real turn.
 */
export interface CliDef {
  id: string; label: string;
  /** Program names to look for, and the arguments that make it speak ACP. */
  bin: string[]; args: string[];
  /**
   * The CLI does not speak ACP: this npm package does, and runs the CLI named `cli`, with its login. `bin` / `args` are then
   * the adapter's. `env` tells it where the installed CLI is; without it the package brings a copy of its own (~400 MB).
   */
  adapter?: { package: string; version: string; cli: string; env: string };
  /** Set for the process. Only for CLIs that act without asking unless told otherwise. */
  env?: Record<string, string>;
  /** Modes the studio may set: id → label. Anything else the CLI offers (bypass, full access, yolo) is refused. Only for CLIs whose modes were seen in a real session. */
  modes?: Record<string, string>;
  /** The one that asks before it acts. */
  defaultMode?: string;
  /** Model family picked when nothing else is (see ChatProvider.defaults). */
  model?: string;
  asks: "yes" | "own"; tested: boolean;
  url: string; login?: string;
}

export const CLIS: CliDef[] = [
  { id: "claude", label: "Claude", bin: ["claude-agent-acp"], args: [], adapter: { package: "@agentclientprotocol/claude-agent-acp", version: "0.119.2", cli: "claude", env: "CLAUDE_CODE_EXECUTABLE" },
    modes: { default: "Always Ask", acceptEdits: "Accept File Edits", plan: "Plan Mode", auto: "Auto mode" }, defaultMode: "default", model: "opus",
    asks: "yes", tested: true, url: "https://claude.com/claude-code", login: "claude" },
  { id: "codex", label: "Codex", bin: ["codex-acp"], args: [], adapter: { package: "@agentclientprotocol/codex-acp", version: "2.17.0", cli: "codex", env: "CODEX_PATH" },
    modes: { "read-only": "Read-only", "workspace-write": "Workspace access", agent: "Auto review" }, defaultMode: "workspace-write", model: "sol",
    asks: "yes", tested: true, url: "https://developers.openai.com/codex/cli", login: "codex login" },
  // asks "own": its default mode asks, unless the person's agy settings say "always-proceed"
  { id: "antigravity", label: "Antigravity", bin: ["agy", "antigravity"], args: ["acp"],
    modes: { default: "Default", "accept-edits": "Accept edits", auto: "Auto", plan: "Plan" }, defaultMode: "default", model: "neon",
    asks: "own", tested: true, url: "https://antigravity.google", login: "agy" },
  { id: "gemini", label: "Gemini", bin: ["gemini"], args: ["--acp"],
    asks: "own", tested: false, url: "https://github.com/google-gemini/gemini-cli", login: "gemini" },
  { id: "grok", label: "Grok", bin: ["grok"], args: ["agent", "stdio"], asks: "own", tested: true, url: "https://x.ai/cli", login: "grok" },
  { id: "cursor", label: "Cursor", bin: ["cursor-agent"], args: ["acp"], asks: "own", tested: false, url: "https://cursor.com/docs/cli/acp", login: "cursor-agent login" },
  { id: "copilot", label: "Copilot", bin: ["copilot"], args: ["--acp"], asks: "own", tested: false, url: "https://github.com/github/copilot-cli", login: "copilot" },
  // runs every command and edit unasked unless this variable says otherwise (checked with 1.19)
  { id: "opencode", label: "OpenCode", bin: ["opencode"], args: ["acp"], env: { OPENCODE_PERMISSION: JSON.stringify({ edit: "ask", bash: "ask", external_directory: "ask" }) },
    modes: { build: "Build", plan: "Plan" }, defaultMode: "build", asks: "yes", tested: true, url: "https://opencode.ai", login: "opencode auth login" },
  { id: "qwen", label: "Qwen", bin: ["qwen"], args: ["--acp"], asks: "own", tested: false, url: "https://github.com/QwenLM/qwen-code", login: "qwen" },
  { id: "kimi", label: "Kimi", bin: ["kimi"], args: ["acp"], asks: "own", tested: false, url: "https://github.com/MoonshotAI/kimi-code", login: "kimi" },
  // its own default is to act without asking
  { id: "goose", label: "Goose", bin: ["goose"], args: ["acp"], env: { GOOSE_MODE: "approve" }, asks: "own", tested: false, url: "https://github.com/block/goose", login: "goose configure" },
  { id: "kiro", label: "Kiro", bin: ["kiro-cli"], args: ["acp"], asks: "own", tested: false, url: "https://kiro.dev/cli", login: "kiro-cli login" },
  { id: "droid", label: "Factory Droid", bin: ["droid"], args: ["exec", "--output-format", "acp-daemon"], asks: "own", tested: false, url: "https://factory.ai/product/cli", login: "droid" },
  { id: "auggie", label: "Auggie", bin: ["auggie"], args: ["--acp"], asks: "own", tested: false, url: "https://github.com/augmentcode/auggie", login: "auggie login" },
  { id: "cline", label: "Cline", bin: ["cline"], args: ["--acp"], asks: "own", tested: false, url: "https://github.com/cline/cline", login: "cline auth" },
  { id: "vibe", label: "Mistral Vibe", bin: ["vibe-acp"], args: [], asks: "own", tested: false, url: "https://github.com/mistralai/mistral-vibe", login: "vibe" },
  { id: "amp", label: "Amp", bin: ["amp-acp"], args: [], asks: "own", tested: false, url: "https://github.com/tao12345666333/amp-acp", login: "amp login" },
];

export interface Mode { id: string; label: string }
/** Modes of a CLI nobody vetted that are known to ask, or to change nothing. */
const SAFE = new Set(["default", "ask", "always-ask", "manual", "plan", "read-only", "readonly", "chat", "approve"]);
/** Some CLIs use a URL as id: its last part is the name. */
const nameOf = (id: string) => id.slice(id.lastIndexOf("#") + 1).toLowerCase();
/** Words of modes that act unasked, in an id or a name. "Always ask" is the opposite of one. */
const UNSAFE = /auto|bypass|yolo|full[-_ ]?(access|control)|unrestricted|unsafe|danger|turbo|skip|never|always|\btrust(ed)?\b/i;
const unsafe = (s: string) => UNSAFE.test(s.replace(/always[-_ ]*(ask|prompt|confirm)/gi, ""));

/** May the chat run in this mode? A vetted CLI: only the modes in its list. Another one: anything that does not sound like acting unasked. */
export const modeOk = (def: CliDef, m: Mode) => (def.modes ? Object.hasOwn(def.modes, m.id) : SAFE.has(nameOf(m.id)) || (!unsafe(nameOf(m.id)) && !unsafe(m.label)));

/**
 * The modes the chat offers, and the one a new session gets. `told` = what the CLI said it has, and starts in (undefined =
 * never asked). A CLI nobody vetted: the safe names, and the mode it starts in when that is allowed.
 */
export function offeredModes(def: CliDef, told?: { modes: Mode[]; current?: string }): { modes: Mode[]; default: string } {
  const vetted = Object.entries(def.modes ?? {}).map(([id, label]) => ({ id, label }));
  const modes = !told ? vetted : told.modes.filter((m) => modeOk(def, m) && (def.modes || SAFE.has(nameOf(m.id)) || m.id === told.current)).map((m) => ({ id: m.id, label: def.modes?.[m.id] ?? m.label }));
  const pick = [def.defaultMode, def.modes ? undefined : "default", told?.current].find((id) => modes.some((m) => m.id === id));
  return { modes, default: pick ?? modes[0]?.id ?? "" };
}
