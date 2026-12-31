#!/usr/bin/env python3
"""Turn a flat-key video of one character into game-ready transparent frame animations.

Subcommands
  prep   <image> --out first.png       put a character image on a flat key canvas: the first frame for an image-to-video model
  cut    <clip.mp4> --slot ...          video -> keyed, cropped, shrunk frames per slot (+ loop search, anchor, quality gates)
  scan   <clip.mp4>                     motion timeline of a clip, to choose the --slot ranges
  check  <version_dir> [--loop]         run the quality gates on frames that already exist (any source)

Needs python3 (3.9+), numpy, pillow (`python3 -m pip install numpy pillow`) and ffmpeg on PATH (for `cut`).
scipy is used when present (faster speck removal); without it a pure-numpy fallback runs.

Examples
  python3 video2frames.py prep concept.png --out first.png --size 720x1280
  python3 video2frames.py cut clip.mp4 --fps 12 --slot idle=0-3.2:loop --slot attack=3.2-7.6 \\
      --entity-dir game/asset-studio/entities/bell-totem --meta clip.json
  python3 video2frames.py check game/asset-studio/entities/bell-totem/anim/idle/v01 --loop
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.exit("video2frames.py needs numpy and pillow: python3 -m pip install numpy pillow")

# Piped output on Windows uses the system code page, which cannot write every character; agents read UTF-8.
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

KEYS = {"magenta": (255, 0, 255), "green": (0, 255, 0), "blue": (0, 0, 255)}  # in the order --key auto tries them
# "keyness" = how strongly a pixel looks like the key. Below LO it is the character (alpha 1), above HI it is
# background (alpha 0), a linear ramp in between. Magenta: min(r,b) - g. Green: g - max(r,b).
# Blue: b - max(r,g). Any other colour goes by RGB distance, with no spill removal and no halo check.
RAMP = {"magenta": (40.0, 110.0), "green": (40.0, 110.0), "blue": (40.0, 110.0), "custom": (135.0, 205.0)}
IMG_EXT = (".png", ".webp", ".jpg", ".jpeg")


def die(msg):
    sys.exit("video2frames: " + msg)


# ---------------------------------------------------------------- keying

def parse_key(s):
    if s == "auto" or s in KEYS:
        return s, None
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", s or "")
    if not m:
        die("--key must be auto, magenta, green, blue or #rrggbb")
    h = m.group(1)
    rgb = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    return next(((k, None) for k, v in KEYS.items() if v == rgb), ("custom", rgb))  # #0000ff is blue


def keyness(rgb, key, key_rgb=None):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    if key == "magenta":
        return np.minimum(r, b) - g
    if key == "green":
        return g - np.maximum(r, b)
    if key == "blue":
        return b - np.maximum(r, g)
    d = np.sqrt(((rgb - np.array(key_rgb, np.float32)) ** 2).sum(-1))
    return 255.0 - d


def border(arr, w=None):
    h, wd = arr.shape[:2]
    w = w or max(2, int(min(h, wd) * 0.03))
    return np.concatenate([arr[:w].reshape(-1, arr.shape[-1]), arr[-w:].reshape(-1, arr.shape[-1]),
                           arr[:, :w].reshape(-1, arr.shape[-1]), arr[:, -w:].reshape(-1, arr.shape[-1])])


def detect_key(rgb):
    """Key from the frame border: the clip must start with the character fully inside a flat key background."""
    ring = border(rgb).astype(np.float32)
    med = np.median(ring, 0)
    key = max(KEYS, key=lambda k: float(keyness(med, k)))
    if keyness(med, key) <= 60:
        die("the clip border is not flat magenta, green or blue (median %s); pass --key #rrggbb" % [int(v) for v in med])
    k = keyness(ring, key)
    bg = ring[k > RAMP[key][1]]
    key_rgb = tuple(float(v) for v in (np.median(bg, 0) if len(bg) else med))
    return key, key_rgb


def clip_key(s, first):
    """--key of a clip -> (key, its colour as measured on the border of the first frame)."""
    key, key_rgb = parse_key(s)
    if key == "auto":
        return detect_key(first)
    if key in KEYS:
        ring = border(first).astype(np.float32)
        bg = ring[keyness(ring, key) > RAMP[key][1]]
        key_rgb = tuple(float(v) for v in np.median(bg, 0)) if len(bg) > 20 else KEYS[key]
    return key, key_rgb


# A key is wrong for a character when more than MAX_OVERLAP of its pixels look like the key (keyness of RAMP's LO or more).
MAX_OVERLAP = 0.005


def key_overlap(subject):
    """Share of the character's pixels (N x 3, 0-255) that each key colour would cut into."""
    return {k: float((keyness(subject, k) >= RAMP[k][0]).mean()) for k in KEYS}


def choose_key(overlap):
    """The first key colour the character does not have, else the one it has least of."""
    return next((k for k in KEYS if overlap[k] <= MAX_OVERLAP), None) or min(overlap, key=overlap.get)


