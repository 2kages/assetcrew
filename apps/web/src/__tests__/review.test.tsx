import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ChatSetup } from "../chat/ChatSetup";
import { ApiError } from "../api/client";
import { NotFound } from "../components/common";
import { comparable, comparePair, CompareVersions, onClock } from "../components/CompareVersions";
import { studioFile } from "../components/ImageLightbox";
import { drawFrame, frameAt } from "../components/player";
import { approveBody, ItemNote, redoBody, RedoLine, ReviewButtons } from "../components/Review";
import { translate } from "../i18n";
import { ProjectContext } from "../layout/project";
import { Unavailable, UnknownProject } from "../layout/Shell";
import { approveTake, chooseTake, Row, shownPick, takeShown, Undescribed, undescribed } from "../pages/Audio";
import { canApprove, conceptName, conceptShown, slotShown } from "../pages/EntityDetail";
import { approveUi, cardCandidate, UiCard } from "../pages/GameUi";
import { inFilter, MapView } from "../pages/Maps";
import { addPluginFolder, InGameConfirm, PluginCard } from "../pages/Plugins";
import { OverviewBody } from "../pages/Overview";
import { useStudio } from "../store";
import type { StaleApproval, AnimSlot, AudioItem, EntityDetail, MapItem, Overview, PluginInfo, ProjectInfo, UiComponent, VersionInfo } from "../types";

useStudio.setState({ lang: "en" });
const en = (k: string, p?: Record<string, string>) => translate("en", k, p);
const project = { id: "g", root: "/games/g", names: { en: "G" }, kinds: [{ id: "prop", names: { en: "Prop" }, representation: "image", stages: ["concept"] }] } as unknown as ProjectInfo;
const html = (el: ReactElement, at = "/") => renderToStaticMarkup(
  <MemoryRouter initialEntries={[at]}><ProjectContext.Provider value={{ projects: [project], project, reload: () => {} }}>{el}</ProjectContext.Provider></MemoryRouter>);
const noop = () => {};

describe("unknown addresses", () => {
  const routes = <Routes><Route path="/p/:pid"><Route path="*" element={<NotFound />} /></Route><Route path="*" element={<NotFound />} /></Routes>;
  it("say so and lead back: to the project inside one, else to the start", () => {
    const inside = html(routes, "/p/g/entities");
    expect(inside).toContain(en("app.notFound"));
    expect(inside).toContain('href="/p/g/overview"');
    expect(html(routes, "/nope")).toContain('href="/"');
  });
  it("an unknown project id is named, with the projects that do exist", () => {
    const h = html(<UnknownProject id="old-game" projects={[project]} />);
    for (const x of [en("project.unknownTitle"), "old-game", 'href="/p/g/overview"', 'href="/import"']) expect(h).toContain(x);
    expect(html(<UnknownProject id="x" projects={[]} />)).not.toContain(en("project.unknownOthers"));
  });
  it("a project that cannot open says why and what to do; plugins are named only when one is the cause", () => {
    const h = (unavailableWhy?: ProjectInfo["unavailableWhy"]) => html(<Unavailable project={{ ...project, root: unavailableWhy === "config" ? "" : project.root, unavailable: "the reason", unavailableWhy }} />);
    for (const why of ["config", "root", "error"] as const) {
      expect(h(why)).toContain("the reason"); expect(h(why)).not.toContain("settings/plugins");
      for (const k of [`project.unavailableLead.${why}`, `project.unavailableHint.${why}`]) { expect(en(k)).not.toBe(k); expect(translate("vi", k)).not.toBe(en(k)); expect(h(why)).toContain(en(k)); }
    }
    expect(h("config")).not.toContain(en("entity.path"));
    for (const why of ["adapter", undefined] as const) expect(h(why)).toContain("settings/plugins");
  });
});

