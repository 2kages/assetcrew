"""Project helpers shared by the concept-art CLI: find the game project, read its design system, gate prompts,
log costs and check that results show up in AssetCrew. Python 3.9+ standard library only."""
from __future__ import annotations

import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

# Piped output on Windows uses the system code page, which has no "→" and would stop the script; agents read UTF-8.
for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8", errors="replace")

PLUGIN_DIR = Path(__file__).resolve().parent.parent
DEFAULT_BASE = "asset-studio"
# The standard layout (DEFAULT_LAYOUT in apps/server/src/adapters/native.ts; a test compares them). An imported game stores it in full.
STANDARD_LAYOUT = {
    "entity": "entities/{id}",
    "entityMeta": "{entity}/entity.json",
    "concept": "{entity}/concept/r{round}/{key}.{img}",
    "conceptMeta": "{entity}/concept/r{round}/round.json",
    "anim": "{entity}/anim/{slot}/{version}/{frame}.{media}",
    "animMeta": "{entity}/anim/{slot}/{version}/meta.json",
    "model": "{entity}/model/{file}.glb",
    "audio": "audio/{kind}/{id}/{version}/{take}.{audio}",
    "map": "maps/{id}.{img}",
    "ui": ["ui/{group}/{name}.{img}", "ui/{group}/{name}/{state}.{img}", "ui/{group}/{name}/{candidate}/{state}.{img}"],
    "tokens": "ui/tokens.json",
    "design": ["design/design-system.yaml", "design/design-system.json"],
}


def die(msg: str, code: int = 1):
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(code)


def now_iso() -> str:
    return datetime.datetime.now().isoformat(timespec="seconds")


# ---------------------------------------------------------------------------------------------------------------- project
class Project:
    """The game repo the asset goes into. `base` is the layout base (standard layout: `asset-studio/`)."""

    def __init__(self, root: Path, base: str, pid: str | None, server: str | None, data_dir: Path | None = None, info: dict | None = None):
        self.root, self.base, self.id, self.server, self.data_dir = root, base, pid, server, data_dir
        self.info = info or {}  # what `assetcrew project which --json` printed; empty without the CLI or for an unknown game

    @property
    def base_dir(self) -> Path:
        return self.root if self.base in ("", ".") else self.root / self.base

    def rel(self, p: Path) -> str:
        """Path relative to the game root (what metadata records; never an absolute path)."""
        try:
            r = Path(os.path.relpath(Path(p).resolve(), self.root.resolve())).as_posix()
        except ValueError:
            return Path(p).name
        return Path(p).name if r.startswith("../") or r == ".." else r


def assetcrew_clis() -> list[list[str]]:
    """Commands to try: the CLI of the AssetCrew checkout this plugin ships in, then `assetcrew` on PATH (it may belong to another checkout)."""
    out = []
    bundled = PLUGIN_DIR.parent.parent / "packages" / "cli" / "bin" / "assetcrew"
    if bundled.exists():
        out.append([shutil.which("node") or "node", str(bundled)])  # a Node script: Windows cannot run it directly
    exe = shutil.which("assetcrew")
    if exe and Path(exe).resolve() != bundled.resolve():
        out.append([exe])
    return out


def project_info(root: Path) -> dict:
    for cli in assetcrew_clis():
        try:
            out = subprocess.run([*cli, "project", "which", "--json", "--root", str(root)], capture_output=True, encoding="utf-8", errors="replace", timeout=60)
            if out.returncode == 0 and out.stdout.strip().startswith("{"):
                return json.loads(out.stdout)
        except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError):
            continue
    return {}


def is_mapped(layout: dict) -> bool:
    """True when the studio does not look at one of the standard paths. A key that is left out keeps the standard pattern,
    and patterns next to the standard one (or a shorter list from an older import) change nothing for files at that path."""
    first = lambda v: v[0] if isinstance(v, list) else v
    return any(first(std) not in (v if isinstance(v, list) else [v])
               for k, std in STANDARD_LAYOUT.items() if (v := layout.get(k)) is not None)