def dilate(mask, n):
    out = mask.copy()
    for _ in range(n):
        m = out.copy()
        m[1:] |= out[:-1]; m[:-1] |= out[1:]; m[:, 1:] |= out[:, :-1]; m[:, :-1] |= out[:, 1:]
        out = m
    return out


def label(mask):
    """8-connected components. Returns (labels int32 array, sizes list indexed by label, 0 = background)."""
    try:
        from scipy import ndimage
        lab, n = ndimage.label(mask, structure=np.ones((3, 3), bool))
        return lab, np.bincount(lab.ravel(), minlength=n + 1)
    except ImportError:
        pass
    h, w = mask.shape
    parent = [0]

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    runs, prev = [], []
    for y in range(h):
        row = mask[y]
        if not row.any():
            prev = []
            continue
        d = np.diff(np.concatenate(([0], row.astype(np.int8), [0])))
        cur = []
        for s, e in zip(np.flatnonzero(d == 1).tolist(), np.flatnonzero(d == -1).tolist()):
            lab = 0
            for ps, pe, pl in prev:
                if ps <= e and pe >= s:  # 8-connected overlap of [s,e) and [ps,pe)
                    if lab == 0:
                        lab = find(pl)
                    else:
                        a, b2 = find(lab), find(pl)
                        if a != b2:
                            parent[b2] = a
                            lab = a
            if lab == 0:
                lab = len(parent)
                parent.append(lab)
            cur.append((s, e, lab))
            runs.append((y, s, e, lab))
        prev = cur
    out = np.zeros((h, w), np.int32)
    roots = {}
    for y, s, e, lab in runs:
        r = find(lab)
        out[y, s:e] = roots.setdefault(r, len(roots) + 1)
    return out, np.bincount(out.ravel(), minlength=len(roots) + 1)


def remove_specks(alpha, min_px):
    """Drop loose opaque blobs smaller than min_px and the faint haze that is not near a kept blob."""
    solid = alpha > 0.5
    if not solid.any():
        return alpha * 0
    lab, sizes = label(solid)
    keep_ids = np.flatnonzero(sizes >= max(1, min_px))
    keep_ids = keep_ids[keep_ids > 0]
    if len(keep_ids) == 0:  # everything is tiny: keep the biggest blob
        keep_ids = np.array([int(np.argmax(sizes[1:])) + 1])
    keep = np.isin(lab, keep_ids)
    return np.where(dilate(keep, 2), alpha, 0.0)


def key_frame(rgb8, key, key_rgb, lo, hi, speck):
    """Key one RGB frame. Returns RGBA uint8."""
    rgb = rgb8.astype(np.float32)
    k = keyness(rgb, key, key_rgb)
    a = 1.0 - np.clip((k - lo) / (hi - lo), 0.0, 1.0)
    a[a < 0.06] = 0.0
    # unmix the key from semi-transparent edge pixels: C = a*F + (1-a)*K
    K = np.array(key_rgb, np.float32)
    semi = (a > 0.05) & (a < 0.999)
    if semi.any():
        aa = a[semi][:, None]
        rgb[semi] = np.clip((rgb[semi] - (1.0 - aa) * K) / aa, 0, 255)
    # remove key spill in a thin band along the edge only (interior colours stay as painted)
    band = (a > 0) & (dilate(a < 0.5, 2) | (a < 0.999))
    if key == "magenta":
        s = np.clip(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1], 0, None) * band
        rgb[..., 0] -= s; rgb[..., 2] -= s
    elif key == "green":
        s = np.clip(rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2]), 0, None) * band
        rgb[..., 1] -= s
    elif key == "blue":
        s = np.clip(rgb[..., 2] - np.maximum(rgb[..., 0], rgb[..., 1]), 0, None) * band
        rgb[..., 2] -= s
    if speck > 0:
        a = remove_specks(a, speck)
    out = np.dstack([np.clip(rgb, 0, 255), a * 255.0])
    return out.round().astype(np.uint8)


# ---------------------------------------------------------------- measures (shared by cut and check)

def foot_point(rgba):
    """Bottom-centre of the opaque silhouette: lowest opaque row, mean x of the opaque pixels in the bottom band."""
    a = rgba[..., 3] > 128
    rows = np.flatnonzero(a.any(1))
    if not len(rows):
        return None
    y1 = rows[-1]
    band = max(2, int(round(rgba.shape[0] * 0.03)))
    ys, xs = np.nonzero(a[max(0, y1 - band):y1 + 1])
    return float(xs.mean()), float(y1)


def opaque_height(rgba):
    rows = np.flatnonzero((rgba[..., 3] > 128).any(1))
    return float(rows[-1] - rows[0] + 1) if len(rows) else 0.0


