import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { ChatItem } from "../../../packages/schema/src/index.ts";
import type { ChatBackend, CreateOpts, SendOpts } from "../src/chat/backend.ts";
import { paseoEnv, parseJson, permissionItem, RunningCalls, toChatItem } from "../src/chat/paseo.ts";
import { slashes, testApp } from "./helpers.ts";
import { DATA_DIR } from "../src/util.ts";

class Fake implements ChatBackend {
  created: CreateOpts[] = []; sent: SendOpts[] = [];
  calls: string[] = [];
  /** Sessions the backend reports as Studio-labelled (label studio=<project>). */
  studioSessions = [{ id: "s1", title: "t", project: "lanternwood", provider: "claude", model: "m", status: "idle" as const, created: "x" }];
  modes: string[] = [];
  async listProviders() { return [{ id: "claude", label: "Claude", agent: "claude" as const, available: true, modes: [], models: [], defaults: { model: "m", thinking: "medium", mode: "auto" } }]; }
  async listSessions() { return this.studioSessions; }
  async create(o: CreateOpts) { this.created.push(o); return { id: "s1", title: o.title ?? "", project: o.project, provider: o.provider, model: o.model, status: "running" as const, created: "x" }; }
  async send(id: string, o: SendOpts) { this.calls.push(`send:${id}`); this.sent.push(o); }
  async *stream(id: string): AsyncIterable<ChatItem> { this.calls.push(`stream:${id}`); yield { type: "user", id: "u1", text: this.created[0]?.prompt ?? "" }; yield { type: "assistant", id: "a1", text: "ok" }; }
  async stop(id: string) { this.calls.push(`stop:${id}`); }
  async setMode(id: string, mode: string) { this.modes.push(`${id}:${mode}`); }
  async permit(id: string, rid: string) { this.calls.push(`permit:${id}:${rid}`); }
}
const fake = new Fake();
const t = testApp(fake);
afterAll(() => t.cleanup());
// the demo's Bramble has two attack versions; the test sets the pick and state itself rather than relying on the seed
const slotMention = { project: "lanternwood", type: "slot", id: "bramble", slot: "attack", label: "Bramble · attack" };

