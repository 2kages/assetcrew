"""Audio processing for game-audio, on top of ffmpeg: seamless music loops (loop point search, equal-power crossfade of
the tail into the head), constant-gain loudness, silence trim, Opus encoding and a seam check on the encoded file.
Python 3.9+ standard library + the ffmpeg / ffprobe binaries."""
from __future__ import annotations

import array
import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path

SR = 48000


class DspError(RuntimeError):
    pass


def need_ffmpeg():
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise DspError("ffmpeg and ffprobe are needed (macOS: brew install ffmpeg · Debian/Ubuntu: apt install ffmpeg · "
                       "Windows: winget install ffmpeg)")


def opus_codec() -> list[str]:
    enc = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL).stdout
    if re.search(r"\blibopus\b", enc):
        return ["-c:a", "libopus"]
    if re.search(r"\blibvorbis\b", enc):
        print("note: ffmpeg has no libopus; writing Ogg Vorbis instead", file=sys.stderr)
        return ["-c:a", "libvorbis"]
    raise DspError("this ffmpeg has neither libopus nor libvorbis; install a full ffmpeg build")


def run(cmd: list[str]) -> str:
    r = subprocess.run(cmd, capture_output=True, encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL)  # else ffmpeg eats the next line pasted into the terminal
    if r.returncode != 0:
        raise DspError(f"{' '.join(cmd[:6])}…: {r.stderr.strip()[-600:]}")
    return r.stderr


def duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, encoding="utf-8", errors="replace").stdout.strip()
    try:
        return float(out or 0)
    except ValueError:  # "N/A": an image, or a stream without a stored length
        return 0.0


def pcm(path: Path, rate: int, channels: int = 1) -> array.array:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "s16le", "-ac", str(channels), "-ar", str(rate), "-"],
                         stdin=subprocess.DEVNULL, capture_output=True).stdout
    a = array.array("h"); a.frombytes(raw[: len(raw) // 2 * 2])
    if sys.byteorder == "big":
        a.byteswap()
    return a


def to_wav(src: Path, dst: Path, channels: int = 2):
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-ac", str(channels), "-ar", str(SR), "-c:a", "pcm_f32le", str(dst)])


def loudness(path: Path) -> dict:
    """Integrated loudness (LUFS) and true peak (dBTP), measured by ffmpeg's loudnorm in analysis mode."""
    err = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "loudnorm=print_format=json", "-f", "null", "-"])
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", err, re.S)
    if not m:
        raise DspError("could not measure loudness")
    j = json.loads(m.group(0))
    return {"lufs": float(j["input_i"]), "truePeak": float(j["input_tp"])}


def peak_db(path: Path) -> float:
    err = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"])
    m = re.search(r"max_volume:\s*(-?[\d.]+|-inf) dB", err)
    return float(m.group(1)) if m and m.group(1) != "-inf" else -90.0


def encode(src: Path, dst: Path, bitrate: str, channels: int, gain_db: float = 0.0, extra_af: str = ""):
    af = ",".join(x for x in (f"volume={gain_db:.2f}dB" if abs(gain_db) > 0.01 else "", extra_af) if x)
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), *(["-af", af] if af else []), "-ac", str(channels), "-ar", str(SR),
         *opus_codec(), "-b:a", bitrate, "-map_metadata", "-1", str(dst)])


# --------------------------------------------------------------------------------------------------------------- loops
def envelope(x: array.array, rate: int, hop_s: float) -> list[float]:
    hop = max(1, int(rate * hop_s))
    out = []
    for i in range(0, len(x) - hop + 1, hop):
        seg = x[i:i + hop]
        out.append(math.sqrt(sum(v * v for v in seg) / hop) + 1.0)
    return out


def _corr(a: list[float], b: list[float]) -> float:
    n = len(a)
    ma, mb = sum(a) / n, sum(b) / n
    num = sa = sb = 0.0
    for x, y in zip(a, b):
        dx, dy = x - ma, y - mb
        num += dx * dy; sa += dx * dx; sb += dy * dy
    return num / math.sqrt(sa * sb) if sa > 0 and sb > 0 else 0.0