def signature(rgba, w=64):
    im = Image.fromarray(rgba, "RGBA")
    h = max(1, round(im.height * w / im.width))
    a = np.asarray(im.convert("RGBa").resize((w, h), Image.BILINEAR), np.float32)
    return a


def sig_diff(a, b):
    return float(np.abs(a - b).mean())


def gates(frames, loop, key, max_drift, siblings=None):
    """Quality gates for a list of RGBA uint8 frames (all the same size). Returns dict with values and pass flags."""
    h, w = frames[0].shape[:2]
    feet = [foot_point(f) for f in frames]
    feet = [p for p in feet if p]
    res = {"frames": len(frames), "size": [w, h]}
    if feet:
        xs = np.array([p[0] for p in feet]); ys = np.array([p[1] for p in feet])
        mx, my = float(np.median(xs)), float(np.median(ys))
        dx, dy = float(np.abs(xs - mx).max()), float(np.abs(ys - my).max())
        res["anchor"] = [round(mx / w, 3), round((my + 1) / h, 3)]
        res["drift_px"] = {"x": round(dx, 1), "y": round(dy, 1), "max": max_drift, "pass": max(dx, dy) <= max_drift}
    sigs = [signature(f) for f in frames]
    steps = [sig_diff(sigs[i], sigs[i + 1]) for i in range(len(sigs) - 1)]
    med = float(np.median(steps)) if steps else 0.0
    if loop and len(sigs) > 2:
        seam = sig_diff(sigs[-1], sigs[0])
        ratio = seam / med if med > 0 else 0.0
        res["seam"] = {"diff": round(seam, 2), "median_step": round(med, 2), "ratio": round(ratio, 2), "max": 2.0,
                       "pass": ratio <= 2.0}
    # background remnants: alpha on the outer ring (subject cut by the crop or keyed background left) and key colour
    # left in the edge band (halo)
    ring_hits, halo, edge_px, specks = 0, 0, 0, 0
    for f in frames:
        a = f[..., 3]
        ring_hits += int((border(a[..., None], 1)[:, 0] > 24).sum())
        band = (a > 50) & dilate(a < 128, 2)
        edge_px += int(band.sum())
        if key in KEYS and band.any():
            k = keyness(f[..., :3].astype(np.float32)[band], key)
            halo += int((k > 25).sum())
        lab, sizes = label(a > 128)
        specks += int(((sizes[1:] > 0) & (sizes[1:] < 12)).sum())
    halo_frac = halo / edge_px if edge_px else 0.0
    # ring_px is reported, not gated: a tight crop or an arrow leaving the frame touches the edge on purpose
    res["edges"] = {"ring_px": ring_hits, "halo_frac": round(halo_frac, 4), "specks_per_frame": round(specks / len(frames), 2),
                    "pass": halo_frac <= 0.02 and specks / len(frames) <= 1.0}
    res["opaque_height"] = round(float(np.median([opaque_height(f) for f in frames])), 1)
    if siblings:
        sc = {}
        for name, hgt in siblings.items():
            if hgt > 0:
                r = res["opaque_height"] / hgt
                sc[name] = {"height": hgt, "ratio": round(r, 3), "pass": 0.85 <= r <= 1.15}
        if sc:
            res["scale"] = sc
    res["pass"] = all(v.get("pass", True) for v in res.values() if isinstance(v, dict)) and \
        all(v["pass"] for v in res.get("scale", {}).values())
    return res


def load_frames(d):
    files = sorted((f for f in os.listdir(d) if f.lower().endswith(IMG_EXT) and re.match(r"\d+\.", f)), key=lambda f: (int(f.split(".")[0]), f))
    return [np.asarray(Image.open(os.path.join(d, f)).convert("RGBA")) for f in files]