def open_project(root: str | None, base: str | None, pid: str | None, server: str | None) -> Project:
    r = Path(root or os.getcwd()).resolve()
    info = project_info(r)
    if info.get("root"):
        r = Path(info["root"]).resolve()
    layout = info.get("layout") or {}
    if isinstance(layout, dict) and layout.get("base") and not base:
        base = layout["base"]
        if is_mapped(layout):
            print("note: this project uses a mapped layout; files go to the standard paths under its base. "
                  "Check `assetcrew import scan` if they do not show up.", file=sys.stderr)
    base = base or DEFAULT_BASE
    srv = server or os.environ.get("ASSETCREW_URL") or None
    pid = pid or os.environ.get("ASSETCREW_PROJECT") or info.get("id")
    if not srv and info.get("server"):
        srv = re.sub(r"/api/p/[^/]+/?$", "", info["server"])
    data = Path(os.environ["ASSETCREW_DATA"]) if os.environ.get("ASSETCREW_DATA") else \
        Path(info["dataDir"]).parent if info.get("dataDir") else PLUGIN_DIR.parent.parent / ".data"
    return Project(r, base, pid, srv or "http://127.0.0.1:8790", data, info)


def apply_saved_settings(proj: Project):
    """Settings saved in the studio (Settings > Plugins, `<data>/plugin-settings.json`, {plugin: {setting: value}}) fill
    the env vars the manifest names, unless the env var is already set in this shell."""
    try:
        manifest = json.loads((PLUGIN_DIR / "assetcrew-plugin.json").read_text("utf-8"))
        saved = json.loads((proj.data_dir / "plugin-settings.json").read_text("utf-8")).get(manifest["id"]) or {}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return
    for s in manifest.get("settings") or []:
        env, val = s.get("env"), saved.get(s.get("id"))
        if env and isinstance(val, str) and val and not os.environ.get(env):
            os.environ[env] = val


def http_json(url: str, timeout: float = 5.0):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return json.loads(r.read())
    except (urllib.error.URLError, OSError, ValueError):
        return None


# ---------------------------------------------------------------------------------------------------------- design system
def _scalar(lines: list[str], i: int, key_indent: int, value: str) -> str:
    """Value of a YAML scalar that starts on line i: plain, quoted, or a folded (>) / literal (|) block."""
    v = value.strip()
    if v[:1] in (">", "|"):
        folded = v[0] == ">"
        block: list[str] = []
        for ln in lines[i + 1:]:
            if ln.strip() and (len(ln) - len(ln.lstrip(" "))) <= key_indent:
                break
            block.append(ln.strip())
        while block and not block[-1]:
            block.pop()
        if not folded:
            return "\n".join(block) + ("" if v.endswith("-") else "\n")
        out, para = [], []
        for b in block:
            if b:
                para.append(b)
            else:
                out.append(" ".join(para)); para = []
        out.append(" ".join(para))
        return "\n".join(p for p in out if p)
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        inner = v[1:-1]
        return inner.replace("''", "'") if v[0] == "'" else json.loads(v) if "\\" in inner else inner
    return v


def read_design_file(path: Path) -> dict:
    """Small reader for the parts of a design-system.yaml this plugin needs (style prompt, body, keywords, checklist).
    It is not a full YAML parser: it understands the layout written by docs/design-system.md."""
    if path.suffix == ".json":
        return json.loads(path.read_text("utf-8"))
    lines = path.read_text("utf-8").splitlines()
    sections: list[dict] = []
    cur: dict | None = None
    for i, ln in enumerate(lines):
        m = re.match(r"^(\s*)-\s+id:\s*(\S+)\s*$", ln)
        if m and len(m.group(1)) <= 2:
            cur = {"id": m.group(2).strip("\"'"), "items": []}
            sections.append(cur)
            continue
        if cur is None:
            continue
        m = re.match(r"^(\s+)(prompt|body|summary):\s*(.*)$", ln)
        if m and len(m.group(1)) == 4:
            cur[m.group(2)] = _scalar(lines, i, len(m.group(1)), m.group(3))
            continue
        m = re.match(r"^\s+keywords:\s*\[(.*)\]\s*$", ln)
        if m:
            cur["keywords"] = [k.strip().strip("\"'") for k in m.group(1).split(",") if k.strip()]
            continue
        m = re.match(r"^\s+-\s*\{(.*)\}\s*$", ln)
        if m:
            t = re.search(r"title:\s*(\"(?:[^\"\\]|\\.)*\"|'[^']*'|[^,}]+)", m.group(1))
            if t:
                cur["items"].append({"title": t.group(1).strip().strip("\"'")})
    return {"sections": sections}


