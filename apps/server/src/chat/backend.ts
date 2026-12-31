import type { ChatItem, ChatProvider, ChatSession, MentionRef } from "../../../../packages/schema/src/index.ts";

export interface CreateOpts {
  project: string; provider: string; model: string; thinking?: string; mode?: string; title?: string;
  /** Full prompt the agent receives (user text + mention blocks). */
  prompt: string; images: string[]; cwd: string; labels?: Record<string, string>;
  /**
   * Extra env vars for the agent process. Never secrets: Paseo stores them in plain text in its agent record
   * (`launchEnv`), which any agent on the machine can read. Keys stay in `<data>/plugin-settings.json`.
   */
  env?: Record<string, string>;
}
export interface SendOpts { prompt: string; images: string[]; behavior: "queue" | "steer" | "interrupt" }

/** The agent runtime cannot be used at all: its program is not installed ("missing"), or it is and does not answer ("down"). */
export class ChatUnavailable extends Error {
  constructor(public state: "missing" | "down", message: string) { super(message); }
}

/** Everything the studio needs from an agent runtime: Paseo (paseo.ts), CLIs run by the studio (cli.ts), or both (multi.ts). */
export interface ChatBackend {
  listProviders(): Promise<ChatProvider[]>;
  listSessions(project?: string): Promise<ChatSession[]>;
  create(o: CreateOpts): Promise<ChatSession>;
  send(id: string, o: SendOpts): Promise<void>;
  /** Yields history first, then live items until `signal` aborts. Items with the same id replace each other (upsert). */
  stream(id: string, signal: AbortSignal): AsyncIterable<ChatItem>;
  stop(id: string): Promise<void>;
  /** Change the permission mode of an existing (possibly running) session. */
  setMode(id: string, mode: string): Promise<void>;
  permit(id: string, requestId: string, allow: boolean): Promise<void>;
  /** One session by id; without it the routes look through listSessions(). */
  find?(id: string): Promise<ChatSession | undefined>;
  /** Agent family, allowed modes and default mode of a provider of its own; undefined = the rules of agents.ts apply. */
  policy?(provider: string): { agent: string; modes: Set<string>; mode?: string } | undefined;
  /** The studio stops. */
  close?(): void;
}
export type { MentionRef };
