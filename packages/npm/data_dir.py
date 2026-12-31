

def _platform_data_dir() -> Path:
    """Added by scripts/build-package.mjs: where the npm package keeps a person's data (packages/npm/data-dir.mjs)."""
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "AssetCrew"
    if sys.platform == "win32":
        return Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "AssetCrew"
    xdg = os.environ.get("XDG_DATA_HOME") or ""
    return (Path(xdg) if os.path.isabs(xdg) else Path.home() / ".local" / "share") / "assetcrew"