describe("overview", () => {
  const cell = { missing: 0, pending: 0, approved: 1, redo: 0 };
  const full: Overview = { rows: [{ kind: "prop", total: 1, byStage: { concept: cell } }], missing: [] };
  it("a project without assets says how to add the first ones", () => {
    for (const rows of [[], [{ kind: "prop", total: 0, byStage: {} }]]) {
      const h = html(<OverviewBody o={{ rows, missing: [] }} />);
      expect(h).toContain(en("overview.firstTitle"));
      expect(h).toContain("/games/g");
      expect(h).toContain('href="/p/g/k/prop"');
      expect(h).not.toContain(en("overview.noMissing"));
    }
    expect(html(<OverviewBody o={full} />)).toContain(en("overview.noMissing"));
  });
  it("the budget card is there only when the server sends a budget", () => {
    expect(html(<OverviewBody o={full} />)).not.toContain(en("overview.budget"));
    expect(html(<OverviewBody o={{ ...full, budget: { weekLimit: 20, weekSpent: 1 } }} />)).toContain(en("overview.budget"));
  });
  it("without a limit it shows the spend alone, no meter against a number nobody chose", () => {
    const h = html(<OverviewBody o={{ ...full, budget: { weekLimit: null, weekSpent: 1.5 } }} />);
    expect(h).toContain(en("overview.spentOnly", { spent: "$1.50" }));
    expect(h).not.toContain('role="meter"');
  });
});

describe("approve what is on screen", () => {
  it("the button names the version; an approved item viewed at another version offers to approve that one", () => {
    const b = (state: "pending" | "approved", shown: string | undefined, isPick: boolean) => html(<ReviewButtons state={state} shown={shown} isPick={isPick} onApprove={noop} onUnapprove={noop} onRedo={noop} />);
    expect(b("pending", "v02", false)).toContain("Approve v02");
    expect(b("pending", "v02", false)).toContain("Send back v02");
    expect(b("approved", "v02", false)).toContain("Approve v02");
    expect(b("approved", "v01", true)).toContain(en("action.unapprove"));
    expect(b("pending", undefined, false)).toContain("disabled");
  });
  it("always names the version on screen, also when it is the chosen one already", () => {
    const v = { id: "v02", path: "w/v02", files: ["w/v02/1.png", "w/v02/2.png"], rev: "r9", media: { type: "frames", urls: [] } } as VersionInfo; // with the files and the revision this page shows
    expect(approveBody("slot:walk", "v02", v)).toEqual({ target: "slot:walk", state: "approved", version: "v02", files: v.files, rev: "r9" });
    expect(approveBody("concept", "r1/A", { path: "c/r1/A.png", rev: "r3" })).toEqual({ target: "concept", state: "approved", version: "r1/A", files: ["c/r1/A.png"], rev: "r3" });
    const a = { id: "hit", pick: "v02:A", takes: [{ id: "A", path: "hit/v01/A.ogg", rev: "r1" }, { id: "A", path: "hit/v02/A.ogg", rev: "r2" }] } as AudioItem;
    expect(approveTake(a, "v01:A")).toEqual({ state: "approved", pick: "v01:A", files: ["hit/v01/A.ogg"], rev: "r1", seen: ["v01", "v02"] }); const twin = { id: "hit", takes: [{ id: "A", path: "hit/v01/A.mp3", rev: "r1" }, { id: "A", path: "hit/v01/A.wav", rev: "r2" }] } as AudioItem; // the one that was played, not the first of that name
    expect(approveTake(twin, "v01:A", "hit/v01/A.wav")).toMatchObject({ files: ["hit/v01/A.wav"], rev: "r2" }); expect(shownPick(a)).toEqual({ version: "v02:A", files: ["hit/v02/A.ogg"], rev: "r2", seen: ["v01", "v02"] }); expect(shownPick({ ...a, pick: undefined })).toEqual({});
  });
  it("an approval whose files changed says why, and which files", () => {
    const line = (stale: StaleApproval) => html(<RedoLine x={{ state: "pending", note: "good", stale }} />);
    const many = line({ why: "content", files: ["a/v01/1.png", "a/v01/2.png", "a/v01/3.png", "a/v01/4.png"] });
    for (const x of [en("review.stale.content"), en("review.staleAgain"), "v01/1.png, v01/2.png, v01/3.png +1"]) expect(many).toContain(x);
    for (const why of ["files", "playback", "gone"] as const) { expect(en(`review.stale.${why}`)).not.toContain("review."); expect(line({ why, files: [] })).toContain(en(`review.stale.${why}`)); }
  });
  it("the note of an approved item is folded away, an open one is not", () => {
    expect(html(<ItemNote state="approved" value="feet slide" onSave={noop} />)).toContain("<details");
    expect(html(<ItemNote state="redo" value="feet slide" onSave={noop} />)).not.toContain("<details");
  });
});

