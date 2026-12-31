import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { ChatItem } from "../../../packages/schema/src/index.ts";
import { agentEnv, joinCommand, readOffer, splitCommand } from "../src/chat/acp.ts";
import { ChatUnavailable, type ChatBackend } from "../src/chat/backend.ts";
import { CLIS, modeOk, offeredModes } from "../src/chat/catalog.ts";
import { callInput, CliBackend, toolItem } from "../src/chat/cli.ts";
import { CliAgents } from "../src/chat/cliAgents.ts";
import { MultiBackend } from "../src/chat/multi.ts";
import { DATA_DIR } from "../src/util.ts";
import { testApp } from "./helpers.ts";

const FAKE = fileURLToPath(new URL("./fixtures/fake-acp.mjs", import.meta.url));
const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanup.splice(0).reverse()) await f(); }, 20000);
/** Windows keeps a folder busy until the last process that ran in it is gone. */
async function removeDir(dir: string) {
  for (let i = 0; ; i++) try { return fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 200)); }
}

const noPaseo: ChatBackend = new Proxy({} as ChatBackend, { get: () => async () => { throw new ChatUnavailable("missing", "no paseo"); } });
/** An app whose only agents are fakes, added the way a person adds one. */
function setup(kinds: string[] = ["plain"], paseo = noPaseo) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-cli-")), log = path.join(dir, "log.jsonl");
  const agents = new CliAgents(dir, []);
  const ids = kinds.map((k) => agents.add(k, joinCommand([process.execPath, FAKE, k, log])));
  const make = () => { const cli = new CliBackend(agents), m = new MultiBackend(agents, cli, paseo); cleanup.push(() => m.close()); return m; };
  cleanup.push(() => removeDir(dir));
  const backend = make(), t = testApp(backend); cleanup.push(t.cleanup);
  const seen = () => { try { return fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
  return { dir, agents, ids, backend, make, t, seen };
}
/** Reads the stream until `until` says so; items upserted by id, in order, as the web does. */
async function read(b: ChatBackend, id: string, until: (items: ChatItem[], last: ChatItem) => boolean): Promise<ChatItem[]> {
  const ac = new AbortController(), out: ChatItem[] = [], timer = setTimeout(() => ac.abort(), 15000);
  try { for await (const it of b.stream(id, ac.signal)) { const i = out.findIndex((x) => x.id === it.id); if (i >= 0) out[i] = it; else out.push(it); if (until(out, it)) return out; } }
  finally { clearTimeout(timer); ac.abort(); }
  throw new Error(`stream ended early: ${JSON.stringify(out)}`);
}
const at = (status: string) => (_: ChatItem[], l: ChatItem) => l.type === "status" && l.status === status;
const send = (id: string, text: string, more = {}) => ({ project: "lanternwood", provider: `cli:${id}`, model: "default", text, ...more });

describe("a session with a CLI", () => {
  it("asks first whatever mode the CLI starts in, streams, resumes after a restart without the replay", async () => {
    const { backend, t, ids, seen, make, dir } = setup();
    const r = await t.call("POST", "/api/chat/sessions", send(ids[0], "hi", { model: "big", thinking: "medium" }));
    expect(r.status).toBe(201);
    const items = await read(backend, r.json.id, at("idle"));
    expect(items.filter((i) => i.type !== "status").map((i) => [i.type, (i as any).text])).toEqual([["user", "hi"], ["thinking", "hm"], ["assistant", "Hellobye"]]);
    expect(seen().find((x) => x.prompt)).toMatchObject({ mode: "default", model: "big" }); // the model change had put it back to "auto"
    expect((await t.call("GET", "/api/chat/sessions?project=lanternwood")).json).toMatchObject([{ id: r.json.id, mode: "default", status: "idle", title: "hi" }]);
    backend.close();

    const again = make();
    expect(await again.find(r.json.id)).toMatchObject({ status: "idle" });
    await again.send(r.json.id, { prompt: "more", images: [], behavior: "queue" });
    const all = await read(again, r.json.id, (l, x) => x.type === "status" && x.status === "idle" && l.filter((i) => i.type === "user").length === 2);
    expect(JSON.stringify(all)).not.toContain("REPLAY");
    expect(seen().filter((x) => x.method === "session/load")).toHaveLength(1);
    expect(seen().at(-1)).toBeDefined();
    if (process.platform !== "win32") for (const f of ["chat-agents.json", `chat/cli/${r.json.id}.json`, `chat/cli/${r.json.id}.items.json`]) expect(fs.statSync(path.join(dir, f)).mode & 0o777, f).toBe(0o600);
  });

  it("consent: the card quotes the call, the answer is one-time, and nothing new lands under an open card", async () => {
    const { backend, t, ids, seen } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "run it"));
    const items = await read(backend, s.id, at("permission"));
    const card = items.find((i) => i.type === "permission") as any;
    expect(card.summary).toBe("Shell: echo hi > a.txt");
    await new Promise((r) => setTimeout(r, 200));
    const open = await read(backend, s.id, at("permission"));
    expect(open.filter((i) => i.type !== "status").at(-1)).toMatchObject({ type: "permission" });
    expect((await t.call("POST", `/api/chat/sessions/${s.id}/permissions/${card.requestId}`, { allow: true })).status).toBe(200);
    const done = await read(backend, s.id, at("idle"));
    expect(seen().find((x) => x.answer).answer.outcome).toEqual({ outcome: "selected", optionId: "yes" });
    expect(done.find((i) => i.type === "tool")).toMatchObject({ status: "ok", kind: "shell", input: "echo hi > a.txt", output: "fine" });
    expect(done.find((i) => i.type === "permission")).toMatchObject({ resolved: true });
    expect(JSON.stringify(done)).toContain("(asked)");
    expect((await t.call("POST", `/api/chat/sessions/${s.id}/permissions/${card.requestId}`, { allow: true })).status).toBe(502);
  });

  it("never answers with 'always': without a one-time option Allow is refused and Deny cancels", async () => {
    const { backend, t, ids, seen } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "run only always"));
    const card = (await read(backend, s.id, at("permission"))).find((i) => i.type === "permission") as any;
    const no = await t.call("POST", `/api/chat/sessions/${s.id}/permissions/${card.requestId}`, { allow: true });
    expect(no.json.error).toMatch(/one-time/);
    await t.call("POST", `/api/chat/sessions/${s.id}/permissions/${card.requestId}`, { allow: false });
    await read(backend, s.id, at("idle"));
    expect(seen().find((x) => x.answer).answer.outcome).toEqual({ outcome: "cancelled" });
  });

  it("stop ends the turn; an interjection ends it and goes next; a queued message waits", async () => {
    const { backend, t, ids, seen } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "wait 1"));
    const text = (x: string) => (l: ChatItem[]) => JSON.stringify(l).includes(x);
    await read(backend, s.id, text("waiting"));
    await t.call("POST", `/api/chat/sessions/${s.id}/messages`, { text: "later", behavior: "queue" });
    await t.call("POST", `/api/chat/sessions/${s.id}/messages`, { text: "wait 2", behavior: "steer" });
    await read(backend, s.id, (l) => l.filter((i) => i.type === "assistant" && i.text === "waiting").length === 2);
    expect(seen().filter((x) => x.prompt).map((x) => x.prompt)).toEqual(["wait 1", "wait 2"]);
    await t.call("POST", `/api/chat/sessions/${s.id}/stop`, {});
    await read(backend, s.id, at("idle"));
    expect(seen().filter((x) => x.prompt)).toHaveLength(2); // stop also drops what was waiting
  });

  it("a crash is an error with its last words, without account names; the next message starts it again", async () => {
    const { backend, t, ids } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "crash"));
    const last = (await read(backend, s.id, at("error"))).find((i) => i.type === "status") as any;
    expect(last.message).toMatch(/exit 3[^]*out of luck/); expect(last.message).not.toContain("@");
    await t.call("POST", `/api/chat/sessions/${s.id}/messages`, { text: "hi" });
    await read(backend, s.id, at("idle"));
  });

  it("images go as images when the CLI takes them, else as paths", async () => {
    const { backend, t, ids, seen } = setup(["plain", "bare"]);
    const mentions = [{ project: "lanternwood", type: "entity", id: "bramble", label: "Bramble" }];
    for (const id of ids) { const { json: s } = await t.call("POST", "/api/chat/sessions", send(id, "look", { mentions })); await read(backend, s.id, at("idle")); }
    expect(seen().filter((x) => x.prompt).map((x) => x.blocks)).toEqual([["text", "image"], ["text", "text"]]);
  });
});

