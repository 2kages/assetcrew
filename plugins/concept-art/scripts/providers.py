"""Image providers behind one small interface. Keys come from the environment (or the studio's plugin settings,
which export them). Python 3.9+ standard library only.

    provider.generate(jobs, width, height, model) -> list[Image | Missing], one entry per job, in order

A job is one option: {"prompt": str, "refs": [Path], "seed": int | None}. Each Image carries the bytes, the file
extension, the cost in USD (None when the provider does not report it) and what the provider returned (seed, ids).
A Missing is a job without a picture: why, and what it cost when it was charged anyway. One failure never throws away the
pictures of the other jobs. ProviderError means that no job got a picture and none is known to be charged.
"""
from __future__ import annotations

import base64
import http.client
import json
import mimetypes
import os
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Image:
    data: bytes
    ext: str
    cost: float | None
    model: str
    info: dict = field(default_factory=dict)


@dataclass
class Missing:
    error: str
    model: str = ""
    charged: bool = False
    cost: float | None = None
    url: str | None = None  # the picture is paid for and still there: only the download failed


class ProviderError(RuntimeError):
    pass


NET_ERRORS = (OSError, http.client.HTTPException)  # a connection cut in the middle of an answer is not an OSError


def _one_by_one(jobs: list[dict], one) -> list[Image | Missing]:
    """One paid request per job. After a failure nothing more is sent; the pictures that arrived are kept."""
    out: list[Image | Missing] = []
    for j in jobs:
        try:
            out.append(one(j))
        except Exception as e:  # also an answer in an unknown shape: the earlier pictures are already paid for
            if not any(isinstance(x, Image) or x.charged for x in out):
                raise e if isinstance(e, ProviderError) else ProviderError(f"unexpected answer: {e!r}")
            out.append(Missing(str(e) if isinstance(e, ProviderError) else f"unexpected answer: {e!r}"))
        if isinstance(out[-1], Missing):
            return out + [Missing("not sent, because an option before it failed") for _ in jobs[len(out):]]
    return out


