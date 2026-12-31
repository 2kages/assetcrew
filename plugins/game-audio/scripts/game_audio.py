#!/usr/bin/env python3
"""game-audio: sound effects, music loops and voice lines for a game in AssetCrew.

    python3 game_audio.py sfx   <id> --prompt "a wooden arrow leaves a bow: string twang, short whoosh" [--takes 4]
    python3 game_audio.py music <id> --prompt "driving folk battle music, frame drums, fiddle" [--bpm 128] [--takes 2]
    python3 game_audio.py voice <id> --text "Hold the line!" [--voice Charon] [--style "deep, brave, shouted"]
    python3 game_audio.py check <file.ogg> [--preview /tmp/twice.ogg]     # loop seam + loudness of any file

Each run writes a new version `audio/<sound|music|voice>/<id>/v<NN+1>/<A|B|C…>.ogg` (Opus) + `meta.json` (model, cost,
prompt, per-take loudness / loop / seam data) at the game's layout paths (docs/sync.md); nothing is overwritten.
Music is cut into a seamless loop (loop point search, equal-power crossfade of the tail into the head), set to a
constant loudness (default -16 LUFS, true peak about -1 dBTP or lower) and seam-checked on the encoded file.
--from-file runs local files through the same processing (no generation, cost 0). --dry-run prints and calls nothing.
Needs: python3 (3.9+), ffmpeg + ffprobe (with libopus), RUNWARE_API_KEY for generation.
"""
from __future__ import annotations

import argparse
import http.client
import json
import math
import os
import re
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

sys.dont_write_bytecode = True  # no __pycache__ next to the scripts (they live in the repo)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dsp  # noqa: E402
import studio  # noqa: E402
from studio import die  # noqa: E402

KEYS = "ABCDEFGHIJKL"
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")
KIND_DIR = {"sfx": "sound", "music": "music", "voice": "voice"}

# Runware audio models. Prices measured with includeCost on 2026-12-10.
MODELS = {
    "sfx": {
        "mirelo": {"air": "mirelo:1@1", "label": "Mirelo SFX 1.5", "price": 0.01, "unit": "second", "perSecond": True},
    },
    "music": {
        "lyria": {"air": "google:lyria@3-clip", "label": "Lyria 3 Clip", "price": 0.04, "unit": "30 s clip"},
        "ace": {"air": "runware:ace-step@v1.5-xl-sft", "label": "ACE-Step v1.5 XL SFT", "price": 0.009, "unit": "60 s run (80 s: $0.011)"},
        "minimax": {"air": "minimax:music@2.6", "label": "MiniMax Music 2.6", "price": 0.15, "unit": "track"},
    },
    "voice": {
        "gemini-tts": {"air": "google:gemini@3.8-flash-tts", "label": "Gemini 3.8 Flash TTS", "price": 0.0017, "unit": "line"},
    },
}
DEFAULT_MODEL = {"sfx": "mirelo", "music": "lyria", "voice": "gemini-tts"}

MUSIC_TAIL = ("Instrumental only, no vocals. Constant arrangement from the first bar to the last: no intro, no ending, "
              "no fade-out, so it loops seamlessly as video game background music.")
SFX_TAIL = "One isolated game sound effect, close and clean, no music, no voices, no background ambience."
ACE_NEG = "vocals, singing, lyrics, choir, speech, fade in, fade out, silence, low quality, distorted"


# ------------------------------------------------------------------------------------------------------------- Runware
# what a broken connection or a cut-off answer raises; the request may have arrived
NET_ERRORS = (OSError, http.client.HTTPException, ValueError)