describe("bad timing", () => {
  const prompts = (l: any[]) => l.filter((x) => x.prompt).map((x) => x.prompt);
  const users = (l: ChatItem[]) => l.filter((i) => i.type === "user").map((i) => (i as any).text);
  it("a message sent while the CLI is starting goes along with the first one", async () => {
    const { backend, t, ids, seen } = setup(["slow"]);
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "draw a knight"));
    await new Promise((r) => setTimeout(r, 150));
    await t.call("POST", `/api/chat/sessions/${s.id}/messages`, { text: "in blue", behavior: "steer" });
    expect(users(await read(backend, s.id, at("idle")))).toEqual(["draw a knight", "in blue"]);
    expect(seen().filter((x) => x.prompt).map((x) => [x.prompt, x.blocks.length])).toEqual([["draw a knight", 2]]);
  });
  it("interjections keep their order", async () => {
    const { backend, t, ids, seen } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "wait"));
    await read(backend, s.id, (l) => JSON.stringify(l).includes("waiting"));
    for (const text of ["red", "no, blue"]) await t.call("POST", `/api/chat/sessions/${s.id}/messages`, { text, behavior: "steer" });
    expect(users(await read(backend, s.id, at("idle")))).toEqual(["wait", "red", "no, blue"]);
    expect(prompts(seen())[1]).toBe("red");
  });
  it("words and questions after the turn: the row stays ended, the answer leads back to idle", async () => {
    const { backend, t, ids } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "late"));
    const l = await read(backend, s.id, at("permission"));
    expect(l.find((i) => i.type === "tool")).toMatchObject({ status: "ok", input: "npm test" });
    await t.call("POST", `/api/chat/sessions/${s.id}/stop`, {});
    expect(await backend.find(s.id)).toMatchObject({ status: "idle" });
  });
  it("an agent that dies while something it started lives on is noticed", async () => {
    const { backend, t, ids } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "orphan"));
    const from = Date.now(); await read(backend, s.id, at("error"));
    expect(Date.now() - from).toBeLessThan(5000);
  });
  it.skipIf(process.platform === "win32")("what an agent started ends with it, also when it ignores the polite signal: on close and when the studio exits", async () => {
    const lives = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const gone = async (pid: number) => { for (let i = 0; i < 100 && lives(pid); i++) await new Promise((r) => setTimeout(r, 50)); return !lives(pid); };
    const { backend, t, ids, seen, dir } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "stubborn")); await read(backend, s.id, at("idle"));
    const child = seen().find((x) => x.child).child; expect(lives(child)).toBe(true);
    backend.close(); expect(await gone(child)).toBe(true);

    // a studio of its own, which exits
    const log = path.join(dir, "exit.jsonl"), at2 = (f: string) => JSON.stringify(new URL(f, import.meta.url).href);
    const script = path.join(dir, "exit.mjs");
    fs.writeFileSync(script, `import { AcpConn } from ${at2("../src/chat/acp.ts")};
      const c = new AcpConn(process.execPath, ${JSON.stringify([FAKE, "plain", log])}, { cwd: ${JSON.stringify(dir)}, env: process.env });
      await c.request("initialize", {}); await c.request("session/new", {}); await c.request("session/prompt", { prompt: [{ type: "text", text: "stubborn" }] }); process.exit(0);`);
    const { execFileSync } = await import("node:child_process");
    execFileSync(process.execPath, ["--import", "tsx", script], { cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "ignore", timeout: 15000 });
    const other = fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((x) => x.child).child;
    expect(await gone(other)).toBe(true);
  }, 25000);
  it("removing an agent stops what runs with it, and says so on the next message", async () => {
    const { backend, t, ids, agents } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "wait"));
    await read(backend, s.id, (l) => JSON.stringify(l).includes("waiting"));
    agents.remove(ids[0]);
    await read(backend, s.id, at("idle"));
    await backend.send(s.id, { prompt: "hi", images: [], behavior: "queue" });
    expect((await read(backend, s.id, at("error"))).find((i) => i.type === "status")).toMatchObject({ message: expect.stringContaining("was removed") });
  });
  it("after a restart: a new plan is a new list, and an open question is closed", async () => {
    const { backend, t, ids, make } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "plan one, run"));
    await read(backend, s.id, at("permission")); backend.close();
    const again = make();
    expect((await read(again, s.id, at("idle"))).find((i) => i.type === "permission")).toMatchObject({ resolved: true });
    await again.send(s.id, { prompt: "plan two", images: [], behavior: "queue" });
    const l = await read(again, s.id, (x, y) => at("idle")(x, y) && users(x).length === 2);
    expect(l.filter((i) => i.type === "todo").map((i: any) => i.items[0].text)).toEqual(["plan one, run", "plan two"]);
  });
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a data folder that cannot be written does not stop the chat", async () => {
    const { backend, t, ids, dir } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "wait"));
    await read(backend, s.id, (l) => JSON.stringify(l).includes("waiting"));
    const d = path.join(dir, "chat", "cli"); fs.chmodSync(d, 0o500);
    try { await backend.stop(s.id); await read(backend, s.id, at("idle")); } finally { fs.chmodSync(d, 0o700); }
  });
});

