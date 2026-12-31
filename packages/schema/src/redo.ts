// The redo loop: a version is sent back with a note, a newer one answers it (docs/contract.md "Notes and redo").
// Plain functions without Node or browser APIs: the server and the online demo use the same ones.
import type { AudioItem, ConceptOption, ConceptRound, ReviewState, UiComponent } from "./index.ts";

/** One review decision as the overlay stores it. `state` stays "redo" after an answer: the answer is read from the files, never written. */
export interface Decision {
  state?: ReviewState; note?: string;
  /** the version that was sent back; "" = there was none yet. Absent in overlays written before this field: such an item stays redo until the person decides. */
  redoOn?: string;
  /** what existed when it was sent back, so an older request on v01 is not answered by a v02 the person had already seen. Absent (a seed): everything after `redoOn` answers. */
  redoSeen?: string[];
  /** the version that had answered, or stood new beside the approved one, when the person last changed the note: the text is then theirs about that version, not the finished request or the remark on the approved one */
  noteFor?: string;
  /** the remark on the approved version while `note` is about another one (with `ok`) */
  approvedNote?: string;
  /** what an approval was given for. With `state: "redo"`: the picked version is still approved, a newer one was sent back. Absent (a seed, an overlay written before this field) until the server has seen the files: the first content it finds is taken as approved. */
  ok?: Approved;
}
/** The files of an approved version as they were: studio path → "<bytes> <mtime ms> <content hash> <ctime ms>", or "" when it could not be read. */
export interface Approved {
  files: Record<string, string>;
  /** fps, anchor, clip and loop of an animation version, as JSON */
  play?: string;
  /** the versions the person could have looked at when they approved: one that is not in here is new. Absent (an overlay written before this field) until the server has read the versions: those are taken as looked at. */
  seen?: string[];
  /** the first file of those versions as it was: "<size, times and hash as in `files`> <file name>". Other content under the same id (a version that was deleted and its number used again) was not looked at. */
  seenAs?: Record<string, string>;
}
/** A version of an item, oldest first in a list. `also`: its files, for items whose version ids appear only once there are several. `file`: its first file (studio path). */
export interface Ver { id: string; also?: string[]; file?: string }

/** `v` is `ref` or holds it ("r1" holds "r1/A", "v01" holds "v01:A"). */
export const holds = (v: string, ref: string) => ref === v || ref.startsWith(`${v}/`) || ref.startsWith(`${v}:`);

/**
 * Does the approval of `pick` outlive this request? Yes when the request is about another version: the person did not take back
 * what they had approved, so the game keeps it until something else is approved.
 */
export const keepsApproval = (redoOn: string | undefined, pick: string | undefined): pick is string => !!redoOn && !!pick && !holds(redoOn, pick);

/** The newest version that is not in `seen`. */
const newest = (all: Ver[], seen: string[]): string | undefined => all.filter((v) => ![v.id, ...(v.also ?? [])].some((x) => seen.includes(x))).at(-1)?.id;
/** The newest version made since the approval of `pick` that nobody has looked at. The approved one is never new, also when its files were away for a while. */
export const newerThan = (seen: string[], versions: Ver[], pick: string | undefined): string | undefined => newest(versions.filter((v) => !pick || !holds(v.id, pick)), seen);
/** What an approval records as looked at: of the versions there are `now`, those the page listed (not sent = all of them). */
export const lookedAt = (now: string[], listed: unknown): string[] => (Array.isArray(listed) ? now.filter((id) => listed.includes(id)) : now);

/** What the API shows of a redo: the version sent back and, once there is one, the newest version made since. */
export function redoAnswer(o: Decision | undefined, versions: () => Ver[]): { redoOn?: string; answeredBy?: string; noteFor?: string } {
  if (o?.state !== "redo" || o.redoOn === undefined) return {};
  const all = versions(); const seen = o.redoSeen; const at = all.findIndex((v) => holds(v.id, o.redoOn!));
  const answer = seen ? newest(all, seen) : o.redoOn && at < 0 ? undefined : all.slice(at + 1).at(-1)?.id;
  return { ...(o.redoOn ? { redoOn: o.redoOn } : {}), ...(answer ? { answeredBy: answer } : {}), ...(answer && o.noteFor === answer ? { noteFor: o.noteFor } : {}) };
}

/** The body of a status call. `state` left out with a `note`: change the note only. An approval names what was on screen: `version` (audio: also `pick`), with its `files` and `rev`, and may list every version the page had (`seen`). */
export interface StatusCall { state?: unknown; note?: unknown; version?: unknown; pick?: unknown; files?: unknown; rev?: unknown; seen?: unknown; /** a line to put after the open note, instead of `note` */ addNote?: unknown }
export const isNamed = (v: unknown) => v !== undefined && v !== null && v !== "";
/** `{note}` without `state`: a page that was loaded before the state changed can save a note without undoing that. */
export const noteOnly = (b: StatusCall | undefined): boolean => b?.state === undefined && typeof b?.note === "string" && b.pick === undefined;
/** The call changes at most the note: it names no state, or it approves what is approved already without naming anything. */
export const keepsState = (b: StatusCall, was: ReviewState): boolean =>
  noteOnly(b) || (b.state === "approved" && was === "approved" && !isNamed(b.version) && b.pick === undefined && b.files === undefined && b.rev === undefined);