def _rw(tasks: list[dict], key: str, timeout: float = 120) -> dict:
    req = urllib.request.Request("https://api.runware.ai/v1", json.dumps(tasks).encode(),
                                 {"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        # a gateway error says nothing about the task, nor does a poll that is turned away for coming too often
        if e.code >= 500 or (e.code == 429 and tasks[0]["taskType"] == "getResponse"):
            raise ConnectionError(f"HTTP {e.code}")
        try:
            return json.loads(e.read() or b"{}")
        except ValueError:
            return {"errors": [{"message": f"HTTP {e.code}"}]}


def runware_audio(task: dict, n: int, max_wait: float = 900) -> list[dict]:
    """Submit once (async), then poll. Never resubmit with a new task id: that can be billed twice. Returns the finished
    takes ({url, cost, seed, taskUUID}); a take that ends in an error does not lose the others."""
    key = os.environ.get("RUNWARE_API_KEY", "").strip()
    if not key:
        die("set RUNWARE_API_KEY in the environment (or in AssetCrew: Settings > Plugins)")
    task = {"taskType": "audioInference", "taskUUID": str(uuid.uuid4()), "outputType": "URL", "outputFormat": "WAV",
            "deliveryMethod": "async", "includeCost": True, "numberResults": n, **task}
    try:
        res = _rw([task], key)
        if res.get("errors"):
            e = res["errors"][0]
            die(f"Runware: {e.get('message')} ({e.get('parameter', '')}) {e.get('documentation', '')}")
    except urllib.error.URLError as e:  # connection refused, DNS…: nothing was sent
        die(f"could not reach Runware: {e}")
    except NET_ERRORS as e:  # the task may still have been accepted: poll for it
        print(f"submit: {e}; polling for the result anyway", file=sys.stderr)
    got: dict[str, dict] = {}
    failed, said = 0, set()
    t0 = news = time.time()
    while len(got) < n:
        time.sleep(4)
        if time.time() - t0 > max_wait:
            if got:
                break
            die(f"no result after {max_wait:.0f} s (task {task['taskUUID']}); it may still finish: check my.runware.ai")
        try:
            res = _rw([{"taskType": "getResponse", "taskUUID": task["taskUUID"]}], key, timeout=60)
        except NET_ERRORS as e:
            print(f"poll: {e}", file=sys.stderr); continue
        errors = [e for e in res.get("errors") or [] if "processing" not in str(e.get("message", "")).lower()]
        waiting = len(errors) < len(res.get("errors") or [])
        bad = []
        for d in res.get("data") or []:
            if d.get("status") == "error":
                bad.append(d)
            elif d.get("audioURL"):
                k = d.get("audioUUID") or d["audioURL"]
                if k not in got:
                    news = time.time()
                got[k] = d
            else:
                waiting = True
        for text in [str(e.get("message")) for e in errors] + [json.dumps(d)[:400] for d in bad]:
            if text not in said:
                said.add(text); print(f"Runware: {text} (task {task['taskUUID']})", file=sys.stderr)
        # one error can stand for several takes: stop when this answer accounts for all takes, or when nothing new came
        # for a minute after an error
        now_failed = max(len(errors), len(bad))
        if now_failed > failed:
            failed = now_failed; news = time.time()
        if failed and not waiting and ((now_failed and len(got) + now_failed >= n) or time.time() - news > 60):
            break
    if not got:
        die("no take was made, see the error above")
    if len(got) < n:
        print(f"{len(got)} of {n} takes came back; going on with those", file=sys.stderr)
    return [{"url": d["audioURL"], "cost": d.get("cost"), "seed": d.get("seed"), "taskUUID": task["taskUUID"]} for d in got.values()]


def download(url: str) -> bytes:
    """The file behind `url`, or b"" after several tries."""
    for i in range(6):
        try:
            with urllib.request.urlopen(url, timeout=300) as u:
                return u.read()
        except NET_ERRORS as e:
            print(f"download: {e}", file=sys.stderr)
            if i < 5:
                time.sleep(5 * (i + 1))
    return b""


# ---------------------------------------------------------------------------------------------------------------- gate
def gate(text: str, force: bool):
    errors, warns = [], []
    words = len(re.findall(r"\w+", text))
    if words > 160:
        errors.append(f"prompt is {words} words; keep it short (genre, instruments, tempo / key, mood) and listen to the result")
    elif words > 80:
        warns.append(f"prompt is {words} words (aim for under 80)")
    if re.search(r"\bin the style of\b|\bsounds? like [A-Z]|\bby [A-Z][a-z]+ [A-Z][a-z]+", text):
        errors.append("prompt names an artist, composer or another work; describe instruments, tempo and mood instead")
    for w in warns:
        print(f"gate warning: {w}", file=sys.stderr)
    if errors:
        for e in errors:
            print(f"gate: {e}", file=sys.stderr)
        if not force:
            die("prompt gate failed (fix the prompt, or --force if you are sure)")


# --------------------------------------------------------------------------------------------------------------- takes
def process_take(kind: str, raw: Path, out: Path, work: Path, a) -> dict:
    info: dict = {}
    if kind == "music":
        wav = work / f"{out.stem}.src.wav"
        dsp.to_wav(raw, wav, 2)
        info["sourceSeconds"] = round(dsp.duration(wav), 2)
        if a.no_loop:
            cut = work / f"{out.stem}.cut.wav"
            dsp.trim_silence(wav, cut, -55, a.max_seconds, fade_out=1.5)
        else:
            lp = dsp.find_loop(wav, a.max_seconds, a.min_seconds, a.bpm, a.beats_per_bar, a.skip, xfade=a.crossfade)
            cut = work / f"{out.stem}.loop.wav"
            dsp.render_loop(wav, cut, lp["start"], lp["length"], a.crossfade)
            info["loop"] = {**lp, "crossfade": a.crossfade}
        ld = dsp.loudness(cut)
        gain = min(a.lufs - ld["lufs"], -1.5 - ld["truePeak"])  # Opus can overshoot the peak by ~0.5 dB
        dsp.encode(cut, out, a.bitrate or "96k", 2, gain)
    elif kind == "sfx":
        cut = work / f"{out.stem}.cut.wav"
        dsp.trim_relative(raw, cut, 30, 40, (a.duration or 2) + 1.0, fade_out=0.04)
        peak = dsp.loudness(cut)["truePeak"] if dsp.duration(cut) >= 0.4 else dsp.peak_db(cut)
        gain = -2.0 - peak  # peak-normalized: true peak about -1.5 dBTP after Opus
        dsp.encode(cut, out, a.bitrate or ("96k" if a.stereo else "64k"), 2 if a.stereo else 1, gain)
    else:
        cut = work / f"{out.stem}.cut.wav"
        dsp.trim_relative(raw, cut, 35, 45, None, fade_out=0.06)
        ld = dsp.loudness(cut)
        gain = min(a.lufs - ld["lufs"], -1.5 - ld["truePeak"])  # Opus can overshoot the peak by ~0.5 dB
        dsp.encode(cut, out, a.bitrate or "48k", 1, gain)
    after = dsp.loudness(out) if dsp.duration(out) >= 0.4 else {}
    info.update({"seconds": round(dsp.duration(out), 2), **({"lufs": round(after["lufs"], 1), "truePeak": round(after["truePeak"], 1)} if after else {}),
                 "bytes": out.stat().st_size})
    if kind == "music" and not a.no_loop:
        info["seam"] = dsp.seam_check(out)
    info["checks"] = dsp.studio_checks(info)
    return info


def next_version(d: Path) -> int:
    vs = [int(m.group(1)) for p in d.glob("v*") if p.is_dir() and (m := re.match(r"^v(\d+)$", p.name))] if d.is_dir() else []
    return max(vs, default=0) + 1


def cmd_generate(kind: str, a, proj: studio.Project):
    if not ID_RE.match(a.id):
        die(f"bad id {a.id!r}: letters, digits, _ . - and starting with a letter or digit")
    try:
        dsp.need_ffmpeg(); dsp.opus_codec()
    except dsp.DspError as e:
        die(str(e))
    models = MODELS[kind]
    mkey = a.model or DEFAULT_MODEL[kind]
    m = models.get(mkey) or next((v for v in models.values() if v["air"] == mkey), None) or {"air": mkey, "label": mkey, "price": None, "unit": "call"}
    files = [Path(f) for f in (a.from_file or [])]
    n = len(files) or a.takes
    if n > len(KEYS):
        die(f"at most {len(KEYS)} takes per version")

    task: dict = {"model": m["air"]}
    if kind == "voice":
        text = a.text or a.prompt
        if not text and not files:
            die("voice needs --text")
        prompt = text or ""
        task["speech"] = {"text": text, **({"voice": a.voice} if a.voice else {})}
        if a.style:
            task["settings"] = {"style": a.style}
    else:
        if not a.prompt and not files:
            die("--prompt is needed")
        prompt = (a.prompt or "").strip()
        if not prompt:
            pass  # --from-file without a prompt: nothing generated, nothing to describe
        elif kind == "music":
            tempo = ", ".join(x for x in (a.key, f"{a.bpm:g} BPM" if a.bpm else "") if x)
            if tempo and tempo.lower() not in prompt.lower():
                prompt = f"{prompt.rstrip('. ')}. {tempo}."
            if not a.vocals:
                prompt = f"{prompt} {MUSIC_TAIL}"
            if m["air"].startswith("runware:ace-step"):
                task.update(duration=a.gen_seconds or 60, steps=50, negativePrompt=ACE_NEG,
                            settings={"vocalLanguage": "unknown", "timeSignature": a.beats_per_bar,
                                      **({"bpm": int(a.bpm)} if a.bpm else {}), **({"keyScale": a.key} if a.key else {})})
            elif m["air"].startswith("minimax:"):
                task["settings"] = {"instrumental": not a.vocals}
        else:
            prompt = f"{prompt.rstrip('. ')}. {SFX_TAIL}"
            task["duration"] = a.duration or 2
        if prompt:
            task["positivePrompt"] = prompt
    if prompt and not files:
        gate(a.prompt or prompt, a.force)

    base = proj.base_dir / "audio" / KIND_DIR[kind] / a.id
    vn = next_version(base)
    keys = list(KEYS[:n])
    each = (m.get("price") or 0) * ((a.duration or 2) if m.get("perSecond") else 1)
    est = f"   est. ${each * n:.4f} ({m['label']}, ${m['price']}/{m['unit']})" if each and not files else ""
    print(f"model: {m['label']} ({m['air']}) on Runware" if not files else f"from files: {', '.join(map(str, files))}")
    if prompt:
        print(f"prompt: {prompt}")
    print(f"→ {proj.rel(base)}/v{vn:02d}/{{{','.join(keys)}}}.ogg + meta.json{est}")
    if a.dry_run:
        if not files:
            print("request: " + json.dumps({k: v for k, v in task.items() if k != "positivePrompt"}))
        return

    if files:
        raws = []
        for f in files:  # a raw take made by this script carries its provenance in <file>.json
            side = f.with_suffix(".json")
            prov = json.loads(side.read_text("utf-8")) if side.exists() else {}
            raws.append({"path": f, "cost": prov.get("cost", 0.0), "seed": prov.get("seed"), "model": prov.get("model"),
                         "prompt": prov.get("prompt")})
    else:
        if not os.environ.get("RUNWARE_API_KEY", "").strip():
            die("set RUNWARE_API_KEY in the environment (or in AssetCrew: Settings > Plugins)")
        raw_dir = Path(a.raw_dir or Path(tempfile.gettempdir()) / "game-audio" / f"{a.id}-{time.strftime('%Y%m%d-%H%M%S')}")
        res = runware_audio(task, n)
        # a paid take is logged before its download, which can fail
        for k, r in zip(keys, res):
            studio.log_cost(studio.cost_log_path(a.cost_log, proj), m["air"], r["cost"], f"{proj.rel(base)}/v{vn:02d}/{k}.ogg")
        raw_dir.mkdir(parents=True, exist_ok=True)
        raws = []
        for k, r in zip(keys, res):
            data = download(r["url"])
            if not data:
                print(f"take {k}: paid ({'unknown cost' if r['cost'] is None else '$%s' % r['cost']}, logged) but the download failed. "
                      f"Fetch it later and pass it with --from-file: {r['url']}", file=sys.stderr); continue
            p = raw_dir / f"{k}.wav"; p.write_bytes(data)
            prov = {"model": f"{m['label']} ({m['air']}) on Runware", "cost": r["cost"], "seed": r["seed"], "prompt": prompt,
                    "taskUUID": r["taskUUID"], "time": studio.now_iso()}
            p.with_suffix(".json").write_text(json.dumps(prov, indent=1, ensure_ascii=False) + "\n", "utf-8")
            raws.append({"key": k, "path": p, **prov})
        if raws:
            print(f"raw takes kept in {raw_dir} (re-cut them for free with --from-file)")
    if not raws:
        die("no takes came back")
    base.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix=f".v{vn:02d}-", dir=base))  # same folder, so the rename below is atomic
    takes = {}
    try:
        for k, r in ((r.get("key") or keys[i], r) for i, r in enumerate(raws)):
            try:
                info = process_take(kind, r["path"], work / f"{k}.ogg", work, a)
            except dsp.DspError as e:
                print(f"take {k}: {e}", file=sys.stderr); continue
            takes[k] = {**info, "cost": r["cost"], **({"seed": r["seed"]} if r.get("seed") is not None else {}),
                        **({"model": r["model"]} if files and r.get("model") else {}),
                        **({"prompt": r["prompt"]} if files and r.get("prompt") and r["prompt"] != prompt else {})}
            for tmpf in work.glob(f"{k}.*.wav"):
                tmpf.unlink()
        if not takes:
            die("no take survived processing")
        known = [float(r["cost"]) for r in raws if r["cost"] is not None]
        total = round(sum(known), 6) if known else None
        models = list(dict.fromkeys(r.get("model") or "local file" for r in raws)) if files else [f"{m['label']} ({m['air']}) on Runware"]
        prompts = list(dict.fromkeys(r["prompt"] for r in raws if r.get("prompt"))) if files else []
        meta = {"model": " + ".join(models), "cost": total, "prompt": prompt or (prompts[0] if len(prompts) == 1 else None), "note": a.note or None, "time": studio.now_iso(), "kind": kind,
                "provider": "runware" if not files or any(r.get("model") for r in raws) else None,
                "settings": {k: v for k, v in {"bpm": a.bpm, "key": getattr(a, "key", None), "voice": getattr(a, "voice", None),
                                                "style": getattr(a, "style", None), "duration": getattr(a, "duration", None) if kind == "sfx" else None,
                                                "lufs": a.lufs if kind != "sfx" else None, "loop": (not a.no_loop) if kind == "music" else None}.items() if v is not None},
                "takes": takes}
        (work / "meta.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n", "utf-8")
        while True:  # never overwrite: claim the next free version number
            out_dir = base / f"v{vn:02d}"
            try:
                os.rename(work, out_dir); break
            except OSError:
                if not out_dir.exists():
                    raise
                vn += 1
    finally:
        if work.exists():
            shutil.rmtree(work, ignore_errors=True)
    print(f"\nwrote {proj.rel(out_dir)} ({'cost unknown' if total is None else f'${total:.4f}'})")
    for k, t in takes.items():
        seam = t.get("seam")
        print(f"  {k}.ogg  {t['seconds']} s  {t['bytes'] // 1024} KB" + (f"  {t['lufs']} LUFS  {t['truePeak']} dBTP" if "lufs" in t else "")
              + (f"  loop {t['loop']['start']}+{t['loop']['length']} s" if "loop" in t else "")
              + (f"  seam: {'no click / level jump' if seam['ok'] else 'CLICK OR LEVEL JUMP'} (jump {seam.get('jump')}, step {seam.get('levelStepDb')} dB)" if seam else ""))
    check_studio(proj, a.id, out_dir.name, list(takes))
    print("\nListen to every take before telling the person" + (" (music: the seam check only catches clicks and level "
          "jumps, not a phrase or arrangement reset; listen to the loop played twice, "
          "`game_audio.py check <take.ogg> --preview /tmp/twice.ogg`)." if kind == "music" else "."))