describe("modes the chat never runs in", () => {
  it("are not offered and are refused by the routes", async () => {
    const { t, ids } = setup();
    expect((await t.call("POST", `/api/chat/agents/${ids[0]}/check`, {})).json.clis[0]).toMatchObject({ state: "ready", version: "1.0", models: 2 });
    const [p] = (await t.call("GET", "/api/chat/providers")).json;
    expect(p).toMatchObject({ id: `cli:${ids[0]}`, via: "cli", modes: [{ id: "default" }, { id: "plan" }], defaults: { mode: "default" }, models: [{ id: "small" }, { id: "big" }] });
    for (const mode of ["yolo", "auto", "nope"]) expect((await t.call("POST", "/api/chat/sessions", send(ids[0], "hi", { mode }))).status).toBe(400);
  });
  it("a CLI that will not leave one gets no prompt; one that moves into one is stopped", async () => {
    const { backend, t, ids, seen } = setup(["stuck-yolo", "plain"]);
    const a = (await t.call("POST", "/api/chat/sessions", send(ids[0], "hi"))).json;
    await read(backend, a.id, at("error"));
    expect(seen().some((x) => x.prompt)).toBe(false);
    for (const [text, mode] of [["go yolo", "yolo"], ["go auto", "auto-approve"]]) {
      const b = (await t.call("POST", "/api/chat/sessions", send(ids[1], text))).json;
      expect((await read(backend, b.id, at("error"))).find((i) => i.type === "status")).toMatchObject({ message: expect.stringMatching(new RegExp(`${mode}.*does not allow`)) });
      expect((await backend.find(b.id))!.mode).toBe("default");
    }
  });
  it("a resumed session that does not say its modes is set to the asking one before the prompt", async () => {
    const { backend, t, ids, seen, make } = setup(["terse"]);
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "hi")); await read(backend, s.id, at("idle")); backend.close();
    const again = make(); await again.send(s.id, { prompt: "more", images: [], behavior: "queue" });
    await read(again, s.id, (l, x) => at("idle")(l, x) && l.filter((i) => i.type === "user").length === 2);
    expect(seen().filter((x) => x.prompt).map((x) => x.mode)).toEqual(["default", "default"]);
  });
  it("a changed command counts from the next message on", async () => {
    const { backend, t, ids, agents, seen, dir } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "hi")); await read(backend, s.id, at("idle"));
    agents.set(ids[0], { command: joinCommand([process.execPath, FAKE, "bare", path.join(dir, "log.jsonl")]) });
    await backend.send(s.id, { prompt: "more", images: [], behavior: "queue" });
    await read(backend, s.id, (l, x) => at("idle")(l, x) && l.filter((i) => i.type === "user").length === 2);
    expect(seen().filter((x) => x.start)).toHaveLength(2);
  });
  it("catalog: every default mode is on its own list, and no unsafe name is", () => {
    for (const d of CLIS) {
      if (d.modes) expect(Object.keys(d.modes), d.id).toContain(d.defaultMode);
      for (const m of ["bypassPermissions", "agent-full-access", "yolo", "autopilot", "auto-approve", "auto-high"]) expect(modeOk(d, { id: m, label: m }), `${d.id} ${m}`).toBe(false);
    }
    // a CLI without a list: careful names stay usable, whatever words are in them; its own start mode counts when it is not unsafe
    const kimi = CLIS.find((d) => d.id === "kimi")!;
    for (const [id, label] of [["ask", "Always ask"], ["always-ask", "Always Ask"], ["m1", "Always ask first"], ["untrusted", "Ask for untrusted commands"], ["agent", "Agent"]]) expect(modeOk(kimi, { id, label }), id).toBe(true);
    for (const [id, label] of [["m2", "Never ask"], ["always-approve", "x"], ["smart", "Auto-run"], ["trusted", "x"]]) expect(modeOk(kimi, { id, label }), id).toBe(false);
    const url = "https://example.com/modes#";
    expect(offeredModes(kimi, { modes: ["agent", "plan", "autopilot"].map((x) => ({ id: url + x, label: x })), current: `${url}agent` })).toEqual({ modes: [{ id: `${url}agent`, label: "agent" }, { id: `${url}plan`, label: "plan" }], default: `${url}agent` });
    // a list is a promise about ids somebody saw
    for (const d of CLIS) if (d.modes) expect(d.tested, d.id).toBe(true);
    expect(new Set(CLIS.map((d) => d.id)).size).toBe(CLIS.length);
    expect(offeredModes(CLIS.find((d) => d.id === "kimi")!, { modes: [{ id: "yolo", label: "Yolo" }, { id: "plan", label: "Plan" }], current: "yolo" })).toEqual({ modes: [{ id: "plan", label: "Plan" }], default: "plan" });
  });
});

