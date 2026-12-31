#!/usr/bin/env python3
"""concept-art: generate concept rounds, maps and UI parts for a game in AssetCrew.

    python3 concept_art.py concept <entity> --prompt "..." [--option "A idea" --option "B idea" | --n 3] [--ref r1/A]
    python3 concept_art.py concept <entity> --prompt "..." --turnaround [--ref r2/A]
    python3 concept_art.py concept <entity> --from-file a.png --from-file b.png [--prompt "..."] [--model "my paint app"]
    python3 concept_art.py map <id> --prompt "..." [--ref maps/<id>.webp] [--replace]
    python3 concept_art.py ui <group>/<name> --prompt "..." [--replace]
    python3 concept_art.py rules                      # style prompt + rules to check outputs against
    python3 concept_art.py sheet <entity> [--round r2] --out /tmp/sheet.jpg

Results land at the layout paths of the game (docs/sync.md): `entities/<id>/concept/r<N+1>/<KEY>.webp` + `round.json`,
`maps/<id>.webp`, `ui/<group>/<name>.webp`. A concept round is never overwritten. Run with --dry-run first: it prints
the prompts, the gate result, where files go and the estimated cost, and calls nothing. --from-file files pictures you
already have as the options of the round: no provider, no key, no cost.
Needs: python3 (3.9+). Optional: ffmpeg (contact sheets), cwebp (exact crop when a size is not a multiple of 16).
"""
from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import os
import re
import shlex
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True  # no __pycache__ next to the scripts (they live in the repo)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import providers  # noqa: E402
import studio  # noqa: E402
from studio import die  # noqa: E402

KEYS = "ABCDEFGHIJKL"
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")

FRAMES = {
    "character": "Character concept art: one full-body figure, three-quarter front view, centered with space "
                 "around it, on a plain softly lit backdrop with a faint ground shadow, no scenery.",
    "prop": "Prop concept art: one object, three-quarter top-down view, centered with space around it, on a "
            "plain softly lit backdrop with a faint ground shadow, no scenery.",
    "building": "Building concept art: one structure, three-quarter top-down view, centered with space around "
                "it, on a plain softly lit backdrop with a faint ground shadow, no scenery.",
    "map": "Game level background: a full-bleed top-down three-quarter view of the whole scene, readable paths and build "
           "spots, no UI, no characters.",
    "ui": "One game UI element, isolated, front view, centered on a plain flat backdrop, no text.",
    "none": "",
}
TURNAROUND = ("Character turnaround sheet: the same character drawn four times side by side at the same scale (front, "
              "three-quarter, side and back views), full body, evenly spaced on one plain backdrop, identical design and "
              "colors in every view, no text or labels.")
REF_KEEP = ("Follow the reference image: keep its design, colors, proportions, costume, backdrop and framing unless the "
            "prompt changes them.")


def frame_for_kind(kind: str) -> str:
    k = kind.lower()
    if re.search(r"hero|char|enemy|unit|boss|npc|creature|monster|villain|pet|mob", k):
        return "character"
    if re.search(r"tower|build|house|shrine|castle|struct", k):
        return "building"
    if re.search(r"prop|item|weapon|object|loot", k):
        return "prop"
    if re.search(r"map|level|stage|world", k):
        return "map"
    if re.search(r"\bui\b|hud|icon|button", k):
        return "ui"
    return "none"


def yaml_flow(s: str, i: int = 0):
    """One YAML value in flow style ({ }, [ ], quoted or plain text) from position i: (value, position after it)."""
    ws = lambda j: j + len(s[j:]) - len(s[j:].lstrip())
    i = ws(i)
    if s[i:i + 1] in ("{", "["):
        close = "}" if s[i] == "{" else "]"
        pairs, i = [], ws(i + 1)
        while s[i:i + 1] != close:
            key, i = yaml_flow(s, i); val, i = None, ws(i)
            if s[i:i + 1] == ":":
                val, i = yaml_flow(s, i + 1); i = ws(i)
            pairs.append((key, val))
            if s[i:i + 1] == ",":
                i = ws(i + 1)
            elif s[i:i + 1] != close:
                raise ValueError("not a flow list or map")
        return (dict(pairs) if close == "}" else [k for k, _ in pairs]), i + 1
    m = re.compile(r"""("(?:\\.|[^"\\])*"|'(?:[^']|'')*')|(?:[^,:\[\]{}]|:(?=[^\s,\[\]{}]))*""").match(s, i)
    return m.group(0)[1:-1] if m.group(1) else m.group(0).strip(), m.end()