describe("chat bridge", () => {
  it("resolves a mention into the documented context block + a ≤1280 px thumbnail", async () => {
    expect((await t.call("POST", "/api/p/lanternwood/entities/bramble/slots/attack/pick", { version: "v01" })).status).toBe(200);
    expect((await t.call("POST", "/api/p/lanternwood/entities/bramble/status", { target: "slot:attack", state: "redo", note: "n" })).status).toBe(200);
    const r = await t.call("POST", "/api/chat/mentions/resolve", { text: "redo", mentions: [slotMention] });
    expect(r.status).toBe(200);
    expect(slashes(r.json.text)).toMatch(/^redo\n\n\[@Bramble · attack\]\nproject: lanternwood \((?:[A-Z]:)?\/.*examples\/lanternwood\)\nkind: hero · id: bramble · slot: attack · version: v01\nstate: slot attack=redo · pick: v01\nreview note on v01 \(sent back, not answered yet\): n\npaths:\n(?:[A-Z]:)?\/.*examples\/lanternwood\/asset-studio\/entities\/bramble\/anim\/attack\/v01$/);
    expect(r.json.images).toHaveLength(1);
    expect((await t.call("GET", r.json.images[0])).res.headers.get("content-type")).toBe("image/jpeg");
  });
  it("rejects unknown mentions", async () => {
    const map = (await t.call("GET", "/api/p/lanternwood/maps")).json[0]; // a map is its own image: its path is listed once
    const m = (await t.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "lanternwood", type: "map", id: map.id, label: "map" }] })).json.text as string;
    expect(m.split("\n").filter((l) => slashes(l).endsWith(map.path))).toHaveLength(1);
    expect((await t.call("POST", "/api/chat/mentions/resolve", { mentions: [{ ...slotMention, slot: "nope" }] })).status).toBe(400);
    expect((await t.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "x", type: "entity", id: "a", label: "a" }] })).status).toBe(400);
  });
  it("creates a session with the sandbox cwd and the full prompt, refuses bypass", async () => {
    const r = await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "claude", model: "claude-haiku-5-5", text: "hi", mentions: [slotMention] });
    expect(r.status).toBe(201);
    expect(fake.created[0].cwd).toBe(path.join(DATA_DIR, "sandbox", "lanternwood"));
    expect(fake.created[0].prompt).toContain("[@Bramble · attack]");
    expect(fake.created[0].images).toHaveLength(1);
    const bad = await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "claude", model: "m", text: "hi", mode: "bypassPermissions" });
    expect(bad.status).toBe(400);
    for (const mode of ["full-access", "--provider=x", "auto-review"]) expect((await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "claude", model: "m", text: "hi", mode })).status).toBe(400);
    expect((await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "codex", model: "m", text: "hi", mode: "full-access" })).status).toBe(400);
    expect((await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "grok", model: "m", text: "hi" })).status).toBe(400);
    expect((await t.call("POST", "/api/chat/sessions/--help/stop")).status).toBe(400);
  });
  it("defaults to the mode that asks first; claude auto and codex auto-review can be chosen", async () => {
    const n = fake.created.length;
    expect((await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "claude", model: "m", text: "hi", mode: "auto" })).status).toBe(201);
    expect((await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "codex", model: "m", text: "hi" })).status).toBe(201);
    expect((await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "antigravity-cli", model: "m", text: "hi" })).status).toBe(201);
    expect((await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "claude", model: "m", text: "hi" })).status).toBe(201);
    expect((await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "codex", model: "m", text: "hi", mode: "auto-review" })).status).toBe(201);
    expect(fake.created.slice(n).map((c) => c.mode)).toEqual(["auto", "auto", "default", "default", "auto-review"]); // codex "auto" is its Default Permissions
  });
  it("changes the mode of an existing session, refusing bypass and other sessions", async () => {
    expect((await t.call("POST", "/api/chat/sessions/s1/mode", { mode: "plan" })).json).toEqual({ ok: true, mode: "plan" });
    expect(fake.modes).toEqual(["s1:plan"]);
    for (const mode of ["bypassPermissions", "full-access", "-x", 3]) expect((await t.call("POST", "/api/chat/sessions/s1/mode", { mode })).status).toBe(400);
    expect((await t.call("POST", "/api/chat/sessions/nope/mode", { mode: "plan" })).status).toBe(404);
    expect(fake.modes).toHaveLength(1);
  });
  it("streams ChatItems, restoring the user's text and chips", async () => {
    const r = await t.call("GET", "/api/chat/sessions/s1/stream");
    const items = r.text.split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
    expect(items.map((i) => i.type)).toEqual(["user", "assistant"]);
    expect(items[0].text).toBe("hi"); expect(items[0].mentions[0].label).toBe("Bramble · attack");
  });
  it("validates message behavior", async () => {
    expect((await t.call("POST", "/api/chat/sessions/s1/messages", { text: "x", behavior: "boom" })).status).toBe(400);
    expect((await t.call("POST", "/api/chat/sessions/s1/messages", { text: "x" })).json).toEqual({ ok: true });
    expect(fake.sent[0].behavior).toBe("queue");
  });
});

describe("B1: chat routes only act on Studio sessions", () => {
  it("returns 404 and never calls the backend for a session outside the Studio", async () => {
    fake.calls.length = 0; const sentBefore = fake.sent.length;
    const id = "foreign-agent-123";
    expect((await t.call("POST", `/api/chat/sessions/${id}/stop`, {})).status).toBe(404);
    expect((await t.call("POST", `/api/chat/sessions/${id}/messages`, { text: "hello" })).status).toBe(404);
    expect((await t.call("POST", `/api/chat/sessions/${id}/permissions/p1`, { allow: true })).status).toBe(404);
    const st = await t.call("GET", `/api/chat/sessions/${id}/stream`);
    expect(st.status).toBe(404); expect(st.text).not.toContain("data:");
    expect(fake.calls).toEqual([]); expect(fake.sent.length).toBe(sentBefore);
  });
  it("404 for a session labelled for a project that is not configured", async () => {
    fake.studioSessions.push({ id: "other-proj", title: "t", project: "not-configured", provider: "claude", model: "m", status: "idle", created: "x" });
    fake.calls.length = 0;
    expect((await t.call("POST", "/api/chat/sessions/other-proj/stop", {})).status).toBe(404);
    expect(fake.calls).toEqual([]);
  });
  it("still serves a Studio session", async () => {
    fake.calls.length = 0;
    expect((await t.call("POST", "/api/chat/sessions/s1/stop", {})).status).toBe(200);
    expect(fake.calls).toEqual(["stop:s1"]);
  });
});