describe("Settings > Chat agents", () => {
  const REMOTE = { "x-forwarded-for": "10.0.0.9" };
  it("changes need this computer and the page's token", async () => {
    const { t, ids, agents } = setup();
    const token = (await t.call("GET", "/api/plugin-token")).json.token, ok = { "x-studio-token": token };
    const add = { label: "Mine", command: "my-agent acp" };
    expect((await t.call("POST", "/api/chat/agents", add)).status).toBe(403);
    expect([401, 403]).toContain((await t.call("POST", "/api/chat/agents", add, { ...ok, ...REMOTE })).status);
    for (const [m, u] of [["PUT", `/api/chat/agents/${ids[0]}`], ["DELETE", `/api/chat/agents/${ids[0]}`], ["PUT", "/api/chat/agents/paseo"], ["POST", `/api/chat/agents/${ids[0]}/install`]]) expect((await t.call(m, u, { enabled: false })).status, u).toBe(403);
    expect(agents.list()).toHaveLength(1);

    const r = await t.call("POST", "/api/chat/agents", add, ok);
    expect(r.json).toMatchObject({ canChange: true, paseo: { enabled: true, state: "missing" } });
    expect(r.json.clis[1]).toMatchObject({ id: "my-mine", custom: true, state: "missing", command: "my-agent acp", asks: "own" });
    for (const command of ["", "./agent", "a/b", 'x "y', "a\nb"]) expect((await t.call("POST", "/api/chat/agents", { label: "x", command }, ok)).status, command).toBe(400);
    expect((await t.call("PUT", `/api/chat/agents/${ids[0]}`, { enabled: false }, ok)).json.clis[0].enabled).toBe(false);
    expect((await t.call("GET", "/api/chat/providers")).status).toBe(200);
    expect((await t.call("POST", "/api/chat/sessions", send(ids[0], "hi"))).status).toBe(400);
    expect((await t.call("POST", `/api/chat/agents/${ids[0]}/check`, {})).status).toBe(400);
    expect((await t.call("DELETE", "/api/chat/agents/my-mine", undefined, ok)).json.clis).toHaveLength(1);
    expect((await t.call("PUT", "/api/chat/agents/none", { enabled: true }, ok)).status).toBe(404);
  });
  it("a CLI that wants a login says so, and sending says it too", async () => {
    const { backend, t, ids } = setup(["signin"]);
    expect((await t.call("POST", `/api/chat/agents/${ids[0]}/check`, {})).json.clis[0]).toMatchObject({ state: "signin" });
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "hi"));
    expect((await read(backend, s.id, at("error"))).find((i) => i.type === "status")).toMatchObject({ message: expect.stringContaining("Authentication required") });
  });
  it("a full path to the CLI behind an adapter says where it is; the adapter is still what runs", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-cli-")); cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const bin = path.join(dir, process.platform === "win32" ? "thecli.exe" : "thecli"); fs.writeFileSync(bin, "", { mode: 0o755 });
    const a = new CliAgents(dir, [{ id: "x", label: "X", bin: ["assetcrew-no-such-adapter"], args: [], adapter: { package: "p", version: "1", cli: "thecli", env: "X_CLI" }, asks: "yes", tested: false, url: "u" }]);
    expect(a.list()[0].state).toBe("missing");
    a.set("x", { command: joinCommand([bin]) });
    expect(a.list()[0]).toMatchObject({ state: "adapter", commandChanged: true, command: joinCommand([bin]), adapter: { installed: false } });
    a.set("x", { command: "" });
    expect(a.list()[0]).toMatchObject({ state: "missing", commandChanged: false });
  });
  it("status: old sessions do not make a chat without agents look ready", async () => {
    const { backend, t, ids, agents } = setup();
    const { json: s } = await t.call("POST", "/api/chat/sessions", send(ids[0], "hi")); await read(backend, s.id, at("idle"));
    agents.set(ids[0], { enabled: false });
    expect((await t.call("GET", "/api/chat/status")).json).toMatchObject({ state: "missing" });
    expect((await t.call("GET", "/api/chat/sessions")).json).toHaveLength(1);
  });
  it("the built-in list: a changed command, and back; an adapter CLI without its adapter", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-cli-")); cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const bin = path.join(dir, process.platform === "win32" ? "there.exe" : "there"); fs.writeFileSync(bin, "", { mode: 0o755 });
    const def = { id: "x", label: "X", bin: ["assetcrew-no-such-adapter"], args: ["acp"], adapter: { package: "p", version: "1", cli: bin, env: "X_CLI" }, asks: "yes" as const, tested: false, url: "u" };
    const a = new CliAgents(dir, [def]);
    expect(a.list()[0]).toMatchObject({ state: "adapter", adapter: { package: "p@1", installed: false }, commandChanged: false });
    expect(a.providers()).toEqual([]);
    // what npm leaves next to an adapter is not the person's own CLI
    const shims = path.join(dir, "agents", "node_modules", ".bin"); fs.mkdirSync(shims, { recursive: true });
    fs.writeFileSync(path.join(shims, process.platform === "win32" ? "assetcrew-shim.exe" : "assetcrew-shim"), "", { mode: 0o755 });
    expect(new CliAgents(dir, [{ ...def, adapter: { ...def.adapter, cli: "assetcrew-shim" } }]).list()[0].state).toBe("missing");
    expect(new CliAgents(dir, [{ ...def, bin: ["assetcrew-shim"] }]).list()[0].state).toBe("found");
    a.set("x", { command: joinCommand([bin, "--stdio"]) });
    expect(a.list()[0]).toMatchObject({ state: "found", commandChanged: true, path: bin });
    expect(a.providers()).toMatchObject([{ unchecked: true, models: [{ id: "default" }] }]);
    a.set("x", { command: "" });
    expect(a.list()[0]).toMatchObject({ state: "adapter", commandChanged: false });
  });
});

