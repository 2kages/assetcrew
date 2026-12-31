import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { ChatItem } from "../../../packages/schema/src/index.ts";

const children: any[] = [];
vi.mock("node:child_process", async (orig) => ({
  ...(await orig<typeof import("node:child_process")>()),
  spawn: () => {
    const c: any = new EventEmitter(); c.stdout = new PassThrough(); c.stderr = new PassThrough(); c.kill = () => { c.emit("exit"); };
    children.push(c); return c;
  },
}));
const { PaseoBackend } = await import("../src/chat/paseo.ts");

const line = (o: unknown) => JSON.stringify(o) + "\n";
const tick = () => new Promise((r) => setTimeout(r, 20));

/** Run PaseoBackend.stream against a scripted `logs -f`: `script(child)` writes stdout / stderr, then the stream is aborted. */
async function run(history: any[], script: (c: any) => Promise<void>): Promise<ChatItem[]> {
  const be: any = new PaseoBackend("paseo-never-run");
  be.cli = async (args: string[]) => args[0] === "logs" ? JSON.stringify({ items: history }) : JSON.stringify({ Status: "idle", PendingPermissions: [] });
  const ac = new AbortController(); const out: ChatItem[] = [];
  const done = (async () => { for await (const it of be.stream("s1", ac.signal)) out.push(it); })();
  await tick(); const child = children.at(-1);
  await script(child); await tick(); ac.abort(); await done;
  return out;
}
const asst = (out: ChatItem[], id: string) => out.filter((i) => i.type === "assistant" && i.id === id).at(-1) as any;

describe("S3: stream merges deltas by protocol state, not by content", () => {
  it('live deltas "ha" + "ha" → "haha"', async () => {
    const out = await run([], async (c) => {
      c.stderr.write("--- Following logs ---\n");
      await tick();
      c.stdout.write(line({ type: "assistant_message", messageId: "m", text: "ha" }));
      c.stdout.write(line({ type: "assistant_message", messageId: "m", text: "ha" }));
    });
    expect(asst(out, "m").text).toBe("haha");
  });
  it('live deltas "a" + "and" → "aand"', async () => {
    const out = await run([], async (c) => {
      c.stderr.write("--- Following logs ---\n"); await tick();
      c.stdout.write(line({ type: "assistant_message", messageId: "m", text: "a" }));
      c.stdout.write(line({ type: "assistant_message", messageId: "m", text: "and" }));
    });
    expect(asst(out, "m").text).toBe("aand");
  });
  it("replayed items (before the marker) replace; live deltas then append to them", async () => {
    const out = await run([{ type: "assistant_message", messageId: "m", text: "Hel" }], async (c) => {
      c.stdout.write(line({ type: "assistant_message", messageId: "m", text: "Hel" })); // replay of the same message
      await tick(); c.stderr.write("--- Following logs ---\n"); await tick();
      c.stdout.write(line({ type: "assistant_message", messageId: "m", text: "lo" }));
    });
    expect(asst(out, "m").text).toBe("Hello");
  });
});

describe("web #12: answered permission is re-emitted with resolved:true", () => {
  it("same id, resolved flag set once the request disappears from inspect", async () => {
    const be: any = new PaseoBackend("paseo-never-run"); let n = 0;
    be.cli = async (args: string[]) => args[0] === "logs" ? JSON.stringify({ items: [] })
      : JSON.stringify(n++ === 0 ? { Status: "running", PendingPermissions: [{ id: "p1", tool: "Bash" }] } : { Status: "running", PendingPermissions: [] });
    const ac = new AbortController(); const out: any[] = [];
    const done = (async () => { for await (const it of be.stream("s1", ac.signal)) out.push(it); })();
    await new Promise((r) => setTimeout(r, 1900)); ac.abort(); await done;
    const perms = out.filter((i) => i.type === "permission");
    expect(perms.map((p) => [p.id, p.requestId, p.resolved])).toEqual([["perm-p1", "p1", undefined], ["perm-p1", "p1", true]]);
  });
});