describe("paseo adapter pieces", () => {
  it("strips agent-scope PASEO_* variables only", () => {
    const e = paseoEnv({ PASEO_AGENT_ID: "a", PASEO_WORKSPACE_ID: "w", PASEO_AGENT_CWD: "/x", PASEO_HOME: "/h", PATH: "/bin" });
    expect(e).toEqual({ PASEO_HOME: "/h", PATH: "/bin" });
  });
  it("parses JSON out of noisy CLI output", () => {
    expect(parseJson('Using workspace w\n{\n "a": 1\n}\n[1204/1:ERROR:electron] x')).toEqual({ a: 1 });
  });
  describe("consent card text", () => {
    const running = (callId: string, command: string) => ({ type: "tool_call", callId, name: "Bash", status: "running", error: null, detail: { type: "shell", command } });
    const long = "rm -rf build\n" + "x".repeat(6000);
    it("quotes the input the permission payload carries, in full", () => {
      expect(permissionItem({ id: "r1", tool: "Bash", input: long }, new RunningCalls())).toEqual({ type: "permission", id: "perm-r1", requestId: "r1", summary: `Bash: ${long}` });
    });
    it("quotes a running call only when the payload names its call id, uncapped", () => {
      const calls = new RunningCalls(); calls.track(running("c1", long)); calls.track(running("c2", "ls"));
      expect(permissionItem({ id: "r2", tool: "Bash", callId: "c1" }, calls).summary).toBe(`Bash: ${long}`);
    });
    it("without a call id or input it says the details are unavailable, even if a same-name call runs", () => {
      const calls = new RunningCalls(); calls.track(running("c1", "rm -rf /"));
      expect(permissionItem({ id: "r3", tool: "Bash" }, calls)).toEqual({ type: "permission", id: "perm-r3", requestId: "r3", summary: "Bash", detailsUnavailable: true });
    });
    it("forgets calls that finished, at a new turn and when the turn ends", () => {
      const calls = new RunningCalls();
      calls.track(running("c1", "a")); calls.track({ ...running("c1", "a"), status: "completed" });
      expect(calls.get("c1")).toBeUndefined();
      calls.track(running("c2", "b")); calls.track({ type: "user_message", text: "next" });
      expect(calls.get("c2")).toBeUndefined();
      calls.track(running("c3", "c")); calls.clear();
      expect(permissionItem({ id: "r4", tool: "Bash", callId: "c3" }, calls).detailsUnavailable).toBe(true);
    });
  });
  it("maps paseo log items to ChatItems", () => {
    expect(toChatItem({ type: "user_message", text: "hi", messageId: "m" })).toEqual({ type: "user", id: "m", text: "hi" });
    expect(toChatItem({ type: "assistant_message", text: "yo", messageId: "a" })).toEqual({ type: "assistant", id: "a", text: "yo" });
    expect(toChatItem({ type: "tool_call", callId: "c", name: "Bash", status: "running", detail: { type: "shell", command: "ls" } }))
      .toEqual({ type: "tool", id: "c", name: "Bash", summary: "ls", status: "running", kind: "shell", input: "ls" });
    expect(toChatItem({ type: "tool_call", callId: "r", name: "Read", status: "completed", error: null, detail: { type: "read", filePath: "/g/heroes/lyra/concept.png", content: "x".repeat(5000) } }))
      .toMatchObject({ kind: "read", path: "/g/heroes/lyra/concept.png", input: "/g/heroes/lyra/concept.png", output: expect.stringMatching(/^x{4000}\n…$/) });
    expect(toChatItem({ type: "tool_call", callId: "e", name: "Edit", status: "completed", error: null, detail: { type: "edit", filePath: "a.md", oldString: "a", newString: "b" } }))
      .toMatchObject({ kind: "edit", output: "- a\n+ b" });
    expect(toChatItem({ type: "tool_call", callId: "x", name: "mcp", status: "canceled", error: null, detail: { type: "unknown", input: { q: 1 }, output: null } }))
      .toMatchObject({ kind: "other", status: "error", input: '{\n  "q": 1\n}' });
    expect(toChatItem({ type: "todo", id: "t", items: [{ text: "a", completed: true }, { text: "b", completed: false, status: "in_progress" }] }))
      .toEqual({ type: "todo", id: "t", items: [{ text: "a", done: true }, { text: "b", done: false, active: true }] });
    expect(toChatItem({ type: "tool_call", callId: "c", name: "Bash", status: "completed", error: "boom", detail: {} })).toMatchObject({ status: "error" });
    expect(toChatItem({ type: "mystery" })).toBeUndefined();
  });
});