describe("compare two versions", () => {
  it("opens with the picked version and the one on screen, in version order", () => {
    expect(comparePair(["v01", "v02", "v03"], "v01", "v03")).toEqual(["v01", "v03"]);
    expect(comparePair(["v01", "v02", "v03"], "v03", "v01")).toEqual(["v01", "v03"]);
    expect(comparePair(["v01", "v02"], "v02", "v02")).toEqual(["v01", "v02"]);
    expect(comparePair(["v01", "v02"], undefined, "v01")).toEqual(["v01", "v02"]);
  });
  it("one clock gives both frames: same moment at different fps; the shorter one loops or holds", () => {
    expect([frameAt(0.5, 12, 24, true), frameAt(0.5, 24, 48, true)]).toEqual([6, 12]);
    expect([frameAt(1.25, 8, 8, true), frameAt(1.25, 8, 8, false)]).toEqual([2, 7]);
    for (let i = 0; i < 48; i++) expect(frameAt(i / 24, 24, 48, true)).toBe(i); // the scrubber reaches every frame
  });
  it("shows both versions from their first frame, each with its own approve", () => {
    const v = (id: string) => ({ id, path: id, media: { type: "frames", fps: 12, urls: [`/${id}/0.png`, `/${id}/1.png`] } });
    const s = { id: "walk", names: { en: "Walk" }, loop: true, state: "approved", pick: "v01", versions: [v("v01"), v("v02")] } as unknown as AnimSlot;
    const h = html(<CompareVersions versions={s.versions} pair={["v01", "v02"]} loop pick="v01" approved title="Walk" onApprove={noop} onRedo={noop} onClose={noop} />);
    for (const x of ["/v01/0.png", "/v02/0.png", "Approve v02"]) expect(h).toContain(x);
    expect(h).not.toContain("Approve v01"); // already approved
    expect(h.split(`aria-label="${en("viewer.zoom")}"`)).toHaveLength(2); // one zoom and one background for both
    expect(h.split('type="range"')).toHaveLength(2);
  });
  it("versions without files are left out; frames and stills share the clock, a video keeps its own", () => {
    const v = (id: string, type: string, urls = ["/a"]) => ({ id, path: id, media: { type, urls } }) as unknown as VersionInfo;
    expect(comparable([v("a", "frames"), v("b", "video"), v("c", "image"), v("d", "frames", [])]).map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect([v("a", "frames"), v("b", "video"), v("c", "image"), v("d", "glb")].filter(onClock).map((x) => x.id)).toEqual(["a", "c"]);
  });
  it("a picture that is loading or broken leaves the last one on the canvas", () => {
    const calls: string[] = [];
    const canvas = { width: 0, height: 0, getContext: () => ({ clearRect: () => calls.push("clear"), drawImage: () => calls.push("draw") }) } as unknown as HTMLCanvasElement;
    const im = (complete: boolean, w: number) => ({ complete, naturalWidth: w, naturalHeight: w }) as HTMLImageElement;
    for (const x of [undefined, im(false, 0), im(true, 0)]) expect(drawFrame(canvas, x)).toBe(false);
    expect([calls, canvas.width]).toEqual([[], 0]);
    expect(drawFrame(canvas, im(true, 64))).toBe(true);
    expect(drawFrame(canvas, im(true, 64))).toBe(true);
    expect([calls, canvas.width]).toEqual([["draw", "clear", "draw"], 64]);
  });
});

describe("chat without its runtime", () => {
  it("nothing found: the way to Settings > Chat agents first, Paseo second; Paseo not answering: another text, no install link", () => {
    const missing = html(<ChatSetup problem={{ state: "missing" }} check={noop} checking={false} />);
    expect(missing).toMatch(/<a class="btn btn-primary" href="\/p\/g\/settings\/agents"/);
    expect(missing).toContain('href="https://paseo.sh"');
    expect(missing).toContain(en("chat.setupMissingLead"));
    const down = html(<ChatSetup problem={{ state: "down", message: "connection refused" }} check={noop} checking={false} />);
    expect(down).toContain(en("chat.setupDown"));
    expect(down).toContain("connection refused");
    expect(down).not.toContain("https://paseo.sh");
    expect(down).not.toContain("btn-primary");
    for (const h of [missing, down]) for (const k of ["chat.setupCheck", "chat.setupRest", "chat.setupTerminal"]) expect(h).toContain(en(k));
  });
});

describe("redo loop on the page", () => {
  const opt = (key: string) => ({ key, url: `/${key}.png`, path: `${key}.png` });
  const concept = (x: object) => ({ state: "pending", rounds: [{ id: "r1", round: 1, path: "", options: [opt("A"), opt("B")] }, { id: "r2", round: 2, path: "", options: [opt("A")] }], ...x }) as unknown as EntityDetail["concept"];
  const audio = (x: object) => ({ id: "hit", kind: "sound", names: { en: "Hit" }, state: "pending", path: "", takes: ["v01/A", "v01/B", "v02/A"].map((p) => ({ id: p.slice(4), url: `/${p}.mp3`, path: `audio/sound/hit/${p}.mp3` })), ...x }) as unknown as AudioItem;
  const ui = (x: object) => ({ id: "icon/gem", group: "icon", names: { en: "Gem" }, state: "pending", path: "", variants: ["blue", "teal"].map((c) => ({ id: c, candidate: c, url: `/${c}.png`, path: `${c}.png`, rev: `${c[0]}1` })), candidates: [{ id: "blue" }, { id: "teal" }], ...x }) as unknown as UiComponent;
  const row = (a: AudioItem) => html(<Row a={a} pid="g" onStatus={noop} onArchive={noop} onRestore={noop} />);
  const card = (c: UiComponent) => html(<UiCard c={c} name="Gem" pid="g" isNew={false} onStatus={noop} onApprove={noop} onAgent={noop} onCompare={noop} />);

  it("sends the version on screen, and nothing for an item without versions", () => {
    expect(redoBody("v02")).toEqual({ state: "redo", version: "v02" });
    expect(redoBody(undefined)).toEqual({ state: "redo" });
  });
  it("an open redo can move to another version, not repeat the same one", () => {
    const b = (sent: boolean) => html(<ReviewButtons state="redo" shown="v02" isPick={false} sent={sent} onApprove={noop} onUnapprove={noop} onRedo={noop} />);
    expect(b(true)).not.toContain("Send back"); expect(b(false)).toContain("Send back v02");
  });
  it("an answered request says what was asked, about which version, what is new, and offers to compare", () => {
    const h = html(<RedoLine x={{ state: "pending", note: "feet {id} slide", redoOn: "v01", answeredBy: "v02" }} onCompare={noop} />);
    expect(h).toContain("You asked: feet {id} slide (v01). <b>New: v02</b>"); expect(h).toContain(en("anim.compare"));
    expect(html(<RedoLine x={{ state: "pending", redoOn: "v01", answeredBy: "v02" }} />)).not.toContain("<button");
    expect(html(<RedoLine x={{ state: "redo", redoOn: "v01" }} />)).toContain("Sent back: v01");
    expect(html(<RedoLine x={{ state: "redo" }} />)).toBe(""); // older overlays do not know the version
    expect(html(<ItemNote state="pending" answered value="feet" onSave={noop} />)).toContain("<details");
  });
  it("slots open on the answer, then on what was sent back, then on the pick", () => {
    const s = (x: object) => ({ pick: "v01", versions: ["v01", "v02", "v03"].map((id) => ({ id })), ...x }) as unknown as AnimSlot;
    expect(slotShown(s({ redoOn: "v01", answeredBy: "v03" }))?.id).toBe("v03");
    expect(slotShown(s({ redoOn: "v02" }))?.id).toBe("v02");
    expect(slotShown(s({}))?.id).toBe("v01");
    expect(slotShown(s({ redoOn: "v02", answeredBy: "v03" }), "v01")?.id).toBe("v01");
    expect(slotShown(s({ pick: undefined }))?.id).toBe("v03");
  });
  it("concepts: the header is about the answer, not the old pick", () => {
    const at = (x: object) => { const c = conceptShown(concept(x)); return c && `${c.round.id}/${c.option.key}`; };
    const pick = { round: 1, roundId: "r1", key: "A" };
    expect(at({ pick })).toBe("r1/A");
    expect(at({ pick, redoOn: "r1/A", answeredBy: "r2" })).toBe("r2/A");
    expect(at({})).toBeUndefined();
    const both = concept({ pick: { round: 2, roundId: "r2", key: "A" }, redoOn: "r2/A", answeredBy: "r1" }); // the answer has two options: none is assumed
    expect(conceptShown(both)).toBeUndefined();
    expect(both.rounds.flatMap((r) => r.options.map((o) => canApprove(both, r, o)))).toEqual([true, true, true]); // the old pick can still be approved
    const plain = concept({ pick }); expect(canApprove(plain, plain.rounds[0], plain.rounds[0].options[0])).toBe(false);
    expect(["r2/A", "r1", "gone"].map((r) => conceptName(concept({}).rounds, r, en as never))).toEqual(["2A", "round 1", "gone"]);
  });
  it("audio: the buttons name the take that was heard, else the answer, else the pick", () => {
    expect(takeShown(audio({ pick: "v01:B" }))).toBe("v01:B");
    expect(takeShown(audio({ pick: "v01:B" }), "v02:A")).toBe("v02:A");
    expect(takeShown(audio({ pick: "v01:B", redoOn: "v01:B", answeredBy: "v02" }))).toBe("v02:A");
    expect(takeShown(audio({}))).toBeUndefined(); // several, none heard
    const h = row(audio({ pick: "v01:B", redoOn: "v01:B", answeredBy: "v02", note: "louder" }));
    for (const x of ["Approve v02 A", "Send back v02 A", "You asked: louder (v01 B). <b>New: v02</b>", en("anim.compare")]) expect(h).toContain(x);
    const none = row(audio({})); expect(none).toContain("disabled"); expect(none).toContain("Send back v02");
    expect(row(audio({ state: "approved", takes: [] }))).toContain(en("action.unapprove")); // its files are gone
  });
  it("a newer version beside an approved one: the page is about the new one, says the old one ships, and offers to keep it", () => {
    const says = (id: string, was: string) => [`<b>New: ${id}</b>. ${was} stays approved and ships until you approve or choose another one.`, `Approve ${id}`, `Send back ${id}`, `Keep ${was}`, en("anim.compare")];
    const line = html(<RedoLine x={{ state: "pending", note: "good hands", newer: "v02", stillApproved: "v01" }} onCompare={noop} />); expect(line).toContain(says("v02", "v01")[0]); expect(line).not.toContain("good hands");
    const both = html(<RedoLine x={{ state: "pending", newer: "v02", stale: { why: "content", files: [] } }} />); for (const x of ["New: v02", en("review.stale.content")]) expect(both).toContain(x);
    expect(slotShown({ pick: "v01", newer: "v02", stillApproved: "v01", versions: ["v01", "v02"].map((id) => ({ id })) } as unknown as AnimSlot)?.id).toBe("v02");
    const c = concept({ pick: { round: 1, roundId: "r1", key: "A" }, newer: "r2", stillApproved: "r1/A" }); expect(conceptShown(c)?.round.id).toBe("r2"); expect(canApprove(c, c.rounds[0], c.rounds[0].options[0])).toBe(false);
    const snd = audio({ pick: "v01:B", newer: "v02", stillApproved: "v01:B" }); for (const x of [...says("v02", "v01 B").slice(0, 1), "Approve v02 A", "Send back v02 A", "Keep v01 B"]) expect(row(snd)).toContain(x);
    expect(shownPick(snd)).toMatchObject({ version: "v02:A" }); expect(shownPick(audio({ pick: "v02:A", newer: "v01", stillApproved: "v02:A" }))).toEqual({}); // several takes: none is assumed
    const gem = ui({ pick: "blue", newer: "teal", stillApproved: "blue" }); expect(cardCandidate(gem)).toBe("teal"); for (const x of says("teal", "blue")) expect(card(gem)).toContain(x);
    const old = html(<ReviewButtons state="pending" shown="v01" isPick keep={{ id: "v01", onKeep: noop }} onApprove={noop} onUnapprove={noop} onRedo={noop} />); expect(old).toContain("Keep v01"); expect(old).not.toContain("Approve");
  });
  it("audio: counts the sounds that do not say what they are for, and says nothing when all do", () => {
    const list = [audio({ id: "a" }), audio({ id: "b", description: "A thump." }), audio({ id: "c", archived: true }), audio({ id: "d", takes: [] })];
    expect(undescribed(list).map((a) => a.id)).toEqual(["a"]);
    expect(html(<Undescribed n={0} />)).toBe(""); expect(html(<Undescribed n={1} />)).toContain(en("audio.undescribedOne"));
    const h = html(<Undescribed n={3} />); expect(h).toContain(en("audio.undescribed", { n: "3" })); expect(h).toContain(en("audio.describe"));
  });

  it("audio: another take of an approved sound goes back to review", () => {
    expect(chooseTake(audio({ state: "approved", pick: "v01:A" }), "v02:A")).toEqual({ state: "pending", pick: "v02:A" });
    expect(chooseTake(audio({ state: "redo", pick: "v01:A" }), "v02:A").state).toBe("redo");
  });
  it("UI items: the card shows and names the answer; approving names the candidate and its files", () => {
    expect([cardCandidate(ui({})), cardCandidate(ui({ pick: "teal" })), cardCandidate(ui({ pick: "blue", redoOn: "blue", answeredBy: "teal" })), cardCandidate(ui({ candidates: undefined }))]).toEqual(["blue", "teal", "teal", undefined]);
    const h = card(ui({ pick: "blue", redoOn: "blue", answeredBy: "teal", note: "too dark" }));
    for (const x of ["Approve teal", "Send back teal", "You asked: too dark (blue). <b>New: teal</b>", en("anim.compare")]) expect(h).toContain(x);
    expect(card(ui({}))).toContain(en("org.pickFirst"));
    expect(card(ui({ candidates: undefined }))).toContain(`↺ ${en("action.sendBack")}<`);
    expect(approveUi(ui({ pick: "blue" }), "teal")).toEqual({ state: "approved", version: "teal", files: ["teal.png"], rev: "t1", seen: ["blue", "teal", "blue.png", "teal.png"] });
    expect(approveUi(ui({ candidates: undefined }), undefined)).toEqual({ state: "approved", files: ["blue.png", "teal.png"], rev: "b1.t1", seen: ["blue.png", "teal.png"] });
  });
});

describe("plugin code inside a game", () => {
  it("a 409 becomes a question; only the answer sends allowInGame", async () => {
    const sent: unknown[] = []; const ok = { added: [], dirs: { dirs: [], env: [], bundled: "" } };
    const post = async (_: string, body: any) => { sent.push(body); if (!body.allowInGame) throw new ApiError('this folder is inside the game "g": a plugin runs its code', 409); return ok; };
    expect(await addPluginFolder(post, "/games/g")).toEqual({ ask: 'this folder is inside the game "g"' });
    expect(await addPluginFolder(post, "/games/g", true)).toEqual({ done: ok });
    expect(sent).toEqual([{ dir: "/games/g" }, { dir: "/games/g", allowInGame: true }]);
    await expect(addPluginFolder(async () => { throw new ApiError("no manifest", 400); }, "/x")).rejects.toThrow("no manifest");
  });
  it("the question names the folder; a blocked plugin offers it on its card", () => {
    const q = html(<InGameConfirm dir="/games/g" why="inside g" onAllow={noop} onCancel={noop} />);
    for (const x of ["/games/g", "inside g", en("plugins.inGameAllow"), en("app.cancel")]) expect(q).toContain(x);
    const p = { id: "x", names: {}, name: { en: "X" }, version: "1", dir: "/games/g/x", source: "external", status: "error", error: "blocked", enabled: true, tools: [], adapters: [], skills: [], routes: 0, settings: [] } as unknown as PluginInfo;
    const card = (x: PluginInfo) => html(<PluginCard p={x} onChanged={noop} onAllowed={async () => {}} />);
    expect(card({ ...p, inGame: "g" })).toContain(en("plugins.inGameReview"));
    expect(card(p)).not.toContain(en("plugins.inGameReview"));
  });
});

describe("image viewer tools", () => {
  it("knows a project file at the root and under the folder of the online demo", () => {
    expect(studioFile("/files/g/art/a%20b.png?x=1")).toEqual({ pid: "g", path: "art/a b.png" });
    expect(studioFile("/some/repo/files/g/a.png", "/some/repo/")).toEqual({ pid: "g", path: "a.png" });
    expect(studioFile("/other/files/g/a.png", "/some/repo/")).toBeNull();
    expect(studioFile("/some/repo/files/g/a.png")).toBeNull();
    expect(studioFile("/files/g/a.mp3")).toBeNull();
  });
});

describe("a map", () => {
  const map: MapItem = { id: "marsh", names: { en: "Marsh" }, state: "pending", image: "/files/g/maps/marsh.png", path: "maps/marsh.png", files: ["maps/marsh.png"], rev: "a" };
  const view = (x: Partial<MapItem>) => html(<MapView m={{ ...map, ...x }} pid="g" onStatus={noop} />);
  it("is approved, sent back and reopened like other assets", () => {
    for (const k of ["action.approve", "action.sendBack"]) expect(view({})).toContain(en(k));
    expect(view({ state: "approved" })).toContain(en("action.unapprove"));
    const redo = view({ state: "redo", note: "darker" }); expect(redo).toContain("darker"); expect(redo).toContain(en("review.askPlaceholder")); expect(redo).not.toContain(en("action.sendBack"));
    expect(view({ files: [] })).not.toContain(en("action.approve")); // nothing to look at
  });
  it("stays in a filtered list after it was sent back, so the note can be written", () => {
    const back: MapItem = { ...map, state: "redo" };
    expect(inFilter(map, "pending")).toBe(true); expect(inFilter(back, "pending")).toBe(false); expect(inFilter(back, "pending", "marsh")).toBe(true);
    expect(inFilter({ ...map, state: "approved" }, "pending", "marsh")).toBe(false); // done: the next one comes up
  });
  it("says when the file was replaced after an approval or a request", () => {
    expect(view({ stale: { why: "content", files: map.files! } })).toContain(en("review.stale.content"));
    const h = view({ note: "darker", answeredBy: "file-1" }); expect(h).toContain(en("review.newer", { id: en("maps.replaced") })); expect(h).not.toContain("file-1");
  });
});
