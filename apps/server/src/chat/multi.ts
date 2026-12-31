import type { ChatAgentsInfo, ChatProvider, ChatSession } from "../../../../packages/schema/src/index.ts";
import { AGENTS } from "./agents.ts";
import { ChatUnavailable, type ChatBackend, type CreateOpts, type SendOpts } from "./backend.ts";
import { CLI_SESSION, CliBackend } from "./cli.ts";
import { CliAgents } from "./cliAgents.ts";
import { PaseoBackend } from "./paseo.ts";

const OFF = "Paseo is switched off in Settings > Chat agents.";
const NONE = "No agent CLI was found on the computer running the studio. Install one (Claude Code, Codex, Gemini, …) or Paseo, or add your own in Settings > Chat agents.";

/** Paseo and the CLIs the studio runs itself, as one. A session belongs to the one that made it; its id says which. */
export class MultiBackend implements ChatBackend {
  private seen: ChatSession[] = [];
  constructor(readonly agents = new CliAgents(), readonly cli = new CliBackend(agents), private paseo: ChatBackend = new PaseoBackend()) {}

  private of(id: string): ChatBackend {
    if (id.startsWith(CLI_SESSION) || id.startsWith("cli:")) return this.cli;
    if (!this.agents.paseo) throw new ChatUnavailable("missing", OFF);
    return this.paseo;
  }
  /** What Paseo answers, or `instead` when it cannot and there are CLIs to go on with. Without any, its own reason stands. */
  private async fromPaseo<T>(ask: () => Promise<T>, instead: () => T): Promise<T> {
    const clis = this.agents.providers().length > 0;
    if (!this.agents.paseo) { if (clis) return instead(); throw new ChatUnavailable("missing", NONE); }
    try { return await ask(); }
    catch (e) {
      if (clis) return instead();
      throw e instanceof ChatUnavailable && e.state === "missing" ? new ChatUnavailable("missing", NONE) : e;
    }
  }
  async listProviders(): Promise<ChatProvider[]> {
    const paseo = await this.fromPaseo(() => this.paseo.listProviders(), () => []);
    const all = [...paseo.map((p) => ({ via: "paseo" as const, agentLabel: AGENTS[p.agent]?.label ?? p.label, ...p })), ...this.cli.agents.providers()];
    const rank = new Map<string, number>(); // agents in catalog order, whoever runs them; Paseo first inside one
    for (const d of this.agents.defs()) rank.set(d.id, rank.size);
    return all.sort((a, b) => (rank.get(a.agent) ?? 99) - (rank.get(b.agent) ?? 99));
  }
  async listSessions(project?: string): Promise<ChatSession[]> {
    const own = await this.cli.listSessions(project);
    // a Paseo that stops answering for a moment must not close the session on screen: its last list stands in
    const rest = await this.fromPaseo(async () => { const l = await this.paseo.listSessions(project); this.seen = [...this.seen.filter((s) => project && s.project !== project), ...l]; return l; },
      () => (this.agents.paseo ? this.seen.filter((s) => !project || s.project === project) : [])).catch((e) => { if (own.length) return []; throw e; });
    return [...own, ...rest];
  }
  async find(id: string) { const b = this.of(id); return b === this.cli ? this.cli.find(id) : (await b.listSessions()).find((s) => s.id === id); }
  policy(provider: string) { return this.cli.policy(provider); }
  async create(o: CreateOpts) { return this.of(o.provider).create(o); }
  async send(id: string, o: SendOpts) { return this.of(id).send(id, o); }
  stream(id: string, signal: AbortSignal) { return this.of(id).stream(id, signal); }
  async stop(id: string) { return this.of(id).stop(id); }
  async setMode(id: string, mode: string) { return this.of(id).setMode(id, mode); }
  async permit(id: string, requestId: string, allow: boolean) { return this.of(id).permit(id, requestId, allow); }
  close() { this.cli.close(); }

  async paseoState(): Promise<ChatAgentsInfo["paseo"]> {
    const enabled = this.agents.paseo;
    try { await this.paseo.listSessions(); return { enabled, state: "ready" }; }
    catch (e: any) { return { enabled, state: e instanceof ChatUnavailable && e.state === "missing" ? "missing" : "down", message: String(e?.message ?? e).slice(0, 300) }; }
  }
}