/** What a note is about, before a call changes it. */
export interface NoteWas { state?: ReviewState; note?: string; redoOn?: string; answeredBy?: string; noteFor?: string; newer?: string; stillApproved?: string; approvedNote?: string }
export function saveNote(o: { note?: string; noteFor?: string; approvedNote?: string }, b: StatusCall, was?: NoteWas): { note?: string } {
  if (b.note === undefined) return {};
  o.note = String(b.note); markNote(o, was);
  return { note: o.note };
}
/** Remember that the note was changed after a newer version answered it, or while a new one stood beside the approved one, whose remark is set aside. */
export function markNote(o: { note?: string; noteFor?: string; approvedNote?: string }, was?: NoteWas): void {
  if (!was || (o.note ?? "") === (was.note ?? "")) return;
  if (was.answeredBy) o.noteFor = was.answeredBy;
  else if (was.newer) {
    if (was.approvedNote === undefined && !o.note?.trim()) return; // the remark itself was erased
    o.approvedNote = was.approvedNote ?? was.note ?? ""; o.noteFor = was.newer;
  } else if (!was.redoOn) { delete o.noteFor; delete o.approvedNote; }
}
/** The note after a decision about version `on` that brings none. A remark on the approved version is no request for another one and does not move to it; a note about the new version does not stay on the approved one. */
export function noteAfter(state: unknown, was: NoteWas, on: string | undefined): string | undefined {
  const its = !!was.noteFor && !!on && holds(was.noteFor, on);
  if (state === "approved") {
    if (was.state === "approved") return was.note;
    if (was.stillApproved && on === was.stillApproved) return was.approvedNote ?? (was.newer ? was.note : "");
    return was.stillApproved && was.newer && its ? was.note : "";
  }
  if (state !== "redo" || !was.newer || its) return was.note;
  return on && (was.stillApproved ? holds(on, was.stillApproved) : !holds(was.newer, on)) ? was.approvedNote ?? was.note : "";
}
/** The remark on the approved version when another one is sent back; undefined = none, or it was sent along as the request. `note`: the one the item has now. */
export const setAside = (was: NoteWas, note: string | undefined): string | undefined =>
  was.approvedNote ?? (was.newer || (was.state === "approved" && note !== undefined && note !== was.note) ? was.note : undefined);
/**
 * `addNote` turned into the whole `note`: put after what is written now, so a note saved a moment before is not lost.
 * An answered request is finished: its text is not carried on, unless the person has changed it since the answer came.
 * Nor is a remark on the approved version, when the call is about the new one beside it.
 */
export function withAddedNote<T extends StatusCall>(b: T, was: NoteWas): T {
  if (typeof b?.addNote !== "string" || b.note !== undefined) return b;
  const kept = was.newer ? noteAfter(b.state, was, String([b.version, b.pick].find(isNamed) ?? was.newer)) : was.answeredBy && was.noteFor !== was.answeredBy ? "" : was.note;
  const add = b.addNote.trim(), old = kept?.trim() ?? "";
  return { ...b, note: !old || !add ? old || add : old.includes(add) ? old : `${old}\n${add}` };
}
/** The person's review note as one line for an agent: which version it is about and whether a newer one answers it. `what`: the part of the item. */
export function reviewNote(x: { note?: string; redoOn?: string; answeredBy?: string; noteFor?: string; newer?: string; stillApproved?: string }, what = ""): string[] {
  const isNew = x.newer ? [`review: ${what ? `${what} ` : ""}${x.newer} is new and waits for the person${x.stillApproved ? `, ${x.stillApproved} stays approved` : ""}`] : [];
  const text = x.note?.trim(); if (!text && !x.redoOn) return isNew;
  const own = !!text && !!x.noteFor && (x.newer ? true : x.noteFor === x.answeredBy);
  const on = [what, own ? x.noteFor : x.redoOn ?? (x.newer && x.stillApproved)].filter(Boolean).join(" ");
  const stands = own ? "written after this version came, waits for the person" : x.answeredBy ? `answered by ${x.answeredBy}, which waits for the person` : x.redoOn ? "sent back, not answered yet" : "";
  return [...isNew, `review note${on ? ` on ${on}` : ""}${stands ? ` (${stands})` : ""}: ${text ? text.slice(0, 4000).replace(/\r?\n/g, "\n  ") : "(none)"}`];
}
/** What a version shows: its files (studio paths) and their revision, which changes when one is overwritten. The API gives both, an approval sends them back. */
export interface OnScreen { files: string[]; rev: string }
/** Of a UI item: the files of one candidate, or all of them. */
export const uiOnScreen = (c: UiComponent, cand?: string): OnScreen => {
  const vs = c.variants.filter((v) => !cand || v.candidate === cand);
  return { files: vs.map((v) => v.path), rev: vs.map((v) => v.rev ?? "").sort().join(".") };
};
/** Why an approval is refused that does not say what was on screen, or says something else than what is there `now`; undefined = it is the same. */
export function refuseUnseen(what: string, b: StatusCall, now: OnScreen): { status: 400 | 409; error: string } | undefined {
  if (b.seen !== undefined && (!Array.isArray(b.seen) || b.seen.some((x) => typeof x !== "string"))) return { status: 400, error: "seen must be a list of versions" };
  if (b.files === undefined || typeof b.rev !== "string") return { status: 409, error: `say which files of ${what} to approve: send "files" (every path that was on screen) and "rev", as the API gave them ("note" without "state" changes only the note)` };
  if (!Array.isArray(b.files) || b.files.some((x) => typeof x !== "string")) return { status: 400, error: "files must be a list of paths" };
  const seen = new Set(b.files as string[]); const paths = new Set(now.files);
  if (seen.size !== paths.size || [...paths].some((p) => !seen.has(p))) return { status: 409, error: `the files of ${what} are not the ones you were looking at any more: check them and approve again` };
  return b.rev === now.rev ? undefined : { status: 409, error: `the files of ${what} were overwritten after you opened them: check them and approve again` };
}