def load_design(proj: Project, design_file: str | None = None) -> tuple[dict | None, str]:
    """Design system: the studio API first (merged game + studio layers), else the game's design file."""
    if design_file:
        p = Path(design_file)
        return read_design_file(p), str(p)
    if proj.id:
        d = http_json(f"{proj.server}/api/p/{proj.id}/design")
        if d and d.get("sections"):
            return d, f"{proj.server}/api/p/{proj.id}/design"
    for name in ("design/design-system.yaml", "design/design-system.json"):
        p = proj.base_dir / name
        if p.exists():
            return read_design_file(p), proj.rel(p)
    return None, ""


def section(design: dict | None, sid: str) -> dict:
    for s in (design or {}).get("sections", []):
        if s.get("id") == sid:
            return s
    return {}


def style_prompt(design: dict | None) -> str:
    return (section(design, "style").get("prompt") or "").strip()


def design_rules(design: dict | None) -> list[str]:
    """Rules to check prompts and outputs against: the style section's Don't / never lines and the checklist."""
    rules: list[str] = []
    body = section(design, "style").get("body") or ""
    for m in re.finditer(r"\*\*Don'?t\.?\*\*\s*(.+)", body):
        rules += [f"Don't: {s.strip()}" for s in re.split(r"(?<=\.)\s+", m.group(1)) if s.strip()]
    for m in re.finditer(r"\b[Nn]ever ([^.,;]+)", body):
        rules.append(f"Never {m.group(1).strip()}")
    for it in section(design, "checklist").get("items", []):
        if it.get("title"):
            rules.append(f"Check: {it['title']}")
    return rules


# ------------------------------------------------------------------------------------------------------------- prompt gate
STOP = set("that with from this their there than more look looks like inside outside every each screen into onto over "
           "under your which when where while them they make made any".split())
TEXT_WORDS = r"\b(text|letters?|words?|logo|caption|label|title|signature|watermark|writing|typography|inscription|signs?|signboard|poster|numbers?)\b"


def gate_prompt(subject: str, full: str, rules: list[str], style: str, max_words: int = 90) -> tuple[list[str], list[str]]:
    """Check a prompt before it is sent. The prompt stays short; the rules are checked on the output, not stuffed in.
    Returns (errors, warnings). Errors stop the run unless --force."""
    errors, warns = [], []
    words = len(re.findall(r"\w+", subject))
    if words > max_words * 2:
        errors.append(f"subject prompt is {words} words; keep it short (subject, look, focal point, framing) and "
                      "check the rules on the output instead of stuffing them into the prompt")
    elif words > max_words:
        warns.append(f"subject prompt is {words} words (aim for under {max_words})")
    if re.search(r"\bin the style of\b|\bstyle of [A-Z]|\bby [A-Z][a-z]+ [A-Z][a-z]+", subject):
        errors.append("prompt names an artist or another work's style; describe the look instead")
    no_text = re.search(r"no text", style, re.I) or any("text" in r.lower() for r in rules)
    if no_text:
        for m in re.finditer(TEXT_WORDS, subject, re.I):
            before = subject[max(0, m.start() - 40):m.start()].lower()
            if not re.search(r"\b(no|without|not|never|remove|removes|removing|erase|delete|clean|cleaned|strip|hide|get rid of)\b[\w\s,'-]*$", before):
                errors.append(f"prompt asks for '{m.group(0)}' but the design system forbids text in generated art")
                break
    low = subject.lower()
    for r in rules:
        if not r.startswith(("Don't", "Never")):
            continue
        key = [w for w in re.findall(r"[a-z]{4,}", r.lower().split(":", 1)[-1]) if w not in STOP and w not in ("never", "don't")]
        if key and len(key) <= 3 and all(re.search(rf"\b{re.escape(w)}", low) for w in key):
            warns.append(f"prompt may break a rule: {r}")
    if style and len(full) > 2400:
        warns.append(f"full prompt is {len(full)} characters; some models cut long prompts")
    return errors, warns


# ---------------------------------------------------------------------------------------------------------------- costs
def log_cost(path: str, model: str, cost: float | None, out: str, extra: dict | None = None):
    """Append one line per paid call to a costs.jsonl ({at, model, cost, out}). `cost` is null when the provider gave no price."""
    p = Path(path).expanduser()
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"at": now_iso(), "model": model, "cost": None if cost is None else round(float(cost), 6), "out": out, **(extra or {})}) + "\n")


def cost_log_path(arg: str | None, proj: Project) -> str:
    """--cost-log, else ASSETCREW_COST_LOG, else costs.jsonl in the game's asset folder: the studio sums every
    costs*.jsonl under the game root for its weekly spend."""
    return arg or os.environ.get("ASSETCREW_COST_LOG") or str(proj.base_dir / "costs.jsonl")