def find_loop(path: Path, max_len: float, min_len: float = 12.0, bpm: float | None = None, beats_per_bar: int = 4,
              skip: float = 0.0, tail_guard: float = 2.0, xfade: float = 1.5) -> dict:
    """Pick a loop start and length where the music at start+length best matches the music at start (onset and loudness
    envelopes), so the crossfaded seam keeps the rhythm. With a BPM the length is a whole number of bars."""
    rate, hop = 8000, 0.02
    x = pcm(path, rate)
    dur = len(x) / rate
    env = envelope(x, rate, hop)
    db = [20 * math.log10(v) for v in env]
    flux = [0.0] + [max(0.0, db[i] - db[i - 1]) for i in range(1, len(db))]
    # first sound after `skip` (ignore leading silence)
    thr = max(db) - 40
    first = next((i for i, v in enumerate(db) if v > thr), 0) * hop
    s0 = max(skip, first)
    usable = dur - tail_guard - xfade
    hi = min(max_len, usable - s0)
    if hi < min(min_len, 8):
        raise DspError(f"track too short to loop ({dur:.1f} s)")
    lo = min(min_len, hi)
    win = int(3.0 / hop)
    if bpm:
        bar = 60.0 / bpm * beats_per_bar
        lengths = [k * bar for k in range(1, 400) if lo <= k * bar <= hi]
        if not lengths:
            lengths = [hi]
        cands = []
        for L in lengths:
            for d in range(-3, 4):  # +-6% of a beat: generated tempo drifts a little
                cands.append(L + d * hop)
    else:
        cands = [lo + i * hop for i in range(int((hi - lo) / hop) + 1)]
    best = None
    starts = [s0 + i * 0.1 for i in range(0, 31)] if bpm else [s0 + i * 0.25 for i in range(0, 13)]
    for s in starts:
        a0 = int(s / hop)
        if a0 + win >= len(flux):
            break
        fa, ea = flux[a0:a0 + win], db[a0:a0 + win]
        for L in cands:
            if s + L > usable:
                continue
            b0 = int((s + L) / hop)
            if b0 + win >= len(flux):
                continue
            fb, eb = flux[b0:b0 + win], db[b0:b0 + win]
            level = abs(sum(ea) / win - sum(eb) / win)
            score = 0.6 * _corr(fa, fb) + 0.4 * _corr(ea, eb) - 0.05 * max(0.0, level - 2.0) + 0.001 * L
            if best is None or score > best[0]:
                best = (score, s, L)
    if best is None:
        raise DspError("no loop point found")
    score, s, L = best
    return {"start": round(s, 3), "length": round(L, 3), "score": round(score, 3), "source": round(dur, 2),
            **({"bpm": bpm, "bars": round(L / (60.0 / bpm * beats_per_bar), 2)} if bpm else {})}


def render_loop(src_wav: Path, dst_wav: Path, start: float, length: float, xfade: float):
    """loop = music[start+X, start+L] followed by an equal-power crossfade of music[start+L, start+L+X] (fading out)
    into music[start, start+X] (fading in). Played back to back it continues without a seam; output is L long."""
    S, L, X = int(start * SR), int(length * SR), int(xfade * SR)
    fc = (f"[0:a]asplit=2[p][q];"
          f"[p]atrim=start_sample={S + X}:end_sample={S + L + X},asetpts=PTS-STARTPTS[first];"
          f"[q]atrim=start_sample={S}:end_sample={S + X},asetpts=PTS-STARTPTS[second];"
          f"[first][second]acrossfade=ns={X}:c1=qsin:c2=qsin[out]")
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src_wav), "-filter_complex", fc, "-map", "[out]", "-c:a", "pcm_f32le", str(dst_wav)])


def seam_check(path: Path) -> dict:
    """Decode the encoded loop, play the end into the start, and compare the seam with the rest of the loop:
    sample jump (click) and 50 ms loudness step. ok=False means a click or a level jump is likely audible."""
    x = pcm(path, SR, 1)
    n = len(x)
    if n < SR:
        return {"ok": True, "note": "shorter than 1 s"}
    diffs = sorted(abs(x[i] - x[i - 1]) for i in range(1, n, 7))
    p99 = diffs[int(len(diffs) * 0.99)] or 1
    jump = abs(x[0] - x[-1])
    w = SR // 20

    def rms(seg):
        return 20 * math.log10(math.sqrt(sum(v * v for v in seg) / max(1, len(seg))) + 1.0)
    steps = sorted(abs(rms(x[i:i + w]) - rms(x[i + w:i + 2 * w])) for i in range(0, n - 2 * w, w))
    p95 = steps[int(len(steps) * 0.95)] if steps else 0
    seam = abs(rms(x[n - w:]) - rms(x[:w]))
    ok = jump <= 1.5 * p99 and seam <= p95 + 3.0
    return {"ok": ok, "jump": round(jump / p99, 2), "levelStepDb": round(seam, 2), "typicalStepDb": round(p95, 2)}


