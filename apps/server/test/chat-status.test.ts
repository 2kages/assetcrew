import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PaseoBackend } from "../src/chat/paseo.ts";
import { slashes, testApp } from "./helpers.ts";

const apps: ReturnType<typeof testApp>[] = [];
const app = (bin: string, tmp?: string) => { const t = testApp(new PaseoBackend(bin), tmp); apps.push(t); return t; };
afterAll(() => apps.forEach((t) => t.cleanup()));
const message = { project: "lanternwood", provider: "claude", model: "m", text: "hi" };

it("a slot chip from the @ button is about the version on screen, not the picked one", async () => {
  const t = app("/nonexistent/paseo");
  expect((await t.call("POST", "/api/p/lanternwood/entities/bramble/slots/attack/pick", { version: "v01" })).status).toBe(200);
  const r = await t.call("POST", "/api/chat/mentions/resolve", { mentions: [{ project: "lanternwood", type: "slot", id: "bramble", slot: "attack", version: "v02", label: "Bramble · attack v02" }] });
  expect(slashes(r.json.text)).toMatch(/version: v02\n.*pick: v01\npaths:\n.*\/anim\/attack\/v02$/);
});

describe("chat runtime that cannot be used", () => {
  it("not installed: empty lists, status says missing, sending says what to install", async () => {
    const t = app("/nonexistent/paseo");
    expect((await t.call("GET", "/api/chat/status")).json).toMatchObject({ state: "missing" });
    for (const p of ["providers", "sessions"]) expect(await t.call("GET", `/api/chat/${p}`)).toMatchObject({ status: 200, json: [] });
    const r = await t.call("POST", "/api/chat/sessions", message);
    expect(r.status).toBe(503);
    expect(r.json.error).toMatch(/Paseo.*not installed.*https:\/\/paseo\.sh/);
    expect(r.text).not.toMatch(/ENOENT/);
  });

  // the stand-in for `paseo` is a script with a #! line, which Windows cannot start
  it.skipIf(process.platform === "win32")("installed but not answering is another state, also when the daemon's socket is gone (ENOENT in its message)", async () => {
    const t = app("/nonexistent/paseo");
    const bin = path.join(t.tmp, "paseo-down.cjs");
    const err = { error: { code: "DAEMON_UNREACHABLE", message: "Cannot connect to daemon at unix:///x.sock: connect ENOENT /x.sock" } };
    fs.writeFileSync(bin, `#!${process.execPath}\nconsole.error(${JSON.stringify(JSON.stringify(err, null, 2))}); process.exit(1);\n`, { mode: 0o755 });
    const d = app(bin, t.tmp);
    expect((await d.call("GET", "/api/chat/status")).json).toMatchObject({ state: "down", message: expect.stringMatching(/^Paseo is installed but not answering: Cannot connect/) });
    expect((await d.call("GET", "/api/chat/providers")).status).toBe(503);
    expect((await d.call("POST", "/api/chat/sessions", message)).json.error).toMatch(/installed but not answering/);
  });

  it.skipIf(process.platform === "win32")("answering: ready; a list without usable agents is asked again, not cached", async () => {
    const t = app("/nonexistent/paseo");
    const bin = path.join(t.tmp, "paseo-up.cjs"), rows = path.join(t.tmp, "rows.json");
    fs.writeFileSync(rows, "[]");
    fs.writeFileSync(bin, `#!${process.execPath}\nconst a = process.argv.slice(2).join(" ");\nconsole.log(a.startsWith("provider ls") ? require("fs").readFileSync(${JSON.stringify(rows)}, "utf8") : "[]");\n`, { mode: 0o755 });
    const u = app(bin, t.tmp);
    expect((await u.call("GET", "/api/chat/status")).json).toEqual({ state: "ready" });
    expect((await u.call("GET", "/api/chat/providers")).json).toEqual([]);
    fs.writeFileSync(rows, JSON.stringify([{ provider: "claude", label: "Claude", status: "available", modes: "" }]));
    expect((await u.call("GET", "/api/chat/providers")).json.map((p: any) => p.id)).toEqual(["claude"]);
  });
});