def sibling_heights(entity_anim_dir, skip_slot):
    """Median opaque height of the latest version of every other slot of the entity (scale consistency)."""
    out = {}
    if not entity_anim_dir or not os.path.isdir(entity_anim_dir):
        return out
    for slot in sorted(os.listdir(entity_anim_dir)):
        sd = os.path.join(entity_anim_dir, slot)
        if slot == skip_slot or not os.path.isdir(sd):
            continue
        vers = sorted(v for v in os.listdir(sd) if re.fullmatch(r"v\d+", v))
        for v in reversed(vers):
            fr = load_frames(os.path.join(sd, v))
            if fr:
                out["%s/%s" % (slot, v)] = round(float(np.median([opaque_height(f) for f in fr[::max(1, len(fr) // 8)]])), 1)
                break
    return out


BY = "sprite-animation"
SIDES = {"left": "trái", "right": "phải", "top": "trên", "bottom": "dưới"}


def spans(ns):
    """[7, 8, 9, 12] -> "7-9, 12"."""
    out = []
    for n in sorted(ns):
        if out and n == out[-1][1] + 1:
            out[-1][1] = n
        else:
            out.append([n, n])
    return ", ".join("%d" % a if a == b else "%d-%d" % (a, b) for a, b in out)


def studio_checks(frames, g, slot, min_px=3):
    """The measurements as the studio shows them beside Approve (docs/sync.md "Checks"): "look" = open these frames and
    judge, "info" = a number. Nothing here passes or fails a version: an arrow leaves the frame on purpose."""
    n, out = len(frames), []

    def add(cid, level, en, vi, at=None):
        out.append({"id": cid, "level": level, "text": {"en": en, "vi": vi}, **({"frames": at} if at else {}), "by": BY})

    for side, vi in SIDES.items():
        line = {"left": lambda a: a[:, 0], "right": lambda a: a[:, -1], "top": lambda a: a[0], "bottom": lambda a: a[-1]}[side]
        at = [i + 1 for i, f in enumerate(frames) if int((line(f[..., 3]) > 24).sum()) >= min_px]
        if at:
            every = len(at) == n
            add("edge-" + side, "look",
                "Touches the %s edge in %s: is something cut off?" % (side, "every frame" if every else ("frames " if len(at) > 1 else "frame ") + spans(at)),
                "Chạm cạnh %s ở %s: có gì bị cắt không?" % (vi, "mọi khung" if every else "khung " + spans(at)), at)
    if "seam" in g and not g["seam"]["pass"]:
        add("seam", "look", "The step from the last frame to the first is %.1f times a normal step: does the loop jump?" % g["seam"]["ratio"],
            "Bước từ khung cuối về khung đầu gấp %.1f lần bước thường: vòng lặp có giật không?" % g["seam"]["ratio"], [n, 1])
    e = g["edges"]
    if e["halo_frac"] > 0.02:
        add("halo", "look", "%.0f%% of the outline still has the key colour: is there a coloured rim?" % (e["halo_frac"] * 100),
            "%.0f%% viền còn dính màu nền: có viền màu lạ không?" % (e["halo_frac"] * 100))
    if e["specks_per_frame"] > 1:
        add("specks", "look", "About %.1f loose specks per frame: dirt, or sparks that belong there?" % e["specks_per_frame"],
            "Khoảng %.1f đốm rời mỗi khung: bụi bẩn hay tia lửa cố ý?" % e["specks_per_frame"])
    off = {k: v for k, v in g.get("scale", {}).items() if not v["pass"]}
    for k, v in sorted(off.items(), key=lambda kv: -abs(kv[1]["ratio"] - 1))[:1]:
        falls = re.search(r"death|die|dead|fall|down|crouch|sit|sleep", slot + " " + k)  # these change height on purpose
        add("scale", "info" if falls else "look", "%.2f times as tall as %s: does the size jump when the game switches?" % (v["ratio"], k),
            "Cao gấp %.2f lần %s: đổi hoạt ảnh trong game có bị nhảy cỡ không?" % (v["ratio"], k))
    if "drift_px" in g and not g["drift_px"]["pass"]:
        d, still = g["drift_px"], re.search(r"idle|stand|breath", slot)  # any other slot moves its feet on purpose
        add("drift", "look" if still else "info", "The foot point moves %.1f px sideways and %.1f px up or down." % (d["x"], d["y"]),
            "Điểm chân di chuyển %.1f px ngang và %.1f px dọc." % (d["x"], d["y"]))
    return out


def write_checks(vdir, checks, keep=()):
    """Put the checks into the version's meta.json, in place of this script's earlier ones, except the ids in `keep` (not
    measured this time). Nothing else changes."""
    p = os.path.join(vdir, "meta.json")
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
    meta["checks"] = checks + [c for c in (old if isinstance(old, list) else []) if isinstance(c, dict) and (c.get("by") != BY or c.get("id") in keep)]
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, p)


def print_gates(name, g):
    ok = lambda b: "ok  " if b else "FAIL"
    print("  %s: %d frames %dx%d, anchor %s" % (name, g["frames"], g["size"][0], g["size"][1], g.get("anchor")))
    if "drift_px" in g:
        d = g["drift_px"]
        print("    %s feet drift  x %.1f px, y %.1f px (max %s)" % (ok(d["pass"]), d["x"], d["y"], d["max"]))
    if "seam" in g:
        s = g["seam"]
        print("    %s loop seam   %.2f x the median frame step (max %.1f)" % (ok(s["pass"]), s["ratio"], s["max"]))
    e = g["edges"]
    print("    %s edges       key halo %.2f%%, specks %.2f/frame" % (ok(e["pass"]), e["halo_frac"] * 100, e["specks_per_frame"]))
    if e["ring_px"]:
        print("    note edges       %d opaque px touch the frame border (tight crop, or the subject / a remnant reaches the clip edge)" % e["ring_px"])
    for k, v in g.get("scale", {}).items():
        print("    %s scale       %.0f px tall vs %s %.0f px (x%.2f)" % (ok(v["pass"]), g["opaque_height"], k, v["height"], v["ratio"]))


# ---------------------------------------------------------------- prep

def cmd_prep(a):
    if not a.out and not a.measure:
        die("prep needs --out")
    im = Image.open(a.image).convert("RGBA")
    arr = np.asarray(im).astype(np.float32)
    alpha = arr[..., 3]
    if (alpha < 250).mean() < 0.01:
        if a.bg != "auto":
            die("the image has no transparency; cut the character out first (or pass --bg auto for a plain backdrop)")
        # plain backdrop: key the median border colour, keep the big blobs
        bgc = np.median(border(arr[..., :3]), 0)
        d = np.sqrt(((arr[..., :3] - bgc) ** 2).sum(-1))
        al = np.clip((d - 18.0) / 30.0, 0, 1)
        al = remove_specks(al, int(al.size * 0.002))
        arr[..., 3] = al * 255
        print("prep: no transparency, keyed the plain backdrop %s (check the result: shadows may stay)" % [int(v) for v in bgc], file=sys.stderr)
    ys, xs = np.nonzero(arr[..., 3] > 16)
    if not len(ys):
        die("the image is empty after cut-out")
    arr = arr[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    if a.measure:
        print(json.dumps({"w": int(arr.shape[1]), "h": int(arr.shape[0])}))
        return
    key, key_rgb = parse_key(a.key)
    auto = key == "auto"
    overlap = key_overlap(arr[arr[..., 3] > 128][:, :3])
    if auto:
        key = choose_key(overlap)
    fill = KEYS.get(key) or key_rgb
    name = key if key in KEYS else "#%02x%02x%02x" % fill
    if auto:
        print("prep: key %s; share of the character that has each key colour: %s" % (name, ", ".join("%s %.1f%%" % (k, v * 100) for k, v in overlap.items())), file=sys.stderr)
    if overlap.get(key, 0) > MAX_OVERLAP:
        print("prep: %.1f%% of the character has the key colour %s and will turn see-through%s" % (
            overlap[key] * 100, key, ": no key colour is free, this one is in it least; look at the cut frames" if auto else "; try --key auto"), file=sys.stderr)
    W, H = (int(v) for v in a.size.lower().split("x"))
    sh, sw = arr.shape[:2]
    s = min(a.fill * H / sh, a.max_width * W / sw)
    nw, nh = max(1, round(sw * s)), max(1, round(sh * s))
    sub = Image.fromarray(arr.round().astype(np.uint8), "RGBA").resize((nw, nh), Image.LANCZOS)
    x = int(round(a.x * W - nw / 2)); y = int(round(a.ground * H - nh))
    x = max(0, min(W - nw, x)); y = max(0, min(H - nh, y))
    canvas = Image.new("RGB", (W, H), fill)
    canvas.paste(sub, (x, y), sub)
    canvas.save(a.out)
    info = {"out": a.out, "key": name, "canvas": [W, H], "box": [x, y, nw, nh],
            "subject_overlap": {k: round(v, 4) for k, v in overlap.items()}}
    print(json.dumps(info))


# ---------------------------------------------------------------- cut

def parse_slot(s):
    m = re.fullmatch(r"([A-Za-z0-9][A-Za-z0-9_.-]*)(?:=([\d.]+)-([\d.]+))?(:loop)?", s)
    if not m:
        die("bad --slot %r: use NAME, NAME=START-END (seconds) and optional :loop, e.g. idle=0-3.2:loop" % s)
    return {"name": m.group(1), "t0": float(m.group(2)) if m.group(2) else None,
            "t1": float(m.group(3)) if m.group(3) else None, "loop": bool(m.group(4))}


def find_loop(sigs, i0, i1, min_len, max_len):
    """Best [a, b) inside [i0, i1] where frame b looks most like frame a (so a..b-1 repeats with no jump)."""
    steps = [sig_diff(sigs[i], sigs[i + 1]) for i in range(i0, i1)]
    med = float(np.median(steps)) if steps else 1.0
    best = None
    for a in range(i0, i1 + 1):
        for b in range(a + min_len, min(i1, a + max_len) + 1):
            d = sig_diff(sigs[a], sigs[b])
            # prefer the better match; among near-equal matches prefer the longer loop
            score = d / max(med, 1e-6) - 0.02 * (b - a) / max(1, min_len)
            if best is None or score < best[0]:
                best = (score, a, b, d)
    if best is None:
        return i0, i1 + 1, None
    return best[1], best[2], round(best[3] / max(med, 1e-6), 2)


def next_version(slot_dir):
    vs = [int(v[1:]) for v in os.listdir(slot_dir) if re.fullmatch(r"v\d+", v)] if os.path.isdir(slot_dir) else []
    return "v%02d" % (max(vs) + 1 if vs else 1)


def cmd_cut(a):
    if not shutil.which("ffmpeg"):
        die("ffmpeg is not on PATH (macOS: brew install ffmpeg; Debian/Ubuntu: apt install ffmpeg)")
    if not os.path.isfile(a.clip):
        die("no such clip: " + a.clip)
    slots = [parse_slot(s) for s in a.slot]
    if len(set(s["name"] for s in slots)) != len(slots):
        die("slot names must be unique")
    if a.out and len(slots) != 1:
        die("--out takes one slot; use --entity-dir for several")
    if not a.out and not a.entity_dir:
        die("pass --entity-dir <.../entities/<id>> (writes anim/<slot>/vNN) or --out <version dir>")
    meta_in = {}
    if a.meta:
        with open(a.meta, encoding="utf-8") as f:
            meta_in = json.load(f)

    tmp = tempfile.mkdtemp(prefix="v2f-")
    try:
        subprocess.run(["ffmpeg", "-v", "error", "-i", a.clip, "-vf", "fps=%g" % a.fps, os.path.join(tmp, "%05d.png")], check=True)
        files = sorted(os.listdir(tmp))
        if not files:
            die("ffmpeg produced no frames")
        n = len(files)
        first = np.asarray(Image.open(os.path.join(tmp, files[0])).convert("RGB"))
        key, key_rgb = clip_key(a.key, first)
        lo, hi = a.ramp if a.ramp else RAMP[key]
        speck = int(round(a.speck * first.shape[0] * first.shape[1] / 1e6)) if a.speck else 0
        print("cut: %d frames @%g fps, key %s %s, ramp %g-%g, specks < %d px dropped" % (n, a.fps, key, [int(v) for v in key_rgb], lo, hi, speck))

        ranges = []
        for s in slots:
            i0 = 0 if s["t0"] is None else int(round(s["t0"] * a.fps))
            i1 = n - 1 if s["t1"] is None else min(n - 1, int(round(s["t1"] * a.fps)) - 1)
            if i1 <= i0:
                die("slot %s: empty range" % s["name"])
            ranges.append((i0, i1))
        need = sorted(set(i for i0, i1 in ranges for i in range(i0, i1 + 1)))
        keyed = {}
        for i in need:
            rgb = np.asarray(Image.open(os.path.join(tmp, files[i])).convert("RGB"))
            keyed[i] = key_frame(rgb, key, key_rgb, lo, hi, speck)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    sigs = {i: signature(f) for i, f in keyed.items()}
    picks = []
    for s, (i0, i1) in zip(slots, ranges):
        if s["loop"]:
            min_len = max(4, int(round(a.loop_min * a.fps)))
            max_len = int(round(a.loop_max * a.fps)) if a.loop_max else i1 - i0 + 1
            seq = [sigs[i] for i in range(i0, i1 + 1)]
            la, lb, _ = find_loop(seq, 0, len(seq) - 1, min_len, max_len)
            idx = list(range(i0 + la, i0 + lb))
            print("cut: %s loop frames %d-%d (%.2f-%.2f s), picked by first/last frame match" % (s["name"], idx[0], idx[-1] + 1, idx[0] / a.fps, (idx[-1] + 1) / a.fps))
        else:
            idx = list(range(i0, i1 + 1))
        picks.append(idx)

    # one crop box for every frame of every slot: same scale and same anchor across slots from this clip
    boxes = []
    for idx in picks:
        for i in idx:
            ys, xs = np.nonzero(keyed[i][..., 3] > 24)
            if len(ys):
                boxes.append((xs.min(), ys.min(), xs.max(), ys.max()))
    if not boxes:
        die("every frame is empty after keying: wrong key colour? try --key")
    H0, W0 = first.shape[:2]
    x0 = max(0, min(b[0] for b in boxes) - a.pad); y0 = max(0, min(b[1] for b in boxes) - a.pad)
    x1 = min(W0, max(b[2] for b in boxes) + 1 + a.pad); y1 = min(H0, max(b[3] for b in boxes) + 1 + a.pad)
    scale = min(1.0, a.size / float(max(x1 - x0, y1 - y0)))
    ow, oh = max(1, int(round((x1 - x0) * scale))), max(1, int(round((y1 - y0) * scale)))

    def finish(f):
        im = Image.fromarray(f[y0:y1, x0:x1], "RGBA")
        if (ow, oh) != im.size:
            im = im.convert("RGBa").resize((ow, oh), Image.LANCZOS).convert("RGBA")
        return np.asarray(im)

    total_cost = meta_in.get("cost")
    if isinstance(total_cost, (int, float)):
        cost = round(total_cost / len(slots), 4)
    else:  # a generated clip without a price: no cost at all, 0 would say it was free
        cost = a.cost if a.cost is not None else None if "cost" in meta_in else 0
    report = {}
    for s, idx in zip(slots, picks):
        frames = [finish(keyed[i]) for i in idx]
        if s["loop"] and a.crossfade > 0 and idx[0] >= a.crossfade:
            k = a.crossfade
            lead = [finish(keyed[idx[0] - k + j]) for j in range(k)]
            for j in range(k):
                w = (j + 1) / (k + 1.0)
                fa = frames[len(frames) - k + j].astype(np.float32); fb = lead[j].astype(np.float32)
                frames[len(frames) - k + j] = (fa * (1 - w) + fb * w).round().astype(np.uint8)
        if a.out:
            vdir = a.out
        else:
            sdir = os.path.join(a.entity_dir, "anim", s["name"])
            vdir = os.path.join(sdir, next_version(sdir))
        if os.path.isdir(vdir) and os.listdir(vdir):
            die("%s already has files: never overwrite a version, pick a new one" % vdir)
        os.makedirs(vdir, exist_ok=True)
        ext = a.format
        for j, f in enumerate(frames):
            p = os.path.join(vdir, "%04d.%s" % (j + 1, ext))
            if ext == "webp":
                Image.fromarray(f, "RGBA").save(p, "WEBP", quality=a.quality, method=6)
            else:
                Image.fromarray(f, "RGBA").save(p, optimize=True)
        sib = sibling_heights(os.path.join(a.entity_dir, "anim") if a.entity_dir else None, s["name"])
        g = gates(frames, s["loop"], key, a.max_drift, sib)
        meta = {
            "fps": int(a.fps) if float(a.fps).is_integer() else a.fps,
            "anchor": g.get("anchor", [0.5, 1.0]),
            "model": meta_in.get("model", a.model or "unknown") + " + chroma key and frame cut (video2frames.py)",
            **({"cost": cost} if cost is not None else {}),
            "note": (a.note + " " if a.note else "") + "Cut %.2f-%.2f s%s from %s%s." % (
                idx[0] / a.fps, (idx[-1] + 1) / a.fps, " (loop by frame match)" if s["loop"] else "",
                os.path.basename(a.clip), "; clip cost split over %d slots" % len(slots) if len(slots) > 1 and total_cost else ""),
            "time": datetime.datetime.now().replace(microsecond=0).isoformat(),
            "loop": s["loop"],
            "checks": studio_checks(frames, g, s["name"]),
        }
        if meta_in.get("prompt") or a.prompt:
            meta["prompt"] = meta_in.get("prompt") or a.prompt
        with open(os.path.join(vdir, "meta.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=1, ensure_ascii=False)
            f.write("\n")
        print("wrote %s (%d frames)" % (vdir, len(frames)))
        print_gates(s["name"], g)
        report[s["name"]] = {"dir": vdir, **g}
    if a.report:
        with open(a.report, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=1)
    if a.strict and not all(r["pass"] for r in report.values()):
        sys.exit(2)


def cmd_scan(a):
    """Timeline of a clip: motion per frame and distance to the first frame, to choose --slot ranges."""
    if not shutil.which("ffmpeg"):
        die("ffmpeg is not on PATH")
    tmp = tempfile.mkdtemp(prefix="v2f-")
    try:
        subprocess.run(["ffmpeg", "-v", "error", "-i", a.clip, "-vf", "fps=%g,scale=160:-2" % a.fps, os.path.join(tmp, "%05d.png")], check=True)
        files = sorted(os.listdir(tmp))
        first = np.asarray(Image.open(os.path.join(tmp, files[0])).convert("RGB"))
        key, key_rgb = clip_key(a.key, first)
        lo, hi = RAMP[key]
        sigs = [signature(key_frame(np.asarray(Image.open(os.path.join(tmp, f)).convert("RGB")), key, key_rgb, lo, hi, 0), 48) for f in files]
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    steps = [0.0] + [sig_diff(sigs[i - 1], sigs[i]) for i in range(1, len(sigs))]
    med = float(np.median(steps[1:])) or 1.0
    print("  time  motion  vs-first   (motion = change from the previous frame / median; vs-first = distance to frame 0 / median)")
    for i, st in enumerate(steps):
        d0 = sig_diff(sigs[0], sigs[i]) / med
        print("%6.2f  %6.2f  %8.2f  %s" % (i / a.fps, st / med, d0, "#" * min(40, int(round(st / med * 4)))))


def cmd_check(a):
    key = a.key if a.key == "none" else parse_key(a.key)[0]
    frames = load_frames(a.dir)
    if not frames:
        die("no numbered frames (0001.png / .webp) in " + a.dir)
    if len(set(f.shape for f in frames)) != 1:
        die("frames have different sizes")
    slot_dir = os.path.dirname(os.path.abspath(a.dir))
    sib = sibling_heights(os.path.dirname(slot_dir), os.path.basename(slot_dir))
    loop = a.loop
    try:
        with open(os.path.join(a.dir, "meta.json"), encoding="utf-8") as f:
            loop = loop or json.load(f).get("loop") is True
    except (OSError, ValueError, AttributeError):
        pass
    g = gates(frames, loop, key, a.max_drift, sib)
    found = studio_checks(frames, g, os.path.basename(slot_dir))
    if a.write:
        write_checks(a.dir, found, [i for i, seen in (("seam", loop), ("halo", key in KEYS)) if not seen])
    if a.json:
        print(json.dumps({**g, "checks": found}, indent=1))
    else:
        print_gates(os.path.relpath(a.dir), g)
        for c in found:
            print("    %-4s %s" % (c["level"], c["text"]["en"]))
        print("  %s" % ("all gates pass" if g["pass"] else "some gates fail: see above"))
        if a.write:
            print("  wrote %d checks to %s" % (len(found), os.path.join(a.dir, "meta.json")))
    sys.exit(0 if g["pass"] or not a.strict else 2)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("prep", help="character image -> first frame on a flat key canvas")
    p.add_argument("image")
    p.add_argument("--out")
    p.add_argument("--measure", action="store_true", help="only print the cut-out subject size as JSON")
    p.add_argument("--key", default="auto", help="auto (the first of magenta, green, blue that the character does not have), magenta, green, blue or #rrggbb (cut by colour distance: no spill removal, no halo check)")
    p.add_argument("--size", default="720x1280", help="canvas WxH, use a size the video model accepts (default 720x1280)")
    p.add_argument("--fill", type=float, default=0.62, help="character height / canvas height (default 0.62)")
    p.add_argument("--max-width", type=float, default=0.8, help="character width / canvas width cap (default 0.8)")
    p.add_argument("--ground", type=float, default=0.86, help="feet line / canvas height (default 0.86)")
    p.add_argument("--x", type=float, default=0.5, help="character centre / canvas width; 0.4 leaves room for an action to the right")
    p.add_argument("--bg", default="none", choices=["none", "auto"], help="auto: key a plain backdrop when the image has no alpha")
    p.set_defaults(fn=cmd_prep)

    c = sub.add_parser("cut", help="flat-key clip -> transparent frames per slot")
    c.add_argument("clip")
    c.add_argument("--slot", action="append", required=True, help="NAME[=START-END][:loop] in seconds; repeat for several slots from one clip")
    c.add_argument("--fps", type=float, default=12)
    c.add_argument("--key", default="auto", help="auto (magenta, green or blue, from the clip border), magenta, green, blue or #rrggbb (cut by colour distance: no spill removal, no halo check)")
    c.add_argument("--ramp", type=float, nargs=2, metavar=("LO", "HI"), help="keyness ramp (default 40 110 for magenta, green and blue)")
    c.add_argument("--speck", type=float, default=60, help="drop loose blobs smaller than this many px per megapixel of source (0 = keep all)")
    c.add_argument("--size", type=int, default=384, help="longest side of the output frames (default 384)")
    c.add_argument("--pad", type=int, default=6, help="px of transparent margin around the shared crop box (source px)")
    c.add_argument("--loop-min", type=float, default=1.5, help="shortest loop in seconds (default 1.5)")
    c.add_argument("--loop-max", type=float, default=0, help="longest loop in seconds (default: the slot range)")
    c.add_argument("--crossfade", type=int, default=0, help="blend the last N loop frames into the frames before the loop start")
    c.add_argument("--format", default="webp", choices=["webp", "png"])
    c.add_argument("--quality", type=int, default=82, help="webp quality (default 82)")
    c.add_argument("--max-drift", type=float, default=4.0, help="feet drift gate in output px (default 4)")
    c.add_argument("--entity-dir", help="…/entities/<id>: writes anim/<slot>/v<NN+1> per slot")
    c.add_argument("--out", help="exact version dir (one slot only)")
    c.add_argument("--meta", help="JSON from animate.mjs (model, cost, prompt) to copy into meta.json")
    c.add_argument("--model"); c.add_argument("--cost", type=float); c.add_argument("--prompt"); c.add_argument("--note")
    c.add_argument("--report", help="write the gate results as JSON here")
    c.add_argument("--strict", action="store_true", help="exit 2 when a gate fails")
    c.set_defaults(fn=cmd_cut)

    sc = sub.add_parser("scan", help="print a motion timeline of a clip to choose slot ranges")
    sc.add_argument("clip")
    sc.add_argument("--fps", type=float, default=12)
    sc.add_argument("--key", default="auto")
    sc.set_defaults(fn=cmd_scan)

    k = sub.add_parser("check", help="quality gates for an existing version folder")
    k.add_argument("dir")
    k.add_argument("--loop", action="store_true", help="the slot loops: check the seam (default: `loop` in meta.json)")
    k.add_argument("--key", default="none", help="key the clip was made on, for the halo check: magenta, green or blue (default none: not checked)")
    k.add_argument("--write", action="store_true", help="put the checks into the version's meta.json, where the studio shows them beside Approve")
    k.add_argument("--max-drift", type=float, default=4.0)
    k.add_argument("--json", action="store_true")
    k.add_argument("--strict", action="store_true")
    k.set_defaults(fn=cmd_check)

    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