def studio_checks(info: dict) -> list[dict]:
    """Loudness and seam as the studio shows them beside the take (docs/sync.md "Checks"): "look" = listen for it, "info" = a number."""
    out: list[dict] = []

    def add(cid: str, level: str, en: str, vi: str):
        out.append({"id": cid, "level": level, "text": {"en": en, "vi": vi}, "by": "game-audio"})
    seam = info.get("seam")
    if seam and not seam["ok"]:
        add("seam", "look", "The loop point may click or jump in loudness: listen to the end running into the start.",
            "Điểm nối vòng lặp có thể bị click hoặc nhảy âm lượng: nghe đoạn cuối nối vào đoạn đầu.")
    if "truePeak" in info and info["truePeak"] > -0.5:
        add("peak", "look", f"The peak is {info['truePeak']:.1f} dBTP: listen for distortion in the loudest part.",
            f"Đỉnh âm {info['truePeak']:.1f} dBTP: nghe chỗ to nhất xem có bị rè không.")
    if "lufs" in info and not math.isfinite(info["lufs"]):
        add("silent", "look", "There is no sound in this take.", "Bản này không có tiếng.")
    elif "lufs" in info:
        add("loudness", "info", f"Loudness {info['lufs']:.1f} LUFS, peak {info['truePeak']:.1f} dBTP.", f"Độ to {info['lufs']:.1f} LUFS, đỉnh {info['truePeak']:.1f} dBTP.")
    return out


def preview_twice(path: Path, dst: Path):
    """The loop played twice in a row (for listening to the seam)."""
    run(["ffmpeg", "-v", "error", "-y", "-stream_loop", "1", "-i", str(path), *opus_codec(), "-b:a", "128k", str(dst)])


# ------------------------------------------------------------------------------------------------------- sfx and voice
def trim_silence(src: Path, dst: Path, threshold_db: float = -50.0, max_len: float | None = None, fade_out: float = 0.03):
    af = (f"silenceremove=start_periods=1:start_threshold={threshold_db}dB:start_silence=0.004,areverse,"
          f"silenceremove=start_periods=1:start_threshold={threshold_db - 5}dB:start_silence=0.02,areverse")
    if max_len:
        af += f",atrim=end={max_len}"
    tmp = dst.with_suffix(".trim.wav")
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af", af, "-c:a", "pcm_f32le", str(tmp)])
    d = duration(tmp)
    if d <= 0.02:
        tmp.unlink(missing_ok=True)
        raise DspError("the take is silent after trimming")
    run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-af",
         f"afade=t=in:d=0.003,afade=t=out:st={max(0.0, d - fade_out):.3f}:d={fade_out}", "-c:a", "pcm_f32le", str(dst)])
    tmp.unlink(missing_ok=True)


def trim_relative(src: Path, dst: Path, start_rel: float = 30.0, end_rel: float = 40.0, max_len: float | None = None,
                  fade_out: float = 0.03):
    """Cut what comes before the sound starts and after it has died away, relative to the take's own peak: the head
    starts at the first 5 ms window within `start_rel` dB of the peak, the tail ends at the last window within `end_rel`
    dB, and both stay above the take's own noise floor, so a constant hiss / room tone is cut too."""
    rate, hop_s = 16000, 0.005
    x = pcm(src, rate)
    env = envelope(x, rate, hop_s)
    if not env:
        raise DspError("empty take")
    db = [20 * math.log10(v) for v in env]
    peak = max(db)
    if peak < 30:
        raise DspError("the take is silent")
    floor = sorted(db)[len(db) // 5]  # noise floor: 20th percentile of the 5 ms levels
    first = next(i for i, v in enumerate(db) if v >= min(peak, max(peak - start_rel, floor + 10)))
    last = max(i for i, v in enumerate(db) if v >= min(peak, max(peak - end_rel, floor + 6)))
    start = max(0.0, first * hop_s - 0.005)
    end = min(len(x) / rate, (last + 1) * hop_s + fade_out)
    if max_len:
        end = min(end, start + max_len)
    d = end - start
    if d < 0.1:
        raise DspError(f"only {d:.2f} s left after trimming: no clear sound in this take")
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af",
         f"atrim=start={start:.4f}:end={end:.4f},asetpts=PTS-STARTPTS,afade=t=in:d=0.003,"
         f"afade=t=out:st={max(0.0, d - fade_out):.4f}:d={fade_out}", "-c:a", "pcm_f32le", str(dst)])