/**
 * Why an approval that names no version is refused; undefined = it stands for `pick`, the version chosen in the studio.
 * The newest version is never assumed: the person may not have seen it.
 */
export function refuseUnnamed(what: string, x: { answeredBy?: string; newer?: string }, pick: string | undefined, note: unknown): string | undefined {
  if (x.answeredBy && !(pick && holds(x.answeredBy, pick))) return `${what} has ${x.answeredBy}, made for your note: open it and approve the version you want`;
  if (x.newer) return `${what} has ${x.newer}, which is new: open it and approve the version you want`;
  if (!pick) return `say which version of ${what} to approve ("version"): none is chosen, and the newest may not be the one that was looked at`;
  // what a page that was loaded before the item changed sends when it saves a note
  if (note) return `${what} is not approved any more: send "note" without "state" to change only the note, or name the "version" to approve`;
  return undefined;
}

/** Find a concept round or option: "r2", "r2/A", or the short form of the @ chips, "r2A". */
export function conceptRef(rounds: ConceptRound[], ref: string): { round: ConceptRound; option?: ConceptOption; ref: string } | undefined {
  const whole = rounds.find((r) => r.id === ref); if (whole) return { round: whole, ref };
  for (const form of [(r: ConceptRound, k: string) => `${r.id}/${k}`, (r: ConceptRound, k: string) => `r${r.round}${k}`])
    for (const round of rounds) { const option = round.options.find((o) => form(round, o.key) === ref); if (option) return { round, option, ref: `${round.id}/${option.key}` }; }
  return undefined;
}

/** Pick ids an audio item accepts: "<version>:<take>" for versioned takes (version read from the take's path), the bare id otherwise. Build outputs are not picks. */
export function audioPickIds(a: Pick<AudioItem, "takes">): string[] {
  return a.takes.filter((t) => !t.id.startsWith("build:")).map((t) => {
    const v = /(?:^|\/)(v\d+)\/[^/]+$/.exec(t.path)?.[1];
    return v ? `${v}:${t.id}` : t.id;
  });
}
export const audioVersions = (a: Pick<AudioItem, "takes">): Ver[] => [...new Set(audioPickIds(a).map((x) => x.split(":")[0]))].map((id) => ({ id }));
/** Studio path of a take ("v02:A") or of a whole version ("v02": its folder). */
export function audioPath(a: Pick<AudioItem, "takes">, ref: string): string | undefined {
  const ids = audioPickIds(a); const takes = a.takes.filter((t) => !t.id.startsWith("build:"));
  const one = takes[ids.indexOf(ref)]; if (one) return one.path;
  const first = takes[ids.findIndex((x) => holds(ref, x))]; return first?.path.replace(/\/[^/]*$/, "");
}

/** Candidates of a UI item, oldest first. An item with one set of files has no versions; its files are what a later candidate is compared with. */
export const uiVersions = (c: UiComponent): Ver[] => [...(c.candidates ?? [])].sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""))
  .map((k) => { const also = c.variants.filter((v) => v.candidate === k.id).map((v) => v.path); return { id: k.id, also, file: also[0] }; });
export const uiSeen = (c: UiComponent) => [...uiVersions(c).map((v) => v.id), ...c.variants.map((v) => v.path)];
export const candidatePath = (c: UiComponent, id: string) => c.variants.find((v) => v.candidate === id)?.path;