def _post(url: str, body: bytes, headers: dict, timeout: float = 300):
    req = urllib.request.Request(url, body, headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
        try:
            return json.loads(raw)
        except ValueError:
            raise ProviderError(f"{url.split('/')[2]} sent an answer that is not JSON; it may have been billed: check the provider's dashboard")
    except urllib.error.HTTPError as e:
        raw = e.read() or b"{}"
        try:
            return json.loads(raw)
        except ValueError:
            raise ProviderError(f"HTTP {e.code}: {raw[:400]!r}")
    except NET_ERRORS as e:  # network down, DNS, timeout: nobody knows if the request was billed
        raise ProviderError(f"request to {url.split('/')[2]} failed: {e}. It may have been billed: check the provider's dashboard")


def _fetch(url: str, tries: int = 5) -> bytes:
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                return r.read()
        except NET_ERRORS:
            if i == tries - 1:
                raise
            time.sleep(3 * (i + 1))
    return b""


def _mime(p: Path) -> str:
    return mimetypes.guess_type(p.name)[0] or ("image/webp" if p.suffix.lower() == ".webp" else "image/png")


def _data_uri(p: Path) -> str:
    return f"data:{_mime(p)};base64," + base64.b64encode(p.read_bytes()).decode()


def _key(*names: str) -> str:
    for n in names:
        v = os.environ.get(n)
        if v:
            return v.strip()
    raise ProviderError(f"set {' or '.join(names)} in the environment (or in AssetCrew: Settings > Plugins)")


# ------------------------------------------------------------------------------------------------------------ Runware
# Measured on 2026-12-10 with includeCost (1024x1024, one image). Edits with a reference image cost more (FLUX 3 Klein
# 1600x896 + one reference: $0.0083).
RUNWARE_MODELS = {
    "fast": ("runware:400@2", "FLUX.2 [klein] 9B", 0.0013),
    "default": ("bfl:flux@3-image-klein", "FLUX 3 Image Klein", 0.0024),
    "best": ("google:4@3", "Nano Banana 2", 0.069),
    "nano-lite": ("google:nano-banana@2-lite", "Nano Banana 2 Lite", 0.034),
    "seedream": ("bytedance:5@0", "Seedream 4.0", 0.03),
    "z-image": ("runware:z-image@turbo", "Z-Image Turbo", 0.0023),
}


class Runware:
    name = "runware"
    url = "https://api.runware.ai/v1"

    def resolve(self, model: str | None) -> tuple[str, str]:
        m = model or "default"
        if m in RUNWARE_MODELS:
            return RUNWARE_MODELS[m][0], RUNWARE_MODELS[m][1]
        return m, m

    def generate(self, jobs: list[dict], width: int, height: int, model: str | None) -> list[Image | Missing]:
        key = _key("RUNWARE_API_KEY")
        air, label = self.resolve(model)
        tasks = []
        for j in jobs:
            t = {"taskType": "imageInference", "taskUUID": str(uuid.uuid4()), "model": air, "positivePrompt": j["prompt"],
                 "width": width, "height": height, "numberResults": 1, "outputType": "URL", "outputFormat": "WEBP",
                 "includeCost": True}
            if j.get("seed") is not None:
                t["seed"] = int(j["seed"])
            if j.get("refs"):
                t["inputs"] = {"referenceImages": [_data_uri(p) for p in j["refs"]]}
            tasks.append(t)
        # one request, sent once: a retry with new task ids after a timeout could be billed twice
        res = _post(self.url, json.dumps(tasks).encode(), {"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
        # a batch can hold pictures and errors side by side
        errors = res.get("errors") or []
        by_task = {d.get("taskUUID"): d for d in res.get("data") or []}
        if errors and not by_task:
            raise ProviderError(self._error(errors[0]))
        out: list[Image | Missing] = []
        for t in tasks:
            tid = t["taskUUID"]
            d = by_task.get(tid)
            if not d or not d.get("imageURL"):
                e = next((e for e in errors if e.get("taskUUID") == tid), None) or next((e for e in errors if not e.get("taskUUID")), None)
                out.append(Missing(self._error(e) if e else f"Runware returned no image for task {tid}", air, d is not None, (d or {}).get("cost")))
                continue
            try:
                data = _fetch(d["imageURL"])
            except (*NET_ERRORS, ValueError) as e:
                out.append(Missing(f"the download failed: {e}", air, True, d.get("cost"), d["imageURL"])); continue
            out.append(Image(data, "webp", d.get("cost"), air,
                             {"model": f"{label} ({air}) on Runware", "seed": d.get("seed"), "taskUUID": tid}))
        return out

    @staticmethod
    def _error(e: dict) -> str:
        return f"Runware: {e.get('message')} ({e.get('parameter', '')}) {e.get('documentation', '')}"


# ------------------------------------------------------------------------------------------------------------- OpenAI
# Not run live by the plugin authors (no key). Request shapes follow the OpenAI Images API (generations / edits).
# Cost is an estimate from the returned token usage at gpt-image-1 list prices; check your OpenAI dashboard.
OPENAI_PRICE = {"text_in": 5e-6, "image_in": 10e-6, "image_out": 40e-6}


class OpenAI:
    name = "openai"

    def resolve(self, model: str | None) -> tuple[str, str]:
        m = model if model and model not in ("default", "fast", "best") else os.environ.get("OPENAI_IMAGE_MODEL", "gpt-image-1")
        return m, m

    @staticmethod
    def _size(width: int, height: int) -> str:
        if abs(width - height) < 0.1 * max(width, height):
            return "1024x1024"
        return "1536x1024" if width > height else "1024x1536"

    def _cost(self, usage: dict | None) -> float | None:
        if not usage:
            return None
        det = usage.get("input_tokens_details") or {}
        return round(det.get("text_tokens", 0) * OPENAI_PRICE["text_in"] + det.get("image_tokens", 0) * OPENAI_PRICE["image_in"]
                     + usage.get("output_tokens", 0) * OPENAI_PRICE["image_out"], 4)

    def generate(self, jobs: list[dict], width: int, height: int, model: str | None) -> list[Image | Missing]:
        key = _key("OPENAI_API_KEY")
        m, _ = self.resolve(model)
        size = self._size(width, height)

        def one(j: dict) -> Image | Missing:
            if j.get("refs"):
                fields = [("model", m), ("prompt", j["prompt"]), ("size", size), ("n", "1"), ("output_format", "webp"), ("quality", "medium")]
                body, ctype = _multipart(fields, [("image[]", p) for p in j["refs"]])
                res = _post("https://api.openai.com/v1/images/edits", body, {"Content-Type": ctype, "Authorization": f"Bearer {key}"})
            else:
                body = json.dumps({"model": m, "prompt": j["prompt"], "size": size, "n": 1, "output_format": "webp", "quality": "medium"}).encode()
                res = _post("https://api.openai.com/v1/images/generations", body,
                            {"Content-Type": "application/json", "Authorization": f"Bearer {key}"})
            if res.get("error"):
                raise ProviderError(f"OpenAI: {res['error'].get('message')}")
            d = (res.get("data") or [{}])[0]
            cost = self._cost(res.get("usage"))
            if not d.get("b64_json"):
                return Missing("OpenAI returned no image", m, bool(res.get("usage")), cost)
            return Image(base64.b64decode(d["b64_json"]), "webp", cost, m,
                         {"model": f"{m} (OpenAI)", "costEstimated": cost is not None, "size": size})
        return _one_by_one(jobs, one)


def _multipart(fields: list[tuple[str, str]], files: list[tuple[str, Path]]) -> tuple[bytes, str]:
    b = uuid.uuid4().hex
    parts = []
    for k, v in fields:
        parts.append(f"--{b}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode())
    for k, p in files:
        parts.append(f"--{b}\r\nContent-Disposition: form-data; name=\"{k}\"; filename=\"{p.name}\"\r\nContent-Type: {_mime(p)}\r\n\r\n".encode()
                     + p.read_bytes() + b"\r\n")
    parts.append(f"--{b}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={b}"


# ------------------------------------------------------------------------------------------------------------- Gemini
# Not run live by the plugin authors (no key). Gemini API generateContent with image output ("Nano Banana").
# The API does not return a price; GEMINI_IMAGE_COST (USD per image, default 0.039, the list price of
# gemini-2.5-flash-image) is recorded. Set it to 0 on a free tier.
class Gemini:
    name = "gemini"

    def resolve(self, model: str | None) -> tuple[str, str]:
        m = model if model and model not in ("default", "fast", "best") else os.environ.get("GEMINI_IMAGE_MODEL", "gemini-2.5-flash-image")
        return m, m

    @staticmethod
    def _aspect(width: int, height: int) -> str:
        r = width / height
        options = {"1:1": 1, "16:9": 16 / 9, "9:16": 9 / 16, "4:3": 4 / 3, "3:4": 3 / 4, "3:2": 1.5, "2:3": 2 / 3, "21:9": 21 / 9}
        return min(options, key=lambda k: abs(options[k] - r))

    def generate(self, jobs: list[dict], width: int, height: int, model: str | None) -> list[Image | Missing]:
        key = _key("GEMINI_API_KEY", "GOOGLE_API_KEY")
        m, _ = self.resolve(model)
        price = float(os.environ.get("GEMINI_IMAGE_COST", "0.039"))

        def one(j: dict) -> Image | Missing:
            parts: list[dict] = [{"text": j["prompt"]}]
            for p in j.get("refs") or []:
                parts.append({"inline_data": {"mime_type": _mime(p), "data": base64.b64encode(p.read_bytes()).decode()}})
            body = {"contents": [{"parts": parts}],
                    "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": self._aspect(width, height)}}}
            res = _post(f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent", json.dumps(body).encode(),
                        {"Content-Type": "application/json", "x-goog-api-key": key})
            if res.get("error"):
                raise ProviderError(f"Gemini: {res['error'].get('message')}")
            img = None
            for c in res.get("candidates") or []:
                for part in (c.get("content") or {}).get("parts") or []:
                    d = part.get("inlineData") or part.get("inline_data")
                    if d and d.get("data"):
                        img = d
            if not img:
                # an answer without a picture still uses tokens, at a price the API does not say
                return Missing(f"Gemini returned no image: {json.dumps(res)[:300]}", m, bool(res.get("usageMetadata")))
            ext = "webp" if "webp" in (img.get("mimeType") or img.get("mime_type") or "") else "png"
            return Image(base64.b64decode(img["data"]), ext, price, m, {"model": f"{m} (Gemini API)", "costEstimated": True})
        return _one_by_one(jobs, one)


PROVIDERS = {"runware": Runware, "openai": OpenAI, "gemini": Gemini}


def get(name: str):
    if name not in PROVIDERS:
        raise ProviderError(f"unknown provider {name}; choose one of {', '.join(PROVIDERS)}")
    return PROVIDERS[name]()