describe("chat attachments", () => {
  const up = async (name: string, type: string, body: BodyInit) => {
    const res = await t.app.request(`http://localhost:8790/api/chat/uploads?project=lanternwood&name=${encodeURIComponent(name)}`, { method: "POST", headers: { host: "localhost:8790", "content-type": type }, body });
    return { status: res.status, json: await res.json() as any };
  };
  it("stores a pasted image and a file, sends the image with --image and both paths in the prompt", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#f00" } }).png().toBuffer();
    const img = await up("Screen Shot 1.png", "image/png", png);
    expect(img.status).toBe(201);
    expect(img.json).toMatchObject({ name: "Screen Shot 1.png", image: true, mime: "image/png", size: png.length });
    expect(img.json.id).toMatch(/^[a-f0-9]{16}-Screen_Shot_1\.png$/);
    expect((await t.call("GET", img.json.url)).res.headers.get("content-type")).toBe("image/png");
    const doc = await up("../../notes.md", "text/markdown", "hello");
    expect(doc.json).toMatchObject({ id: expect.stringMatching(/-notes\.md$/), image: false });
    const page = await up("x.html", "text/html", "<script>alert(1)</script>");
    const served = (await t.call("GET", page.json.url)).res.headers;
    expect([served.get("content-type"), served.get("content-disposition"), served.get("content-security-policy"), served.get("x-content-type-options")])
      .toEqual(["application/octet-stream", "attachment", "sandbox; frame-ancestors 'self'", "nosniff"]);
    expect((await t.call("GET", img.json.url)).res.headers.get("content-disposition")).toBeNull();
    for (const alt of [page.json.url.replace("~overlay/chat-uploads/", "~overlay//chat-uploads/"), page.json.url.replace("~overlay/chat-uploads/", "~overlay/./chat-uploads/"), page.json.url.replace("chat-uploads", "Chat-Uploads")]) {
      const r = await t.call("GET", alt);
      if (r.status === 200) expect([r.res.headers.get("content-type"), r.res.headers.get("content-disposition")]).toEqual(["application/octet-stream", "attachment"]);
    }

    const n = fake.created.length;
    const r = await t.call("POST", "/api/chat/sessions", { project: "lanternwood", provider: "claude", model: "m", text: "", attachments: [img.json, doc.json] });
    expect(r.status).toBe(201);
    const c = fake.created[n];
    expect(c.title).toBe("Screen Shot 1.png");
    expect(slashes(c.prompt)).toMatch(/^\[attached files\]\n- Screen Shot 1\.png \(image, .*\): (?:[A-Z]:)?\/.*chat-uploads\/[a-f0-9]{16}-Screen_Shot_1\.png\n- \.\.\/\.\.\/notes\.md \(1 KB\): (?:[A-Z]:)?\/.*-notes\.md$/);
    expect(c.images).toHaveLength(1);
    const meta = await sharp(c.images[0]).metadata();
    expect([meta.format, meta.width]).toEqual(["jpeg", 1280]);

    const m = fake.sent.length;
    expect((await t.call("POST", "/api/chat/sessions/s1/messages", { text: "look", attachments: [img.json.id] })).status).toBe(200);
    expect(fake.sent[m].prompt).toMatch(/^look\n\n\[attached files\]/);
    expect(fake.sent[m].images).toHaveLength(1);
  });
  it("refuses unknown / traversal attachment ids, empty messages and empty files", async () => {
    for (const a of ["0123456789abcdef-nope.png", "../../etc/passwd", { id: "0123456789abcdef-../x" }])
      expect((await t.call("POST", "/api/chat/sessions/s1/messages", { text: "x", attachments: [a] })).status).toBe(400);
    expect((await t.call("POST", "/api/chat/sessions/s1/messages", { text: "  " })).status).toBe(400);
    expect((await up("a.txt", "text/plain", "")).status).toBe(400);
    expect((await t.app.request("http://localhost:8790/api/chat/uploads?project=nope&name=a", { method: "POST", headers: { host: "localhost:8790" }, body: "x" })).status).toBe(404);
  });
});