def yaml_kinds(path: Path) -> list[dict] | None:
    """The `kinds:` list of a project.yaml, for a game without the `assetcrew` command: id, page and representation of each.
    None when it is written in a way this small reader does not know."""
    def whole(s: str):
        val, end = yaml_flow(s)
        if s[end:].strip():
            raise ValueError("more text after the value")
        return val
    bare = lambda ln: re.sub(r"""("(?:\\.|[^"\\])*"|'[^']*')|(?:^|\s)#.*$""", lambda m: m.group(1) or "", ln).rstrip()
    lines = [b for b in map(bare, path.read_text("utf-8").splitlines()) if b]
    if lines and lines[0].startswith("{"):
        return None
    start = next((i for i, b in enumerate(lines) if re.match(r"kinds\s*:(\s|$)", b)), None)
    if start is None:
        return []
    head, body = lines[start].split(":", 1)[1].strip(), list(itertools.takewhile(re.compile(r"[\s\]}]|-(\s|$)").match, lines[start + 1:]))
    try:
        if head:
            kinds = [] if head in ("~", "null") else whole(" ".join([head, *body]))
        else:
            col = lambda b: len(b) - len(b.lstrip())
            items: list[list[str]] = []
            for b in body:
                if col(b) == col(body[0]):
                    if b.strip()[0] != "-":
                        return None
                    items.append([]); b = b.replace("-", " ", 1)
                if b.strip():
                    items[-1].append(b)
            kinds = []
            for it in items:
                if it and re.match(r"""\s*["']?\w+["']?\s*:(\s|$)""", it[0]):
                    keys = [b.split(":", 1) for b in it if col(b) == col(it[0]) and ":" in b]
                    kinds.append({k.strip(" \"'"): whole(v) for k, v in keys if k.strip(" \"'") in ("id", "page", "representation")})
                else:
                    kinds.append(whole(" ".join(it)))
        kinds = [k if isinstance(k, dict) else {"id": k} for k in kinds] if isinstance(kinds, list) else None
    except (ValueError, TypeError):
        return None
    return kinds if kinds is not None and all(isinstance(k.get("id"), str) and re.match(r"[^&*!|>]", k["id"]) for k in kinds) else None


def check_kind(proj: studio.Project, entity: str, asked: str | None, stored: str | None):
    """Stop on a --kind the project does not have. A project that declares no kinds takes any: a new one becomes a kind (docs/import.md).
    The kinds come from `assetcrew project which`, else from the files in the game."""
    known, unread = proj.info.get("kinds"), None
    if known is None:
        known = []
        for f in dict.fromkeys((proj.root / "project.yaml", proj.base_dir / "project.yaml")):
            found = yaml_kinds(f) if f.is_file() else []
            unread = f if found is None else unread
            known += [{**k, "declared": True} for k in found or []]
    # maps, UI parts and sounds have pages of their own: an entity of such a kind would show up on none
    pages = {k["id"] for k in known if k.get("page") not in (None, "entities") or k.get("representation") == "audio"}
    declared = list(dict.fromkeys(k["id"] for k in known if k.get("declared") and k["id"] not in pages))
    used = [k["id"] for k in known if not k.get("declared") and k["id"] not in pages]
    for f in sorted((proj.base_dir / "entities").glob("*/entity.json")):
        try:
            k = json.loads(f.read_text("utf-8")).get("kind")
        except (OSError, ValueError, AttributeError):
            continue
        if isinstance(k, str) and k:
            used.append(k)
    used = [k for k in dict.fromkeys(used) if k not in declared]
    if asked and asked not in declared + used:
        if asked in pages:
            die(f"--kind {asked}: that kind is for maps, UI or audio, which are not entities."
                + (f" Kinds for an entity: {', '.join(declared + used)}" if declared + used else ""))
        if unread:
            print(f"note: could not read the kinds in {unread}, so --kind {asked} is not checked", file=sys.stderr)
        elif declared:
            die(f"--kind {asked}: the project has no such kind. Its kinds: {', '.join(declared + used)}")
        else:
            print(f"note: {asked} is a new kind" + (f" (in use: {', '.join(used)})" if used else "")
                  + "; the project declares none for entities, so the studio shows it as a new group", file=sys.stderr)
    kind = stored or asked
    if kind and declared and not unread and kind not in declared:
        print(f"warning: {entity if stored else 'the new entity'} has kind {kind}, which project.yaml does not declare "
              f"(declared: {', '.join(declared)})", file=sys.stderr)


def image_size(p: Path) -> tuple[int, int] | None:
    """Width and height of a PNG, WebP or JPEG file, read from its header."""
    try:
        return header_size(p.read_bytes())
    except (struct.error, IndexError):  # cut off
        return None


def image_type(b: bytes) -> str | None:
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp"
    return "jpg" if b[:3] == b"\xff\xd8\xff" else None