def check_studio(proj: studio.Project, aid: str, version: str, keys: list[str]):
    if not proj.id:
        print("check: no project id (pass --project); skipped the studio check"); return
    d = studio.http_json(f"{proj.server}/api/p/{proj.id}/audio")
    if d is None:
        print(f"check: studio not reachable at {proj.server}; start it and open Audio, or run "
              f"`curl -s {proj.server}/api/p/{proj.id}/audio`"); return
    item = next((x for x in d if x.get("id") == aid), None)
    got = [t for t in (item or {}).get("takes", []) if f"/{version}/" in t.get("path", "")]
    if len(got) != len(keys):
        print(f"check FAILED: the studio lists {len(got)} of {len(keys)} takes for {aid} {version}; the path does not match the layout")
        sys.exit(3)
    print(f"check ok: studio lists {aid} {version} with {len(got)} takes")
    if not item.get("description"):
        print(f"TODO: {aid} has no description, so the reviewer cannot tell what it is for. Write names, description (when it plays, "
              f"what it should sound like) and image or entity into {item.get('path')}/meta.json")


def cmd_check(a):
    try:
        dsp.need_ffmpeg()
        p = Path(a.file)
        if not p.is_file():
            die(f"no such file: {p}")
        seconds = dsp.duration(p)
        if seconds <= 0:
            die(f"cannot read audio from {p}")
        long = seconds >= 0.4  # loudness needs 400 ms
        out = {"seconds": round(seconds, 2), **(dsp.loudness(p) if long else {}), **({} if a.one_shot or plays_once(p) else {"seam": dsp.seam_check(p)})}
        out["checks"] = dsp.studio_checks(out)
        if a.write:
            write_checks(p, out["checks"])
        if a.preview:
            dsp.preview_twice(p, Path(a.preview)); out["preview"] = a.preview
    except dsp.DspError as e:
        die(str(e))
    print(json.dumps({k: None if isinstance(v, float) and not math.isfinite(v) else v for k, v in out.items()}, indent=1))


