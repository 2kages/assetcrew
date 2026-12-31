import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import type { ChatItem } from "../types";
import { matchAsset, relTime, repoRelative, type AssetTarget } from "../chat/assetLinks";
import { buildRows, clock, fuzzy, shortTarget, summarize, triggerAt } from "../chat/turns";

const tool = (id: string, kind: string, status: "running" | "ok" | "error" = "ok", extra: object = {}): ChatItem => ({ type: "tool", id, name: kind === "shell" ? "Bash" : "Write", summary: "s", status, kind, ...extra });

describe("chat timeline rows", () => {
  it("folds consecutive tool calls and thoughts of a turn into one work row; status items do not split it", () => {
    const rows = buildRows([
      { type: "user", id: "u1", text: "hi" },
      { type: "thinking", id: "t1", text: "plan" },
      { type: "status", id: "st1", status: "running" },
      tool("a", "shell"), tool("b", "read"),
      { type: "assistant", id: "m1", text: "done" },
      tool("c", "edit"),
      { type: "status", id: "st2", status: "idle" },
    ]);
    expect(rows.map((r) => r.kind)).toEqual(["user", "work", "assistant", "work"]);
    expect(rows[1].kind === "work" && rows[1].items.map((x) => x.id)).toEqual(["t1", "a", "b"]);
  });
  it("keeps a permission pending only at the end and never pairs it with a tool row by guessing", () => {
    const items: ChatItem[] = [
      { type: "user", id: "u1", text: "write" },
      tool("w", "write", "running", { path: "/x/sandbox/p/note.txt" }),
      { type: "permission", id: "p1", requestId: "r1", summary: "Write: /x/sandbox/p/note.txt" },
      { type: "status", id: "status", status: "permission" },
    ];
    const r = buildRows(items).find((x) => x.kind === "permission")!;
    expect(r).toEqual({ kind: "permission", item: items[2], pending: true });
    const later = buildRows([...items, { type: "assistant", id: "m", text: "ok" }]).find((x) => x.kind === "permission")!;
    expect(later.kind === "permission" && later.pending).toBe(false);
    const resolved = buildRows([...items.slice(0, 2), { ...(items[2] as any), resolved: true }]).find((x) => x.kind === "permission")!;
    expect(resolved.kind === "permission" && resolved.pending).toBe(false);
  });
  it("a permission whose summary matches no running tool carries only its own text", () => {
    const summary = "Bash: rm -rf build\necho done";
    const rows = buildRows([
      { type: "user", id: "u1", text: "x" },
      tool("a", "shell", "running", { input: "ls" }),
      { type: "permission", id: "p2", requestId: "r2", summary },
    ]);
    const p = rows.find((x) => x.kind === "permission")!;
    expect(p).toEqual({ kind: "permission", item: { type: "permission", id: "p2", requestId: "r2", summary }, pending: true });
    expect("tool" in p).toBe(false);
  });
  it("summarises a work group by kind, with en/vi phrases for one and many", () => {
    const s = summarize([tool("a", "shell") as any, tool("b", "shell") as any, tool("c", "mcp") as any, { type: "thinking", id: "t", text: "" }]);
    expect(s).toEqual([{ kind: "shell", n: 2 }, { kind: "other", n: 1 }, { kind: "thinking", n: 1 }]);
    // a pending or denied write is not "created 1 file"
    expect(summarize([tool("w", "write", "running") as any, tool("d", "write", "error") as any, tool("ok", "write") as any]))
      .toEqual([{ kind: "write", n: 1 }, { kind: "running", n: 1 }, { kind: "failed", n: 1 }]);
    for (const k of ["edit", "write", "shell", "read", "search", "fetch", "sub_agent", "plan", "other", "thinking", "running", "failed"])
      for (const f of ["one", "other"]) expect(en).toHaveProperty(`chat.sum.${k}.${f}`);
  });
  it("shortens tool targets to the project or sandbox path", () => {
    expect(shortTarget({ ...(tool("a", "read") as any), path: "/private/tmp/d/sandbox/lanternwood/CLAUDE.md" }, [])).toBe("CLAUDE.md");
    expect(shortTarget({ ...(tool("a", "read") as any), path: "/g/game/heroes/a.png" }, ["/g/game"])).toBe("heroes/a.png");
    expect(shortTarget({ ...(tool("a", "shell") as any), input: "ls -la\npwd" }, [])).toBe("ls -la");
  });
});

describe("chat composer helpers", () => {
  it("detects @ and / triggers at the caret", () => {
    expect(triggerAt("Compare @bra", 12)).toEqual({ ch: "@", query: "bra", start: 8 });
    expect(triggerAt("mail a@b", 8)).toBeUndefined(); // not after a space: an e-mail, not a mention
    expect(triggerAt("/rev", 4)).toEqual({ ch: "/", query: "rev", start: 0 });
    expect(triggerAt("a /rev", 6)).toBeUndefined(); // slash actions only at the start
  });
  it("matches without accents or case", () => {
    expect(fuzzy("bram knight", "Bramble, the Moss Knight")).toBe(true);
    expect(fuzzy("ho ly", "Hồ Ly")).toBe(true);
    expect(fuzzy("stag", "Bramble")).toBe(false);
  });
  it("formats the timer", () => { expect(clock(65_000)).toBe("1:05"); expect(clock(-5)).toBe("0:00"); });
  it("relative time stays short", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    expect(relTime("2026-12-10T11:55:00Z", "en", now)).toBe("5m ago");
    expect(relTime("2026-12-10T11:59:50Z", "en", now)).toBe("now");
    expect(relTime(undefined, "en", now)).toBe("");
  });
});

describe("asset links in chat text", () => {
  const targets: AssetTarget[] = [
    { path: "asset-studio/entities/bramble", route: "/p/x/e/bramble", label: "Bramble", kind: "entity" },
    { path: "asset-studio/entities/bramble-fx", route: "/p/x/e/bramble-fx", label: "Bramble FX", kind: "entity" },
    { path: "asset-studio/audio/sound/hit", route: "/p/x/audio", label: "Hit", kind: "audio" },
  ];
  it("turns absolute, file:// and relative paths inside the project into the asset they belong to", () => {
    expect(repoRelative("file:///g/game/a/b.png", "/g/game")).toBe("a/b.png");
    expect(repoRelative("/private/tmp/g/a.png", "/tmp/g")).toBe("a.png");
    expect(repoRelative("/elsewhere/a.png", "/g/game")).toBeUndefined();
    expect(matchAsset("/g/game/asset-studio/entities/bramble/concept/r1/A.png", "/g/game", targets)?.route).toBe("/p/x/e/bramble");
    expect(matchAsset("asset-studio/entities/bramble-fx/anim", "/g/game", targets)?.label).toBe("Bramble FX");
    expect(matchAsset("./asset-studio/audio/sound/hit/v01.ogg", "/g/game", targets)?.kind).toBe("audio");
    expect(matchAsset("asset-studio/entities/bram", "/g/game", targets)).toBeUndefined();
  });
});