def header_size(b: bytes) -> tuple[int, int] | None:
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return struct.unpack(">II", b[16:24])
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        c = b[12:16]
        if c == b"VP8 ":
            w, h = struct.unpack("<HH", b[26:30]); return w & 0x3FFF, h & 0x3FFF
        if c == b"VP8L":
            v = int.from_bytes(b[21:25], "little"); return (v & 0x3FFF) + 1, ((v >> 14) & 0x3FFF) + 1
        if c == b"VP8X":
            return int.from_bytes(b[24:27], "little") + 1, int.from_bytes(b[27:30], "little") + 1
    if b[:2] == b"\xff\xd8":
        i = 2
        while i < len(b) - 9:
            if b[i] != 0xFF:
                i += 1; continue
            marker, ln = b[i + 1], struct.unpack(">H", b[i + 2:i + 4])[0]
            if marker in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">HH", b[i + 5:i + 9]); return w, h
            i += 2 + ln
    return None


def parse_size(s: str | None) -> tuple[int, int] | None:
    if not s:
        return None
    m = re.match(r"^(\d+)x(\d+)$", s)
    if not m:
        die(f"--size must look like 1024x1024, got {s}")
    return int(m.group(1)), int(m.group(2))


def snap16(n: int) -> int:
    return (n + 15) // 16 * 16