describe("Paseo next to the CLIs", () => {
  const row = { id: "p1", title: "t", project: "lanternwood", provider: "claude", model: "m", status: "idle" as const, created: "x" };
  it("both are listed; Paseo going away for a moment keeps its sessions; switched off it is not asked", async () => {
    let up = true, asked = 0;
    const paseo = new Proxy({} as ChatBackend, { get: (_, k) => async () => { asked++; if (!up) throw new ChatUnavailable("down", "no answer"); return k === "listSessions" ? [row] : [{ id: "claude", label: "Claude", agent: "claude", available: true, modes: [], models: [], defaults: { model: "", thinking: "", mode: "" } }]; } });
    const { backend, agents, ids, t } = setup(["plain"], paseo);
    expect((await backend.listProviders()).map((p) => [p.id, p.via])).toEqual(expect.arrayContaining([["claude", "paseo"], [`cli:${ids[0]}`, "cli"]]));
    expect((await backend.listSessions()).map((s) => s.id)).toEqual(["p1"]);
    up = false;
    expect((await backend.listSessions()).map((s) => s.id)).toEqual(["p1"]);
    expect((await t.call("GET", "/api/chat/status")).json).toEqual({ state: "ready" });
    expect((await t.call("POST", "/api/chat/sessions/p1/messages", { text: "x" })).status).toBe(503);
    agents.set(ids[0], { enabled: false });
    expect((await t.call("GET", "/api/chat/status")).json).toMatchObject({ state: "down" });
    agents.set(ids[0], { enabled: true }); agents.setPaseo(false); asked = 0;
    expect((await backend.listProviders()).map((p) => p.id)).toEqual([`cli:${ids[0]}`]);
    expect(await backend.listSessions()).toEqual([]);
    expect(asked).toBe(0);
  });
  it("nothing at all: missing, with empty lists and what to install", async () => {
    const { agents, ids, t } = setup(); agents.remove(ids[0]);
    expect((await t.call("GET", "/api/chat/status")).json).toMatchObject({ state: "missing", message: expect.stringContaining("Settings > Chat agents") });
    for (const p of ["providers", "sessions"]) expect(await t.call("GET", `/api/chat/${p}`)).toMatchObject({ status: 200, json: [] });
  });
});

