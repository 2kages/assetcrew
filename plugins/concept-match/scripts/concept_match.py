#!/usr/bin/env python3
"""concept-match: put a concept and a finished animation on one board, and hand what was found to the studio.

  python3 concept_match.py board <concept image> <version folder | image> --out board.jpg [--mirror] [--frames 1,8,15]
  python3 concept_match.py write <version folder> --findings findings.json

`board` crops both to the subject and writes board.jpg, the whole figure cut to one height (concept, then frames of the
animation), board-details.jpg, the top, middle and bottom of the concept and of the first shown frame, large, and
board-frames.jpg, every frame, small. `write` puts the findings into the version's meta.json `checks`, where the studio shows
them beside Approve. Needs numpy and pillow; ffmpeg for .mp4 / .webm versions.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

try:
    import numpy as np
    from PIL import Image, ImageDraw
except ImportError:
    sys.exit("concept-match needs numpy and pillow: python3 -m pip install numpy pillow")

# Piped output on Windows uses the system code page, which cannot write every character; agents read UTF-8.
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

BY = "concept-match"
IMG = re.compile(r"\.(png|webp|jpe?g)$", re.I)
GREY, DARK, LABEL = (112, 112, 112), (28, 28, 32), (255, 214, 120)


def die(msg):
    sys.exit("concept-match: " + msg)


def span(counts, least):
    on = np.flatnonzero(counts >= max(1, least))
    return (int(on[0]), int(on[-1]) + 1) if len(on) else (0, len(counts))


def subject(im):
    """Box of the subject: the opaque part, or what differs from the border of a painted backdrop. Thin parts that hang on the
    body count (a tail tip, a blade); loose sparks do not."""
    s = min(1.0, 400 / max(im.size))
    a = np.asarray(im.resize((max(1, round(im.width * s)), max(1, round(im.height * s)))), np.int16)
    edge = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    if (edge[:, 3] < 128).mean() > 0.5:
        on = a[..., 3] > 128
    else:
        on = np.abs(a[..., :3] - np.median(edge[:, :3], 0)).max(-1) > 48
    x0, x1 = span(on.sum(0), on.shape[0] * 0.03)
    y0, y1 = span(on.sum(1), on.shape[1] * 0.03)
    body = np.zeros_like(on)
    body[y0:y1, x0:x1] = on[y0:y1, x0:x1]
    while True:  # follow the subject out of the box, pixel by pixel
        grown = body.copy()
        grown[1:] |= body[:-1]
        grown[:-1] |= body[1:]
        grown[:, 1:] |= grown[:, :-1].copy()
        grown[:, :-1] |= grown[:, 1:].copy()
        grown &= on
        if (grown == body).all():
            break
        body = grown
    if body.any():
        x0, x1 = span(body.sum(0), 1)
        y0, y1 = span(body.sum(1), 1)
    px, py = (x1 - x0) * 0.06, (y1 - y0) * 0.06  # room for tips that fade into the backdrop
    return [max(0, round((x0 - px) / s)), max(0, round((y0 - py) / s)), min(im.width, round((x1 + px) / s)), min(im.height, round((y1 + py) / s))]


def common(ims):
    """One box for frames of one size. Empty or faded-out ones, which have no subject, do not widen it."""
    boxes = [subject(f) for f in ims if (np.asarray(f)[..., 3] > 128).any()] or [subject(ims[0])]
    return [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]


def flat(im):
    out = Image.new("RGB", im.size, GREY)
    out.paste(im, (0, 0), im)
    return out


def natural(name):
    """Sort key: 2.png before 10.png, as the studio counts the frames."""
    return [(0, int(x), "") if x.isdigit() else (1, 0, x.lower()) for x in re.split(r"(\d+)", name) if x]


def frames_of(target, want):
    """([(name, image)] to show large, [(name, image)] of all, at most 48) of a version folder: numbered frames, one image, or frames of a video."""
    if os.path.isfile(target):
        return [(os.path.basename(target), Image.open(target).convert("RGBA"))], []
    if not os.path.isdir(target):
        die("no such version: " + target)
    names = sorted(os.listdir(target), key=natural)
    files = [os.path.join(target, f) for f in names if IMG.search(f)]
    tmp = None
    clip = next((os.path.join(target, f) for f in names if re.search(r"\.(mp4|webm)$", f, re.I)), None)  # shown first by the studio too
    if not files and not clip:
        die("no frames, image or video in " + target)
    if clip:
        if not shutil.which("ffmpeg"):
            die("ffmpeg is needed to read " + os.path.basename(clip))
        tmp = tempfile.mkdtemp(prefix="concept-match-")
        subprocess.run(["ffmpeg", "-v", "error", "-i", clip, "-vf", "fps=6", os.path.join(tmp, "%04d.png")])
        files = [os.path.join(tmp, f) for f in sorted(os.listdir(tmp))]
        if not files:
            shutil.rmtree(tmp, ignore_errors=True)
            die("cannot read " + clip)
    try:
        n = len(files)
        at = [i for i in want if 1 <= i <= n] if want else sorted({1 + round(k * (n - 1) / 3) for k in range(4)})
        if not at:
            die("--frames names no frame of this version (it has %d)" % n)
        load = lambda idx: [("frame %d" % i if n > 1 else "result", Image.open(files[i - 1]).convert("RGBA")) for i in idx]
        return load(at), load(sorted({1 + round(k * (n - 1) / 47) for k in range(48)} if n > 48 else range(1, n + 1))) if n > 1 else []
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


def grid(cells, width, pad, most, rows):
    """The cells at one height, in as many rows (up to `rows`) as make them largest; no taller than `most`."""
    best = (0, 1)
    for r in range(1, min(rows, len(cells)) + 1):
        per = -(-len(cells) // r)
        tall = min(int((width - pad * (per + 1)) / sum(c.width / c.height for _, c in cells[k:k + per])) for k in range(0, len(cells), per))
        best = max(best, (min(most, tall), -r))
    tall, per = max(1, best[0]), -(-len(cells) // abs(best[1]))
    lines = [cells[k:k + per] for k in range(0, len(cells), per)]
    out = Image.new("RGB", (width, len(lines) * (tall + 14 + pad) + pad), DARK)
    draw = ImageDraw.Draw(out)
    for r, line in enumerate(lines):
        x, y = pad, r * (tall + 14 + pad) + 2
        for n, c in line:
            im = flat(c).resize((max(1, round(c.width * tall / c.height)), tall), Image.LANCZOS)
            draw.text((x, y), n, fill=LABEL)
            out.paste(im, (x, y + 12))
            x += im.width + pad
    return out


def cmd_board(a):
    if not os.path.isfile(a.concept):
        die("no such concept image: " + a.concept)
    concept = Image.open(a.concept).convert("RGBA")
    if a.mirror:
        concept = concept.transpose(Image.FLIP_LEFT_RIGHT)
    want = [int(x) for x in a.frames.split(",") if x.strip().isdigit()] if a.frames else None
    cells = [("concept", concept.crop(subject(concept)))]
    shown, every = frames_of(a.version, want)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    # one box for all frames, so a moving limb does not change the scale between them
    box = common([f for _, f in shown + every if f.size == shown[0][1].size])
    cells += [(n, f.crop(box) if f.size == shown[0][1].size else f.crop(subject(f))) for n, f in shown]

    pad, width = 8, 1600
    root, ext = os.path.splitext(a.out)
    ext = ext or ".jpg"
    grid(cells, width, pad, 520, 3).save(root + ext, quality=88)

    # the same part of the concept and of the first shown frame next to each other, as large as the board allows
    half, y, parts = (width - pad * 3) // 2, pad, []
    for k, name in enumerate(("top", "middle", "bottom")):
        pair = []
        for n, c in cells[:2]:
            part = c.crop((0, round(c.height * k * 0.3), c.width, round(c.height * (k * 0.3 + 0.4))))  # they overlap, so a head is not cut in two
            s = min(half / part.width, 500 / part.height)
            pair.append(("%s, %s" % (n, name), flat(part).resize((max(1, round(part.width * s)), max(1, round(part.height * s))), Image.LANCZOS)))
        parts.append((y, pair))
        y += 16 + max(im.height for _, im in pair) + pad
    details = Image.new("RGB", (width, y), DARK)
    draw = ImageDraw.Draw(details)
    for y, pair in parts:
        for i, (n, im) in enumerate(pair):
            draw.text((pad + i * (half + pad), y), n, fill=LABEL)
            details.paste(im, (pad + i * (half + pad), y + 14))
    details.save(root + "-details" + ext, quality=88)
    print("wrote %s: concept, then %s" % (root + ext, ", ".join(n for n, _ in shown)))
    print("wrote %s: top, middle and bottom of the concept and of %s" % (root + "-details" + ext, shown[0][0]))
    if every:
        small = [(n, f.crop(box) if f.size == shown[0][1].size else f.crop(subject(f))) for n, f in every]
        grid(small, width, pad, 240, 8).save(root + "-frames" + ext, quality=85)
        print("wrote %s: %d frames, small" % (root + "-frames" + ext, len(small)))


def finding(f, i):
    text = f.get("text") if isinstance(f, dict) else None
    en = text if isinstance(text, str) else text.get("en") if isinstance(text, dict) else None
    if not isinstance(en, str) or not en.strip():
        die('finding %d needs a "text": one sentence, or {"en": …, "vi": …}' % (i + 1))
    level = f.get("level", "look")
    if level not in ("look", "info"):
        die('finding %d: "level" is "look" or "info"' % (i + 1))
    at = f.get("frames") or []
    if not isinstance(at, list) or any(isinstance(n, bool) or not isinstance(n, int) or n < 1 for n in at):
        die('finding %d: "frames" is a list of frame numbers, from 1' % (i + 1))
    return {"id": str(f.get("id") or "design-%d" % (i + 1))[:60], "level": level, "text": text, **({"frames": at} if at else {}), "by": BY}


def cmd_write(a):
    if not os.path.isdir(a.version):
        die("no such version folder: " + a.version)
    if not re.fullmatch(r"v\d+", os.path.basename(os.path.abspath(a.version))):
        die("%s is not a version folder (v01, v02, …) of the standard layout: report the findings in the chat instead" % a.version)
    with open(a.findings, encoding="utf-8") as f:
        raw = json.load(f)
    if not isinstance(raw, list):
        die("the findings file holds a JSON list")
    new = [finding(f, i) for i, f in enumerate(raw)]
    p = os.path.join(a.version, "meta.json")
    meta = {}
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            try:
                meta = json.load(f)
            except ValueError as e:
                die("%s is not valid JSON (%s): repair it first" % (p, e))
        if not isinstance(meta, dict):
            die("%s does not hold a JSON object: repair it first" % p)
    old = meta.get("checks")
    meta["checks"] = [c for c in (old if isinstance(old, list) else []) if isinstance(c, dict) and c.get("by") != BY] + new
    with open(p + ".tmp", "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1, ensure_ascii=False)
        f.write("\n")
    os.replace(p + ".tmp", p)
    print("wrote %d finding(s) to %s" % (len(new), p))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(required=True)
    b = sub.add_parser("board", help="concept and frames next to each other, at one height")
    b.add_argument("concept")
    b.add_argument("version")
    b.add_argument("--out", required=True)
    b.add_argument("--mirror", action="store_true", help="flip the concept (not the frames), when it faces the other way")
    b.add_argument("--frames", help="frame numbers to show, e.g. 1,8,15 (default: four, spread out)")
    b.set_defaults(fn=cmd_board)
    w = sub.add_parser("write", help="put findings into the version's meta.json")
    w.add_argument("version")
    w.add_argument("--findings", required=True)
    w.set_defaults(fn=cmd_write)
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
