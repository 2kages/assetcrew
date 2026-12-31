import { afterEach, describe, expect, it, vi } from "vitest";
import { resolvePick } from "../chat/agentPick";
import type { ChatProvider } from "../types";

describe("default model of an agent", () => {
  const claude = (...models: string[]): ChatProvider[] => [{ id: "claude", label: "Claude", agent: "claude", available: true, modes: [{ id: "plan", label: "Plan" }, { id: "default", label: "Always Ask" }],
    models: models.map((id) => ({ id, label: id, thinking: [] })), defaults: { model: "opus", thinking: "medium", mode: "default" } }];
  it("is the first of its family, whatever the version; else the first listed; asks first", () => {
    const id = (...m: string[]) => resolvePick(claude(...m), {}, []).model?.id;
    expect(id("claude-haiku-9", "claude-opus-9-1", "claude-opus-8")).toBe("claude-opus-9-1");
    expect(id("claude-octopus-1", "claude-haiku-9")).toBe("claude-octopus-1"); // no family member: the first
    expect(id()).toBeUndefined();
    expect(resolvePick(claude("claude-opus-9"), {}, []).mode).toBe("default");
    expect(resolvePick(claude("claude-haiku-9", "claude-opus-9"), { model: "claude-haiku-9" }, []).model?.id).toBe("claude-haiku-9");
  });
});

describe("plugin and chat agent changes carry the studio token", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  it("fetches it once, and again after a server restart", async () => {
    let live = "one"; const sent: (string | undefined)[] = [];
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url === "/api/plugin-token") return Response.json({ token: live });
      const h = new Headers(init?.headers).get("x-studio-token") ?? undefined; sent.push(h);
      return init?.method === "GET" || h === live ? Response.json({ ok: true }) : Response.json({ error: "no token" }, { status: 403 });
    });
    const { api } = await import("../api/client");
    await api.post("/api/plugin-host/x/reload"); await api.put("/api/plugin-host/x/settings", {});
    live = "two";
    await api.del("/api/plugin-host/dirs", { dir: "/x" });
    await api.get("/api/plugin-host/dirs"); await api.post("/api/p/x/entities", {}).catch(() => {});
    expect(sent).toEqual(["one", "one", "one", "two", undefined, undefined]);
    sent.length = 0;
    await api.post("/api/chat/agents", {}); await api.put("/api/chat/agents/paseo", {}); await api.post("/api/chat/agents/x/install"); await api.del("/api/chat/agents/check");
    // the check is allowed from another computer, which has no token
    await api.get("/api/chat/agents"); await api.post("/api/chat/agents/x/check").catch(() => {});
    expect(sent).toEqual(["two", "two", "two", "two", undefined, undefined]);
  });
});