def crop_exact(path: Path, w: int, h: int) -> bool:
    """Center-crop an image to w x h (cwebp, else ffmpeg with libwebp). False when no tool can do it."""
    got = image_size(path)
    if not got or got == (w, h):
        return True
    x, y = max(0, (got[0] - w) // 2), max(0, (got[1] - h) // 2)
    tmp = path.with_suffix(".crop.webp")
    cmds = []
    if shutil.which("cwebp"):
        cmds.append(["cwebp", "-quiet", "-q", "92", "-crop", str(x), str(y), str(w), str(h), str(path), "-o", str(tmp)])
    if shutil.which("ffmpeg"):
        cmds.append(["ffmpeg", "-v", "error", "-y", "-i", str(path), "-vf", f"crop={w}:{h}:{x}:{y}", "-c:v", "libwebp", "-quality", "92", str(tmp)])
    for c in cmds:
        if subprocess.run(c, capture_output=True, stdin=subprocess.DEVNULL).returncode == 0 and tmp.exists():
            tmp.replace(path); return True
    return False


# ------------------------------------------------------------------------------------------------------------------- core
def join_option(prompt: str, option: str) -> str:
    p = prompt.strip()
    return f"{p.rstrip('.;, ')}. {option.strip()}" if option and option.strip() else p


def build_prompt(style: str, frame: str, subject: str, refs: bool, keep_ref: bool, extra: str = "") -> str:
    parts = [style, frame, REF_KEEP if refs and keep_ref else "", subject.strip(), extra.strip()]
    return " ".join(p.strip() for p in parts if p and p.strip())


def resolve_refs(proj: studio.Project, entity: str | None, refs: list[str]) -> list[Path]:
    out = []
    for r in refs:
        m = re.match(r"^r(\d+)/([A-Za-z])$", r)
        if m and entity:
            d = proj.base_dir / "entities" / entity / "concept" / f"r{m.group(1)}"
            hits = [p for p in d.glob(f"{m.group(2).upper()}.*") if p.suffix.lower() in (".png", ".webp", ".jpg", ".jpeg")]
            if not hits:
                die(f"reference {r}: no image in {proj.rel(d)}")
            out.append(hits[0]); continue
        p = Path(r)
        for cand in (p, proj.root / r, proj.base_dir / r):
            if cand.is_file():
                out.append(cand.resolve()); break
        else:
            die(f"reference not found: {r} (use r<N>/<KEY> for this entity's rounds, or a path)")
    return out


MAX_FILE_MB = 50


def read_files(files: list[str], refs: list[Path]) -> list[providers.Image]:
    """--from-file: the pictures as they are, checked. Only the file name is ever printed; no path is recorded."""
    digest = lambda b: hashlib.sha256(b).hexdigest()
    seen = {digest(r.read_bytes()): "a --ref" for r in refs}
    out = []
    for f in files:
        p = Path(f)
        if not p.is_file():
            die(f"--from-file {f}: no such file, or not a regular file")
        if p.stat().st_size > MAX_FILE_MB * 1024 * 1024:
            die(f"--from-file {p.name}: larger than {MAX_FILE_MB} MB")
        data = p.read_bytes()
        kind, size = image_type(data), image_size(p)
        if not kind:
            die(f"--from-file {p.name}: not a PNG, WebP or JPEG picture")
        if not size or 0 in size:
            die(f"--from-file {p.name}: cannot read the picture's size; the file looks damaged")
        if (same := seen.get(digest(data))):
            die(f"--from-file {p.name}: the same picture as {same}")
        seen[digest(data)] = p.name
        # the name can lie about the format (a WebP saved as .png): the content decides
        ext = "jpeg" if kind == "jpg" and p.suffix.lower() == ".jpeg" else kind
        out.append(providers.Image(data, ext, 0.0, "", {"size": f"{size[0]}x{size[1]}"}))
    return out


def run_gate(subjects: list[str], fulls: list[str], rules: list[str], style: str, force: bool):
    errs, warns = [], []
    for s, f in zip(subjects, fulls):
        e, w = studio.gate_prompt(s, f, rules, style)
        errs += e; warns += w
    for w in dict.fromkeys(warns):
        print(f"gate warning: {w}", file=sys.stderr)
    if errs:
        for e in dict.fromkeys(errs):
            print(f"gate: {e}", file=sys.stderr)
        if not force:
            die("prompt gate failed (fix the prompt, or --force if you are sure)")


def usd(cost: float | None) -> str:
    return "cost unknown" if cost is None else f"${cost:.4f}"


def log_charges(args, proj: studio.Project, results: list, outs: list[str]):
    """One cost line per charge, also for a picture that did not arrive."""
    for im, out in zip(results, outs):
        if isinstance(im, providers.Image) or im.charged:
            studio.log_cost(studio.cost_log_path(args.cost_log, proj), im.model, im.cost, out)


def missing_text(m: providers.Missing) -> str:
    return m.error + (f"\n     it is paid for: download it from {m.url} and file it with --from-file" if m.url
                      else f"\n     it was charged ({usd(m.cost)}) and is in the cost log" if m.charged else "")


def generate(args, jobs: list[dict], size: tuple[int, int]):
    """The provider and one Image or Missing per job. Stops only when there is no picture and no charge to log."""
    prov = providers.get(args.provider)
    w, h = snap16(size[0]), snap16(size[1])
    try:
        imgs = prov.generate(jobs, w, h, args.model)
    except providers.ProviderError as e:
        die(str(e))
    if not any(isinstance(im, providers.Image) or im.charged for im in imgs):
        die(imgs[0].error)
    if (w, h) != size:
        tmpd = Path(tempfile.mkdtemp(prefix="concept-art-"))
        for i, im in enumerate(imgs):
            if isinstance(im, providers.Missing):
                continue
            why = f"install cwebp to crop to exactly {size[0]}x{size[1]}"
            try:  # the picture is paid for: a crop that fails (a full disk) must not lose it
                p = tmpd / f"{i}.{im.ext}"; p.write_bytes(im.data)
                if crop_exact(p, *size):
                    im.data = p.read_bytes(); continue
            except OSError as e:
                why = f"could not crop: {e}"
            print(f"note: kept {w}x{h} ({why})", file=sys.stderr)
        shutil.rmtree(tmpd, ignore_errors=True)
    return prov, imgs


def check_entity(proj: studio.Project, entity: str, round_id: str, keys: list[str]):
    if not proj.id:
        print("check: no project id (pass --project); skipped the studio check"); return
    d = studio.http_json(f"{proj.server}/api/p/{proj.id}/entities/{entity}")
    if d is None:
        print(f"check: studio not reachable at {proj.server}; start it and open {proj.id} / {entity}, or run "
              f"`assetcrew entity ls --project {proj.id} | grep {entity}`"); return
    rounds = (d.get("concept") or {}).get("rounds") or []
    last = next((r for r in rounds if r.get("id") == round_id), None)
    if not last:
        print(f"check FAILED: the studio does not list {round_id} for {entity}; the path does not match the layout"); sys.exit(3)
    n = len(last.get("options") or last.get("candidates") or [])
    print(f"check ok: studio lists {entity} {round_id}" + (f" with {n} options" if n else "") + f" (expected {len(keys)})")


def cmd_concept(args, proj: studio.Project, design: dict | None, src: str):
    if not ID_RE.match(args.id):
        die(f"bad entity id {args.id!r}: letters, digits, _ . - and starting with a letter or digit")
    edir = proj.base_dir / "entities" / args.id
    meta_p = edir / "entity.json"
    meta = json.loads(meta_p.read_text("utf-8")) if meta_p.exists() else None
    if meta is None and not args.kind:
        die(f"{args.id} is a new entity: pass --kind (one of the project's kinds) and --name")
    stored = (meta or {}).get("kind")
    check_kind(proj, args.id, args.kind, stored)
    kind = stored or args.kind or ""
    frame_id = args.frame or frame_for_kind(kind)
    if frame_id == "none" and args.prompt and not args.frame and not args.turnaround:
        print(f"note: no framing text goes with kind {kind or '(none)'}; choose one with --frame "
              f"{'|'.join(f for f in FRAMES if f != 'none')}", file=sys.stderr)
    frame = TURNAROUND if args.turnaround else FRAMES.get(frame_id, "")
    style = "" if args.no_style else studio.style_prompt(design)
    refs = resolve_refs(proj, args.id, args.ref or [])
    files = read_files(args.from_file or [], refs)
    if files and args.option and len(args.option) != len(files):
        die(f"{len(files)} --from-file and {len(args.option)} --option: give one --option per file, in the same order, or none")
    options = args.option or [""] * (len(files) or args.n)
    if len(options) > len(KEYS):
        die(f"at most {len(KEYS)} options per round")
    prompt = args.prompt or ""
    subjects = [join_option(prompt, o) for o in options]
    fulls = [build_prompt(style, frame, s, bool(refs), not args.no_keep_ref) for s in subjects]
    rules = studio.design_rules(design)
    if not files:
        run_gate(subjects, fulls, rules, style, args.force)

    rounds = [int(m.group(1)) for p in (edir / "concept").glob("r*") if (m := re.match(r"^r(\d+)$", p.name)) and p.is_dir()] if (edir / "concept").is_dir() else []
    rn = max(rounds, default=0) + 1
    size = parse_size(args.size) or ((1536, 768) if args.turnaround else (1024, 1024))
    keys = list(KEYS[:len(options)])
    model_label = args.model if files else providers.get(args.provider).resolve(args.model)[1]
    est = providers.RUNWARE_MODELS.get(args.model or "default", (None, None, None))[2] if args.provider == "runware" and not files else None
    out_dir = edir / "concept" / f"r{rn}"
    if files:
        print(f"model: {model_label or 'not given (--model)'}  no provider call, no cost")
        for k, im, f in zip(keys, files, args.from_file):
            print(f"[{k}] {Path(f).name}  {im.info['size']}")
    else:
        print(f"style: {'off' if args.no_style else (src or 'none found')}  frame: {'turnaround' if args.turnaround else frame_id}  "
              f"model: {model_label} ({args.provider})  size: {size[0]}x{size[1]}")
    for k, f in zip(keys, fulls if prompt else []):
        print(f"\n[{k}] {f}")
    print(f"\n→ {proj.rel(out_dir)}/" + (", ".join(f"{k}.{im.ext}" for k, im in zip(keys, files)) if files else f"{{{','.join(keys)}}}.webp") + " + round.json"
          + (f"   refs: {', '.join(proj.rel(r) for r in refs)}" if refs else "")
          + (f"   est. ${est * len(keys):.4f}" + (" (+ more with references)" if refs else "") if est else ""))
    if args.dry_run:
        return

    jobs = [{"prompt": f, "refs": refs, "seed": (args.seed + i) if args.seed is not None else None} for i, f in enumerate(fulls)]
    prov, results = (None, files) if files else generate(args, jobs, size)
    # an option that arrived keeps its letter, so the letters match the prompts printed above
    all_keys, all_options, missing = keys, options, [(k, im) for k, im in zip(keys, results) if isinstance(im, providers.Missing)]
    keys, imgs, options = ([x[i] for x in zip(keys, results, options) if isinstance(x[1], providers.Image)] for i in range(3))
    names = lambda d: [proj.rel(d / (f"{k}.{im.ext}" if isinstance(im, providers.Image) else k)) for k, im in zip(all_keys, results)]
    if not imgs:
        log_charges(args, proj, results, names(out_dir))
        die("no picture arrived, so no round was written\n" + "\n".join(f"  {k}: {missing_text(m)}" for k, m in missing))
    # a sum with an unknown part would look like the whole price
    charges = [im.cost for im in results if isinstance(im, providers.Image) or im.charged]
    total = None if None in charges else round(sum(charges), 6)
    tmp = None
    try:
        (edir / "concept").mkdir(parents=True, exist_ok=True)
        tmp = Path(tempfile.mkdtemp(prefix=f".r{rn}-", dir=edir / "concept"))  # same folder, so the rename below is atomic
        opts = {}
        for k, im, o in zip(keys, imgs, options):
            (tmp / f"{k}.{im.ext}").write_bytes(im.data)
            opts[k] = {"prompt": o or None, "seed": im.info.get("seed"), "cost": im.cost, **({"size": im.info["size"]} if files else {})}
        note = args.note or (f"Round {rn}: {len(keys)} options." + "".join(f" {k}: {o.strip().rstrip('.')}." for k, o in zip(keys, options) if o)
                             + (f" Reference: {', '.join(proj.rel(r) for r in refs)}." if refs else "")
                             + (" Turnaround sheet." if args.turnaround else "")
                             + (f" Did not arrive: {', '.join(k for k, _ in missing)}." if missing else ""))
        sizes = {im.info["size"] for im in files}
        rj = {"prompt": build_prompt(style, frame, prompt, bool(refs), not args.no_keep_ref)
                        + (" (+ one option line each, see options)" if any(options) else "") if prompt else None,
              "model": imgs[0].info.get("model", model_label), "cost": total, "note": note, "time": studio.now_iso(),
              "provider": prov.name if prov else "local-file",
              "size": (sizes.pop() if len(sizes) == 1 else None) if files else f"{size[0]}x{size[1]}", "refs": [proj.rel(r) for r in refs], "options": opts}
        if any(im.info.get("costEstimated") for im in imgs):
            rj["costEstimated"] = True
        (tmp / "round.json").write_text(json.dumps(rj, indent=1, ensure_ascii=False) + "\n", "utf-8")
        while True:  # never overwrite: claim the next free round number
            out_dir = edir / "concept" / f"r{rn}"
            try:
                os.rename(tmp, out_dir); break
            except OSError:
                if not out_dir.exists():
                    raise
                rn += 1
    finally:
        if not files:
            log_charges(args, proj, results, names(out_dir))  # here, so a full disk does not hide what was paid
        if tmp and tmp.exists():
            shutil.rmtree(tmp, ignore_errors=True)
    if meta is None:
        edir.mkdir(parents=True, exist_ok=True)
        meta_p.write_text(json.dumps({"kind": args.kind, "names": {"en": args.name or args.id.replace("-", " ").title()}},
                                     indent=1, ensure_ascii=False) + "\n", "utf-8")
    print(f"\nwrote {proj.rel(out_dir)} ({len(keys)} options, {usd(total)})")
    if missing:
        redo = [k for k, m in missing if not m.url]
        lost = [o for k, o in zip(all_keys, all_options) if k in redo]
        again = " ".join(f"--option {shlex.quote(o)}" for o in lost) if any(all_options) else f"--n {len(lost)}"
        if args.seed is not None:  # the seeds count up from --seed: the same one again would paint option A again
            again += f" --seed {args.seed + len(all_keys)}"
        print(f"\nINCOMPLETE: {out_dir.name} has {', '.join(keys)}. Missing: {', '.join(k for k, _ in missing)}\n"
              + "\n".join(f"  {k}: {missing_text(m)}" for k, m in missing)
              + (f"\nTo continue with {', '.join(redo)}: run the same command again with only {again}. It makes a new round; "
                 f"{out_dir.name} stays as it is." if redo else ""), file=sys.stderr)
    check_entity(proj, args.id, out_dir.name, keys)
    print_review([r for r in rules if not r.startswith("Check:")], [out_dir / f"{k}.{im.ext}" for k, im in zip(keys, imgs)], proj)
    if missing:
        sys.exit(4)


def cmd_flat(args, proj: studio.Project, design: dict | None, src: str, what: str):
    """Maps (`maps/<id>`) and UI parts (`ui/<group>/<name>`) have no rounds in the layout: one file per id."""
    if what == "map":
        if not ID_RE.match(args.id):
            die(f"bad map id {args.id!r}")
        target_dir, stem = proj.base_dir / "maps", args.id
    else:
        m = re.match(r"^([A-Za-z0-9][\w.-]*)/([A-Za-z0-9][\w.-]*)$", args.id)
        if not m:
            die("UI part id must be <group>/<name>, e.g. button/primary")
        target_dir, stem = proj.base_dir / "ui" / m.group(1), m.group(2)
    existing = [p for p in target_dir.glob(f"{stem}.*") if p.suffix.lower() in (".png", ".webp", ".jpg", ".jpeg")] if target_dir.is_dir() else []
    if existing and not args.replace:
        die(f"{proj.rel(existing[0])} exists. Maps and UI parts have one file per id: pick a new id, or pass --replace "
            "to replace it on purpose (the old file is kept in a temp folder and printed)")
    style = "" if args.no_style else studio.style_prompt(design)
    refs = resolve_refs(proj, None, args.ref or [])
    frame = "" if refs else FRAMES["map" if what == "map" else "ui"]
    full = build_prompt(style, frame, args.prompt, False, False)
    rules = studio.design_rules(design)
    run_gate([args.prompt], [full], rules, style, args.force)
    size = parse_size(args.size) or (image_size(refs[0]) if refs else None) or ((1920, 1080) if what == "map" else (1024, 1024))
    out = target_dir / f"{stem}.webp"
    prov = providers.get(args.provider)
    _, model_label = prov.resolve(args.model)
    print(f"style: {'off' if args.no_style else (src or 'none found')}  model: {model_label} ({args.provider})  size: {size[0]}x{size[1]}\n")
    print(full)
    print(f"\n→ {proj.rel(out)}" + (f"  (replaces {', '.join(proj.rel(p) for p in existing)})" if existing else "")
          + (f"   refs: {', '.join(proj.rel(r) for r in refs)}" if refs else ""))
    if args.dry_run:
        return
    prov, imgs = generate(args, [{"prompt": full, "refs": refs, "seed": args.seed}], size)
    im = imgs[0]
    if isinstance(im, providers.Missing):
        log_charges(args, proj, imgs, [proj.rel(out)])
        die(f"no picture arrived, nothing was changed: {missing_text(im)}")
    if im.ext != "webp":
        out = out.with_suffix(f".{im.ext}")
    log_charges(args, proj, imgs, [proj.rel(out)])  # before writing, so a full disk does not hide what was paid
    backup = None
    if existing:
        backup = Path(tempfile.mkdtemp(prefix=f"replaced-{stem}-"))
        for p in existing:
            shutil.copy2(p, backup / p.name)
    target_dir.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(f".{out.name}.tmp")
    tmp.write_bytes(im.data)
    tmp.replace(out)
    for p in existing:
        if p.resolve() != out.resolve():
            p.unlink()
    if what == "map":  # sidecar maps/<id>.meta.json: how the map was made (replaced together with the image)
        side = {"model": im.info.get("model", model_label), "cost": None if im.cost is None else round(im.cost, 6), "prompt": full, "time": studio.now_iso(),
                "provider": prov.name, "size": f"{size[0]}x{size[1]}", "refs": [proj.rel(r) for r in refs]}
        if getattr(args, "note", None):
            side["note"] = args.note
        (target_dir / f"{stem}.meta.json").write_text(json.dumps(side, indent=1, ensure_ascii=False) + "\n", "utf-8")
    print(f"\nwrote {proj.rel(out)} ({usd(im.cost)}, {im.info.get('model', model_label)})"
          + (f"; old file kept at {backup}" if backup else ""))
    if proj.id:
        route = "maps" if what == "map" else "ui"
        d = studio.http_json(f"{proj.server}/api/p/{proj.id}/{route}")
        if d is None:
            print(f"check: studio not reachable at {proj.server}")
        else:
            items = d if isinstance(d, list) else d.get("components", [])
            rel = proj.rel(out)
            ok = any(rel in json.dumps(x) for x in items)
            print(f"check {'ok' if ok else 'FAILED'}: studio {'lists' if ok else 'does not list'} {rel}")
    print_review(rules, [out], proj)


def print_review(rules: list[str], files: list[Path], proj: studio.Project):
    """After generation the agent looks at every output against the same rules (resize to <=1280 px first)."""
    print("\nNow look at each output (resize to <=1280 px first) and check it against the rules:")
    for r in rules or ["(no design rules found: check against the style prompt)"]:
        print(f"  - {r}")
    print("  - Matches the prompt (subject, costume idea, focal point); no text, logo, watermark or signature; clean edges.")
    print("Files: " + " ".join(proj.rel(f) for f in files))


def cmd_rules(args, proj, design, src):
    print(f"design: {src or 'none found'}\n\nstyle prompt:\n{studio.style_prompt(design) or '(none)'}\n\nrules:")
    for r in studio.design_rules(design):
        print(f"  - {r}")


def cmd_sheet(args, proj: studio.Project, design, src):
    if not shutil.which("ffmpeg"):
        die("ffmpeg is needed for contact sheets (brew install ffmpeg / apt install ffmpeg)")
    cdir = proj.base_dir / "entities" / args.id / "concept"
    rounds = sorted((p for p in cdir.glob("r*") if re.match(r"^r\d+$", p.name)), key=lambda p: int(p.name[1:])) if cdir.is_dir() else []
    if not rounds:
        die(f"no concept rounds for {args.id}")
    rd = next((p for p in rounds if p.name == args.round), None) if args.round else rounds[-1]
    if rd is None:
        die(f"no round {args.round}")
    files = sorted(p for p in rd.iterdir() if p.suffix.lower() in (".png", ".webp", ".jpg", ".jpeg"))
    cell = max(256, min(640, 1280 // max(1, len(files))))
    inputs = sum((["-i", str(f)] for f in files), [])
    chains = "".join(f"[{i}:v]scale={cell}:{cell}:force_original_aspect_ratio=decrease,pad={cell}:{cell}:(ow-iw)/2:(oh-ih)/2[v{i}];" for i in range(len(files)))
    layout = "|".join(f"{i * cell}_0" for i in range(len(files)))
    fc = chains + ("".join(f"[v{i}]" for i in range(len(files))) + f"xstack=inputs={len(files)}:layout={layout}" if len(files) > 1 else "[v0]null")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", fc, "-frames:v", "1", args.out], check=True, stdin=subprocess.DEVNULL)
    print(f"{args.out}: {rd.name} {' '.join(f.stem for f in files)}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--root", help="game repo (default: current folder)")
    common.add_argument("--base", help="layout base inside the repo (default: asset-studio)")
    common.add_argument("--project", help="studio project id (default: from `assetcrew project which`)")
    common.add_argument("--server", help="studio URL (default: http://127.0.0.1:8790 or ASSETCREW_URL)")
    common.add_argument("--design-file", help="design-system.yaml to read instead of the studio API / game file")
    gen = argparse.ArgumentParser(add_help=False)
    gen.add_argument("--prompt", help="the subject: who / what, look, focal point (short; the style is added)")
    gen.add_argument("--ref", action="append", help="reference image: r<N>/<KEY> of this entity, or a path (repeatable)")
    gen.add_argument("--provider", default=os.environ.get("CONCEPT_ART_PROVIDER", "runware"), choices=list(providers.PROVIDERS),
                     help="default runware; openai and gemini follow the API docs but are untested live")
    gen.add_argument("--model", help="runware preset (fast, default, best, nano-lite, seedream, z-image) or a model id; with --from-file: the "
                     "tool that made the pictures, as you want it recorded")
    gen.add_argument("--size", help="WxH (default 1024x1024; turnaround 1536x768; map: the reference's size or 1920x1080)")
    gen.add_argument("--seed", type=int)
    gen.add_argument("--no-style", action="store_true", help="do not prefix the design system's style prompt (pure edits)")
    gen.add_argument("--force", action="store_true", help="send even if the prompt gate fails")
    gen.add_argument("--dry-run", action="store_true", help="print prompts, gate, paths and estimated cost; call nothing")
    gen.add_argument("--cost-log", help="append paid calls to this file (else ASSETCREW_COST_LOG, else <game>/asset-studio/costs.jsonl)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("concept", parents=[common, gen], help="new concept round r<N+1> for an entity")
    c.add_argument("id")
    c.add_argument("--option", action="append", help="one line per option (A, B, C…), added to the prompt")
    c.add_argument("--from-file", action="append", help="a PNG, WebP or JPEG you already have, one per option in order "
                   "(repeatable): no provider, no key, no cost; --prompt becomes optional")
    c.add_argument("--n", type=int, default=3, help="number of options when no --option is given (default 3)")
    c.add_argument("--turnaround", action="store_true", help="character turnaround sheet (front, 3/4, side, back)")
    c.add_argument("--frame", choices=list(FRAMES), help="framing text (default: from the entity kind)")
    c.add_argument("--no-keep-ref", action="store_true", help="with --ref: do not add the 'keep the reference design' line")
    c.add_argument("--kind", help="kind for a new entity, one the project has (written to entity.json)")
    c.add_argument("--name", help="English name for a new entity")
    c.add_argument("--note", help="note for round.json (default: the option lines)")
    for name, helptext in (("map", "map image maps/<id>.webp"), ("ui", "UI part ui/<group>/<name>.webp")):
        p = sub.add_parser(name, parents=[common, gen], help=helptext)
        p.add_argument("id")
        p.add_argument("--replace", action="store_true", help="replace the existing file on purpose")
        if name == "map":
            p.add_argument("--note", help="note for the sidecar maps/<id>.meta.json (why it was made / replaced)")
    sub.add_parser("rules", parents=[common], help="print the style prompt and the rules outputs are checked against")
    s = sub.add_parser("sheet", parents=[common], help="contact sheet of a round (ffmpeg)")
    s.add_argument("id"); s.add_argument("--round"); s.add_argument("--out", required=True)
    args = ap.parse_args(argv)
    from_file = getattr(args, "from_file", None)
    if args.cmd in ("concept", "map", "ui") and not args.prompt and not from_file:
        ap.error("--prompt is required" + (" (or --from-file)" if args.cmd == "concept" else ""))
    if from_file and (args.size or args.seed is not None):
        ap.error("--size and --seed are for generated pictures; --from-file keeps the pictures as they are")

    proj = studio.open_project(args.root, args.base, args.project, args.server)
    studio.apply_saved_settings(proj)
    if not proj.base_dir.is_dir() and args.cmd in ("concept", "map", "ui"):
        die(f"{proj.base_dir} does not exist: run inside the game repo (or --root), standard layout base `asset-studio/`")
    design, src = studio.load_design(proj, getattr(args, "design_file", None))
    {"concept": cmd_concept, "rules": cmd_rules, "sheet": cmd_sheet}.get(args.cmd, lambda a, p, d, s: cmd_flat(a, p, d, s, args.cmd))(args, proj, design, src)


if __name__ == "__main__":
    main()
