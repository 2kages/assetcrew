// Where the npm package keeps a person's data: the platform's folder for app data. ASSETCREW_DATA overrides it.
import os from "node:os";
import path from "node:path";

export function platformDataDir() {
  const home = os.homedir();
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", "AssetCrew");
  if (process.platform === "win32") return path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "AssetCrew");
  const xdg = process.env.XDG_DATA_HOME;
  return path.join(xdg && path.isAbsolute(xdg) ? xdg : path.join(home, ".local", "share"), "assetcrew");
}
