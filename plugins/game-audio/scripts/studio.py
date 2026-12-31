"""Project helpers for the game-audio CLI: find the game project, log costs and check that results show up in
AssetCrew. Python 3.9+ standard library only. (Same as concept-art/scripts/studio.py minus the design-system parts.)"""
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