def plays_once(take: Path) -> bool:
    """A sound effect or a voice line has no loop point: known from the version's meta.json, else from audio/<kind>/<id>/<version>/."""
    try:
        meta = json.loads((take.parent / "meta.json").read_text("utf-8"))
        kind, loop = meta.get("kind"), (meta.get("settings") or {}).get("loop")
    except (OSError, ValueError, AttributeError):
        kind = loop = None
    if loop is not None:
        return loop is False
    parts = take.resolve().parts
    return (kind or (parts[-4] if len(parts) > 3 else "")) in ("sfx", "sound", "sounds", "voice", "voices", "vo")  # the names the studio knows


def write_checks(take: Path, checks: list):
    """Put the checks into the version's meta.json (takes.<take>.checks), in place of this script's earlier ones."""
    p = take.parent / "meta.json"
    try:
        meta = json.loads(p.read_text("utf-8")) if p.exists() else {}
    except ValueError as e:
        die(f"{p} is not valid JSON ({e}): repair it first")
    takes = meta.setdefault("takes", {}) if isinstance(meta, dict) else None
    t = takes.setdefault(take.stem, {}) if isinstance(takes, dict) else None
    if not isinstance(t, dict):
        die(f"{p}: \"takes\" is not an object of takes: repair it first")
    old = t.get("checks")
    t["checks"] = checks + [c for c in (old if isinstance(old, list) else []) if isinstance(c, dict) and c.get("by") != "game-audio"]
    tmp = p.with_name("meta.json.tmp")
    tmp.write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n", "utf-8")
    os.replace(tmp, p)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("id", help="sound / music / voice id (folder name)")
    common.add_argument("--root", help="game repo (default: current folder)")
    common.add_argument("--base", help="layout base inside the repo (default: asset-studio)")
    common.add_argument("--project", help="studio project id (default: from `assetcrew project which`)")
    common.add_argument("--server", help="studio URL (default: http://127.0.0.1:8790 or ASSETCREW_URL)")
    common.add_argument("--model", help="model preset (see README) or a Runware model id")
    common.add_argument("--takes", type=int, default=2, help="takes per version (A, B, C…), default 2")
    common.add_argument("--from-file", action="append", help="process a local audio file as a take instead of generating (repeatable)")
    common.add_argument("--raw-dir", help="where the raw downloads are kept (default: a temp folder, printed)")
    common.add_argument("--note", help="note for meta.json")
    common.add_argument("--bitrate", help="Opus bitrate (default: music 96k, sfx 64k mono, voice 48k mono)")
    common.add_argument("--lufs", type=float, default=-16.0, help="music / voice loudness target, constant gain (default -16)")
    common.add_argument("--force", action="store_true", help="send even if the prompt gate fails")
    common.add_argument("--dry-run", action="store_true", help="print the request, paths and estimated cost; call nothing")
    common.add_argument("--cost-log", help="append paid calls to this file (else ASSETCREW_COST_LOG, else <game>/asset-studio/costs.jsonl)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("sfx", parents=[common], help="sound effect takes")
    s.add_argument("--prompt"); s.add_argument("--duration", type=float, default=2.0, help="seconds asked of the model (default 2)")
    s.add_argument("--stereo", action="store_true", help="keep stereo (default mono)")
    mu = sub.add_parser("music", parents=[common], help="music loop takes")
    mu.add_argument("--prompt"); mu.add_argument("--bpm", type=float); mu.add_argument("--key", help='e.g. "D minor"')
    mu.add_argument("--beats-per-bar", type=int, default=4)
    mu.add_argument("--max-seconds", type=float, default=45.0, help="longest loop (default 45)")
    mu.add_argument("--min-seconds", type=float, default=16.0, help="shortest loop (default 16)")
    mu.add_argument("--skip", type=float, default=0.0, help="seconds to skip at the start before the loop may begin")
    mu.add_argument("--crossfade", type=float, default=1.5, help="seam crossfade in seconds (default 1.5)")
    mu.add_argument("--gen-seconds", type=float, help="length asked of models that take one (ACE-Step; default 60)")
    mu.add_argument("--no-loop", action="store_true", help="a one-shot cue: trim and fade instead of looping")
    mu.add_argument("--vocals", action="store_true", help="allow vocals (default: instrumental)")
    v = sub.add_parser("voice", parents=[common], help="voice line takes")
    v.add_argument("--text"); v.add_argument("--prompt", help=argparse.SUPPRESS)
    v.add_argument("--voice", help="voice name, e.g. Charon, Fenrir, Kore, Puck (Gemini TTS)")
    v.add_argument("--style", help="delivery direction, e.g. 'deep, brave, shouted over battle'")
    c = sub.add_parser("check", help="loop seam + loudness of an audio file")
    c.add_argument("file"); c.add_argument("--write", action="store_true", help="put the checks into the version's meta.json, where the studio shows them beside the take")
    c.add_argument("--one-shot", action="store_true", help="not a loop: skip the seam"); c.add_argument("--preview", help="also write the file played twice in a row (listen to the seam)")
    a = ap.parse_args(argv)
    if a.cmd == "check":
        return cmd_check(a)
    for k, dflt in (("bpm", None), ("no_loop", True), ("crossfade", 0), ("max_seconds", 0), ("min_seconds", 0), ("skip", 0),
                    ("beats_per_bar", 4), ("vocals", False), ("gen_seconds", None), ("duration", None), ("stereo", False)):
        if not hasattr(a, k):
            setattr(a, k, dflt)
    proj = studio.open_project(a.root, a.base, a.project, a.server)
    studio.apply_saved_settings(proj)
    if not proj.base_dir.is_dir():
        die(f"{proj.base_dir} does not exist: run inside the game repo (or --root), standard layout base `asset-studio/`")
    cmd_generate(a.cmd, a, proj)


if __name__ == "__main__":
    main()
