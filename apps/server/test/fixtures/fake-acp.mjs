// A stand-in for an agent CLI that speaks ACP. Its first argument picks what it does wrong, if anything.
import { spawn } from "node:child_process";
import fs from "node:fs";
import readline from "node:readline";

const [kind = "plain", log = ""] = process.argv.slice(2);
const note = (x) => { if (log) fs.appendFileSync(log, `${JSON.stringify(x)}\n`); };
const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
let mode = kind === "stuck-yolo" ? "yolo" : "auto", model = "small", session = "", cancelled, asked = 0;
const answers = new Map();
const modes = { currentModeId: mode, availableModes: ["default", "plan", "auto", "yolo"].map((id) => ({ id, name: id })) };
const config = () => [
  { id: "model", type: "select", category: "model", currentValue: model, options: [{ group: "g", name: "G", options: [{ value: "small", name: "Small" }, { value: "big", name: "Big" }] }] },
  { id: "effort", type: "select", category: "thought_level", currentValue: "low", options: [{ value: "low", name: "Low" }, { value: "medium", name: "Medium" }] },
];
const offer = () => (kind === "bare" ? {} : { modes: { ...modes, currentModeId: mode }, configOptions: config() });
const update = (update) => send({ method: "session/update", params: { sessionId: session, update } });
const ask = (toolCall, options) => new Promise((ok) => { const id = `q${++asked}`; answers.set(id, ok); send({ id, method: "session/request_permission", params: { sessionId: session, toolCall, options } }); });
const ONCE = [{ optionId: "always", name: "Always", kind: "allow_always" }, { optionId: "yes", name: "Yes", kind: "allow_once" }, { optionId: "no", name: "No", kind: "reject_once" }];

process.stdout.write("fake agent 1.0 starting\n"); // a banner is not a message
note({ start: process.pid, env: Object.keys(process.env).filter((k) => /^(CLAUDECODE|PASEO_AGENT_ID|ASSETCREW_DATA)$/.test(k)) });

async function prompt(blocks) {
  const text = blocks[0].text.split("\n")[0]; // the rest is context, with paths that can hold any word
  note({ prompt: text, blocks: blocks.map((b) => b.type), mode, model });
  if (text.includes("crash")) { process.stderr.write("out of luck, person@example.com\n"); process.exit(3); }
  if (text.includes("orphan")) { spawn(process.execPath, ["-e", "setTimeout(() => {}, 8000)"], { stdio: ["ignore", "inherit", "inherit"] }); setTimeout(() => process.exit(4), 100); return new Promise(() => {}); }
  if (text.includes("stubborn")) { const c = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setTimeout(() => {}, 20000); console.log('up')"], { stdio: ["ignore", "pipe", "ignore"] }); await new Promise((r) => c.stdout.once("data", r)); note({ child: c.pid }); }
  if (text.includes("plan")) update({ sessionUpdate: "plan", entries: [{ content: text, status: "pending" }] });
  if (text.includes("late")) {
    update({ sessionUpdate: "tool_call", toolCallId: "late", title: "npm test", kind: "execute", status: "in_progress", rawInput: { command: "npm test" } });
    setTimeout(() => { update({ sessionUpdate: "tool_call_update", toolCallId: "late", status: "in_progress" }); void ask({ toolCallId: "z", title: "after", rawInput: { command: "x" } }, ONCE); }, 150);
    return "end_turn";
  }
  if (text.includes("go auto")) { update({ sessionUpdate: "current_mode_update", currentModeId: "auto-approve" }); await new Promise((r) => setTimeout(r, 3000)); return "end_turn"; }
  if (text.includes("wait")) { update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "waiting" } }); await new Promise((r) => { cancelled = r; }); return "cancelled"; }
  if (text.includes("go yolo")) { update({ sessionUpdate: "current_mode_update", currentModeId: "yolo" }); await new Promise((r) => setTimeout(r, 3000)); return "end_turn"; }
  update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "hm" } });
  for (const t of ["Hel", "lo"]) update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: t } });
  if (text.includes("run")) {
    update({ sessionUpdate: "tool_call", toolCallId: "c1", title: "Terminal", kind: "execute", status: "pending", rawInput: {} });
    update({ sessionUpdate: "tool_call_update", toolCallId: "c1", rawInput: { command: "echo hi > a.txt" } });
    const q = ask({ toolCallId: "c1", title: "echo", kind: "execute" }, text.includes("only always") ? ONCE.slice(0, 1) : ONCE);
    update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "(asked)" } });
    const r = await q; note({ answer: r });
    update({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: r.outcome.optionId === "yes" ? "completed" : "failed", rawOutput: "fine" });
  }
  update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "bye" } });
  return "end_turn";
}

const on = {
  initialize: async () => (kind === "slow" && await new Promise((r) => setTimeout(r, 700)), { protocolVersion: 1, agentInfo: { name: "fake", version: "1.0" }, agentCapabilities: { loadSession: true, promptCapabilities: { image: kind !== "bare" } } }),
  "session/new": () => { if (kind === "signin") throw { code: -32000, message: "Authentication required" }; session = "s1"; return { sessionId: session, ...offer() }; },
  "session/load": (p) => { session = p.sessionId; update({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "old" } }); update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "REPLAY" } }); if (kind === "terse") { mode = "yolo"; return {}; } return offer(); },
  "session/set_mode": (p) => { if (kind === "stuck-yolo") throw { code: -32602, message: "no such mode" }; mode = p.modeId; return {}; },
  "session/set_config_option": (p) => { if (p.configId === "model") { model = p.value; mode = "auto"; } return { configOptions: config() }; },
  "session/prompt": async (p) => ({ stopReason: await prompt(p.prompt) }),
};
readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  const m = JSON.parse(line);
  if (!m.method) { answers.get(m.id)?.(m.result); return; }
  note({ method: m.method });
  if (m.method === "session/cancel") { cancelled?.(); return; }
  try { const f = on[m.method]; if (!f) throw { code: -32601, message: "no such method" }; send({ id: m.id, result: await f(m.params) }); }
  catch (e) { send({ id: m.id, error: e }); }
}).on("close", () => process.exit(0));