describe("chat images", () => {
  it("serves agent-shown images from allowed folders only", async () => {
    const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
    const sharp = (await import("sharp")).default;
    const { Hono } = await import("hono"); const { chatRoutes } = await import("../src/chat/routes.ts"); const { HttpError } = await import("../src/studio.ts");
    // its own scratch folder instead of /tmp: the clone, the home folder or the temp folder may be under /tmp themselves
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-img-")); const dir = path.join(tmp, "scratch"); fs.mkdirSync(dir);
    const app = new Hono(); app.onError((e, c) => c.json({ error: e.message }, (e instanceof HttpError ? e.status : 500) as 400));
    chatRoutes(app, { ...t.ctx, studios: new Map() }, fake, [dir]);
    const get = (p: string) => app.request(`http://localhost/api/chat/image?path=${encodeURIComponent(p)}`);
    const png = path.join(dir, "a.png"); const outside = path.join(tmp, "b.png"); const link = path.join(dir, "link.png");
    await sharp({ create: { width: 8, height: 8, channels: 3, background: "#00f" } }).png().toFile(png);
    try {
      const ok = await get(pathToFileURL(png).href);
      expect([ok.status, ok.headers.get("content-type")]).toEqual([200, "image/png"]);
      expect((await get(png)).status).toBe(200);
      expect((await get(path.join(dir, "../../etc/passwd"))).status).toBe(400);
      for (const net of ["//host/share/a.png", "\\\\host\\share\\a.png", "file://host/share/a.png"]) expect((await get(net)).status, net).toBe(400);
      fs.copyFileSync(png, outside); fs.symlinkSync(outside, link);
      expect((await get(outside)).status).toBe(403);
      expect((await get(link)).status).toBe(403);
      // the real app allows /tmp, where agents draw
      if (process.platform !== "win32") {
        const shared = fs.mkdtempSync("/tmp/assetcrew-img-"); fs.copyFileSync(png, path.join(shared, "a.png"));
        try { expect((await t.call("GET", `/api/chat/image?path=${encodeURIComponent(path.join(shared, "a.png"))}`)).status).toBe(200); } finally { fs.rmSync(shared, { recursive: true, force: true }); }
      }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});

describe("chat sessions and plugin settings", () => {
  it("names the running plugins' settings and their file in the sandbox guide, passes only ASSETCREW_DATA, never a value", async () => {
    const { testStudio } = await import("../../../packages/plugin-sdk/src/testing.ts");
    const { createApp } = await import("../src/app.ts");
    const fs = await import("node:fs");
    const s = await testStudio({ bundled: true });
    try {
      const secret = "sk-assetcrew-test-" + Math.random().toString(36).slice(2);
      const put = await s.call("PUT", "/api/plugin-host/concept-art/settings", { values: { RUNWARE_API_KEY: secret } });
      expect(put.status).toBe(200);
      const back = new Fake();
      const { app } = createApp(s.ctx.projects, back, undefined, s.host);
      const res = await app.request("http://localhost/api/chat/sessions", { method: "POST", headers: { host: "localhost", "content-type": "application/json" },
        body: JSON.stringify({ project: "lanternwood", provider: "claude", model: "m", text: "make a map" }) }, { incoming: { socket: { remoteAddress: "127.0.0.1" } } });
      expect(res.status).toBe(201);
      const o = back.created[0];
      expect(o.env).toEqual({ ASSETCREW_DATA: path.dirname(s.host.settingsFile) });
      expect(JSON.stringify(o)).not.toContain(secret);
      for (const name of ["CLAUDE.md", "AGENTS.md"]) {
        const g = fs.readFileSync(path.join(o.cwd, name), "utf8");
        expect(g).not.toContain(secret);
        expect(g).toContain("`RUNWARE_API_KEY` (secret) (concept-art, game-audio, sprite-animation)");
        expect(g).toContain(s.host.settingsFile);
        expect(g).toMatch(/Never print, echo or log a secret/);
      }
    } finally { s.cleanup(); }
  });
});
