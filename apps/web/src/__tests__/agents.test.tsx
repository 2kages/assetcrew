import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { agentsOf, mainProvider, resolvePick, sessionModel, sessionProvider } from "../chat/agentPick";
import { notifyAgentsChanged, onAgentsChanged } from "../chat/agentsChanged";
import { AgentMark, agentColor, ModelPicker, PickerBody } from "../chat/ModelPicker";
import { Timeline } from "../chat/Timeline";
import { dictionaries, translate } from "../i18n";
import { AgentsBody } from "../pages/ChatAgents";
import { useStudio } from "../store";
import type { ChatAgentsInfo, ChatCliInfo, ChatItem, ChatProvider } from "../types";

useStudio.setState({ lang: "en" });
const esc = (s: string) => renderToStaticMarkup(<>{s}</>);
const en = (k: string, p?: Record<string, string | number>) => esc(translate("en", k, p));
const html = (el: ReactElement) => renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);
const noop = () => {};

const opts = (...ids: string[]) => ids.map((id) => ({ id, label: id }));
const P = (id: string, agent: string, x: Partial<ChatProvider> = {}): ChatProvider => ({ id, label: id, agent, available: true, modes: opts("default", "plan"),
  models: opts("m1", "m2").map((m) => ({ ...m, thinking: [] })), defaults: { model: "m2", thinking: "", mode: "default" }, ...x });
const unchecked = { unchecked: true, models: [{ id: "default", label: "Default", thinking: [] }], defaults: { model: "opus", thinking: "", mode: "" }, modes: [] };
const ps = [
  P("codex", "codex", { label: "Codex", via: "paseo" }), P("claude-work", "claude", { label: "work" }), P("claude", "claude", { label: "Claude", via: "paseo" }),
  P("cli:claude", "claude", { label: "Claude Code", agentLabel: "Claude", via: "cli" }),
  P("cli:gemini", "gemini", { label: "Gemini CLI", agentLabel: "Gemini", via: "cli", ...unchecked }),
];