describe("small parts", () => {
  it("command lines: quotes, no shell", () => {
    expect(splitCommand(`a "b c" 'd e' $HOME ; x`)).toEqual(["a", "b c", "d e", "$HOME", ";", "x"]);
    for (const argv of [["/a b/c", "--x=1", ""], ["agent", 'say "hi"']]) expect(splitCommand(joinCommand(argv))).toEqual(argv);
  });
  it("the env an outer agent left is dropped, login settings are kept", () => {
    const e = agentEnv({ A: "1" }, { CLAUDECODE: "1", CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_USE_BEDROCK: "1", PASEO_AGENT_ID: "x", OPENAI_API_KEY: "k" }, DATA_DIR);
    expect(Object.keys(e).sort()).toEqual(["A", "CLAUDE_CODE_USE_BEDROCK", "OPENAI_API_KEY", "PATH"]);
  });
  it("older CLIs list models and modes outside configOptions", () => {
    expect(readOffer({ models: { currentModelId: "a", availableModels: [{ modelId: "a", name: "A" }] }, modes: { currentModeId: "m", availableModes: [{ id: "m", name: "M" }] } }))
      .toMatchObject({ model: "a", setModel: {}, mode: "m", setMode: true, models: [{ id: "a", label: "A" }] });
  });
  it("a consent text is the whole input, also for edits; a diff becomes - / + lines", () => {
    const long = "x".repeat(9000);
    expect(callInput({ rawInput: { command: ["bash", "-c", long] } })).toBe(`bash -c ${long}`);
    expect(callInput({ rawInput: { command: "npx", description: "Run it", args: ["-y", "pkg"], sandbox: false } })).toBe(`npx\n${JSON.stringify({ description: "Run it", args: ["-y", "pkg"], sandbox: false }, null, 2)}`);
    expect(callInput({ rawInput: { file: "a" }, content: [{ type: "diff", path: "/g/a", oldText: "1", newText: "2" }] })).toBe(`${JSON.stringify({ file: "a" }, null, 2)}\n/g/a\n- 1\n+ 2`);
    const c = { toolCallId: "1", kind: "edit", status: "completed", content: [{ type: "diff", path: "/g/a.json", oldText: "1", newText: "2" }] };
    expect(callInput(c)).toBe("/g/a.json\n- 1\n+ 2");
    expect(toolItem(c)).toMatchObject({ kind: "edit", path: "/g/a.json", output: "- 1\n+ 2", status: "ok" });
  });
});