describe("agents come from the providers", () => {
  it("one per agent, in the order the server sends them, named after the family", () => {
    expect(agentsOf(ps)).toEqual([{ id: "codex", label: "Codex" }, { id: "claude", label: "Claude" }, { id: "gemini", label: "Gemini" }]);
    expect(mainProvider(ps, "claude")?.id).toBe("claude");
    expect(mainProvider(ps, "gemini")?.id).toBe("cli:gemini");
  });
  it("brand colours for three, a stable colour with readable white text for any other id", () => {
    expect(html(<AgentMark agent="claude" label="Claude" />)).toContain("amark-claude");
    expect(html(<AgentMark agent="gemini" label="Gemini" />)).toContain(`background:${agentColor("gemini")}`);
    expect(agentColor("gemini")).not.toBe(agentColor("grok"));
    const lum = (h: number) => { // relative luminance of hsl(h 55% 30%)
      const f = (n: number) => { const k = (n + h / 30) % 12, v = 0.3 - 0.55 * 0.3 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(0) + 0.7152 * f(8) + 0.0722 * f(4);
    };
    for (let h = 0; h < 360; h += 5) expect(1.05 / (lum(h) + 0.05), `hue ${h}`).toBeGreaterThan(4.5);
  });
  it("a session of a provider that is gone keeps its agent and model", () => {
    expect(sessionProvider(ps, "cli:grok")).toMatchObject({ agent: "grok", agentLabel: "Grok", available: false, modes: [] });
    expect(sessionProvider([], "claude-old")).toMatchObject({ agent: "claude", label: "Claude" });
    expect(sessionProvider([], "antigravity-cli").agent).toBe("antigravity");
    expect(sessionModel(ps, { provider: "cli:grok", model: "grok-9" })).toBe("Grok · grok-9");
    expect(sessionModel(ps, { provider: "cli:gemini", model: "default" })).toBe("Gemini · Default");
    expect(sessionModel(ps, { provider: "codex", model: "m1" })).toBe("m1");
    const p = sessionProvider(ps, "cli:grok");
    const pill = html(<ModelPicker avail={ps} provider={p} model={{ id: "grok-9", label: "grok-9", thinking: [] }} locked onPick={noop} onMode={noop} onChecked={noop} />);
    expect(pill).toContain("grok-9"); expect(pill).not.toContain(en("chat.noProviders"));
  });
});

describe("pick for a new chat", () => {
  const ids = (r: ReturnType<typeof resolvePick>) => [r.provider?.id, r.model?.id, r.thinking, r.mode];
  it("an agent not asked yet: its default model, no thinking, no mode", () => {
    expect(ids(resolvePick(ps, { provider: "cli:gemini" }, [{ provider: "cli:gemini", model: "gemini-9", mode: "plan" }]))).toEqual(["cli:gemini", "default", undefined, undefined]);
  });
  it("a default model given as an id, and modes without a default: none is forced", () => {
    expect(ids(resolvePick([P("cli:x", "x", { defaults: { model: "m2", thinking: "", mode: "" } })], {}, []))).toEqual(["cli:x", "m2", undefined, undefined]);
  });
  it("a saved provider that is gone gives way to another one of its agent, not to another agent", () => {
    const now = [P("cli:claude", "claude"), P("cli:codex", "codex")];
    expect(ids(resolvePick(now, {}, [{ provider: "codex", model: "m1", mode: "plan" }]))).toEqual(["cli:codex", "m1", undefined, "plan"]);
    expect(resolvePick(now, {}, [{ provider: "claude-old" }]).provider?.id).toBe("cli:claude");
  });
});

describe("picker popover", () => {
  const body = (id: string, x: object = {}) => { const provider = ps.find((p) => p.id === id)!;
    return html(<PickerBody avail={ps} provider={provider} model={provider.models[0]} locked={false} onPick={noop} onMode={noop} close={noop} {...x} />); };
  it("lists every agent once and lets the account select choose between providers", () => {
    const h = body("claude");
    expect(h.match(/class="amark/g)).toHaveLength(3);
    for (const v of ["claude-work", "claude", "cli:claude"]) expect(h).toContain(`<option value="${v}"`);
    expect(h).toContain(en("chat.mode")); expect(h).not.toContain(en("chat.ownModes", { agent: "Claude" }));
  });
  it("no modes: a note; being asked for models: says so and the default model stays", () => {
    expect(body("cli:gemini")).toContain(en("chat.ownModes", { agent: "Gemini" }));
    const busy = body("cli:gemini", { ask: "busy" });
    expect(busy).toContain("asking Gemini for its models…"); expect(busy).toContain("Default");
    expect(body("cli:gemini", { ask: "failed" })).toContain(en("chat.askModelsFailed", { agent: "Gemini" }));
  });
  it("mode names of direct CLIs exist in both languages", () => {
    for (const d of Object.values(dictionaries)) for (const id of ["read-only", "workspace-write", "codex.agent", "autoEdit", "auto-edit"]) { expect(d["mode." + id]).toBeTruthy(); expect(d["chat.modeHint." + id]).toBeTruthy(); }
  });
});

describe("chat agents page", () => {
  const cli = (x: Partial<ChatCliInfo>): ChatCliInfo => ({ id: "gemini", label: "Gemini", custom: false, enabled: true, state: "ready", command: "gemini --acp", commandChanged: false, tested: true, asks: "yes", models: 3, ...x });
  const page = (clis: ChatCliInfo[], x: Partial<ChatAgentsInfo> = {}) => html(<AgentsBody info={{ paseo: { enabled: true, state: "ready" }, clis, canChange: true, ...x }} onInfo={noop} onLook={noop} />);
  const card = (x: Partial<ChatCliInfo>) => /<article.*<\/article>/s.exec(page([cli(x)]))?.[0] ?? "";
  it("each state says what it is and what to do", () => {
    for (const state of ["adapter", "found", "ready", "signin", "error"] as const) expect(card({ state })).toContain(en("settings.cli.state." + state));
    const signin = card({ state: "signin", login: "gemini login" });
    expect(signin).toContain(en("settings.cli.signin")); expect(signin).toContain("gemini login");
    expect(card({ state: "error", message: "exit code 1" })).toContain("exit code 1");
    const adapter = card({ state: "adapter", adapter: { package: "@example/gemini-acp", installed: false } });
    expect(adapter).toContain("Install @example/gemini-acp"); expect(adapter).not.toContain(en("settings.cli.checkHint"));
    expect(card({ busy: "check" })).toContain(en("settings.cli.checking"));
    expect(card({ enabled: false })).toContain(en("settings.cli.checkOff"));
  });
  it("notes only where they apply; Reset only for a changed command, Remove only for an added CLI", () => {
    const plain = card({}), other = card({ tested: false, asks: "own", commandChanged: true }), mine = card({ custom: true, state: "missing" });
    const own = en("settings.cli.asksOwn", { agent: "Gemini" });
    for (const s of [en("settings.cli.untested"), own, en("settings.cli.reset")]) { expect(plain).not.toContain(s); expect(other).toContain(s); }
    expect(plain).not.toContain(en("plugins.remove")); expect(mine).toContain(en("plugins.remove"));
    expect(mine).toContain(en("settings.cli.commandMissing"));
  });
  it("CLIs that are not installed go to the collapsed list with a link", () => {
    const h = page([cli({}), cli({ id: "qwen", label: "Qwen", state: "missing", url: "https://example.org/qwen" })]);
    expect(h.match(/<article/g)).toHaveLength(1);
    expect(h).toContain(en("settings.cli.others", { n: 1 })); expect(h).toContain('href="https://example.org/qwen"');
  });
  it("Paseo: a link only when it is missing, the reason when it does not answer", () => {
    expect(page([])).not.toContain("https://paseo.sh");
    expect(page([], { paseo: { enabled: true, state: "missing" } })).toContain("https://paseo.sh");
    expect(page([], { paseo: { enabled: true, state: "down", message: "connection refused" } })).toContain("connection refused");
  });
  it("from another computer: a callout, and nothing but Check and Look again can be pressed", () => {
    const clis = [cli({ custom: true, commandChanged: true }), cli({ id: "codex", state: "adapter", adapter: { package: "x", installed: false } }), cli({ id: "qwen", state: "missing" })];
    const h = page(clis, { canChange: false });
    expect(h).toContain(en("settings.cli.remoteOnly")); expect(page(clis)).not.toContain(en("settings.cli.remoteOnly"));
    expect((h.match(/<(?:input|button)[^>]*>/g) ?? []).filter((x) => !x.includes('disabled=""')).map((x) => /title="([^"]*)"/.exec(x)?.[1]))
      .toEqual([en("settings.cli.lookHint"), en("settings.cli.checkHint")]);
  });
  it("tells the open chat panel about a change", () => {
    let n = 0; const off = onAgentsChanged(() => { n++; });
    notifyAgentsChanged(); off(); notifyAgentsChanged();
    expect(n).toBe(1);
  });
});

describe("a turn that failed", () => {
  const show = (items: ChatItem[]) => html(<Timeline items={items} sid="s" status="error" broken={false} agentLabel="Gemini" roots={[]} empty={null} />);
  it("shows the reason under the footer line, when there is one", () => {
    expect(show([{ type: "status", id: "st", status: "error", message: "quota used up\ntry again at 9:00" }])).toContain("quota used up\ntry again at 9:00");
    expect(show([{ type: "status", id: "st", status: "error" }])).not.toContain("tl-msg");
  });
});
