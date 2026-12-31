import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { LICENSES, MISSING, licensesText, noticesOf, thirdPartyLicenses } from "../../licenses.ts";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "assetcrew-licenses-")));
const put = (rel: string, data: string) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
const pkg = (dir: string, name: string, files: Record<string, string>) => { put(`${dir}/package.json`, JSON.stringify({ name, version: "1.2.3", license: "MIT", main: "index.js" })); for (const [f, t] of Object.entries(files)) put(`${dir}/${f}`, t); };
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("license texts of the bundled packages", () => {
  it("lists what is in the bundle, nested packages too, and warns about a missing text", async () => {
    pkg("node_modules/outer", "outer", { "index.js": 'import { inner } from "@scope/inner"; export { unused } from "unused"; export const outer = () => inner();', LICENSE: "Outer text", NOTICE: "Outer notice", "license.js": "not a text" });
    pkg("node_modules/outer/node_modules/@scope/inner", "@scope/inner", { "index.js": 'export const inner = () => console.log("inner");', "LICENSE.md": "Inner text" });
    pkg("node_modules/unused", "unused", { "index.js": "export const unused = 1;", LICENSE: "Unused text" });
    pkg("node_modules/bare", "bare", { "index.js": 'export const bare = () => console.log("bare");', NOTICE: "only a notice" });
    put("index.html", '<script type="module" src="/main.js"></script>'); put("main.js", 'import { outer } from "outer"; import { bare } from "bare"; outer(); bare();');
    const warned: string[] = [];
    await build({ root: tmp, configFile: false, logLevel: "warn", plugins: [thirdPartyLicenses()], customLogger: { info() {}, warn: (m) => { warned.push(m); }, warnOnce: (m) => { warned.push(m); }, error() {}, clearScreen() {}, hasErrorLogged: () => false, hasWarned: false } });
    const text = fs.readFileSync(path.join(tmp, "dist", LICENSES), "utf8");
    expect(text).toContain("outer 1.2.3\nLicense: MIT\n\nOuter text\n\nOuter notice\n"); expect(text).toContain("@scope/inner 1.2.3\nLicense: MIT\n\nInner text\n");
    expect(text).toContain(`bare 1.2.3\nLicense: MIT\n\n${MISSING}\n`); expect(warned.join("\n")).toContain("no license text for bare 1.2.3:");
    expect(text).not.toContain("Unused text"); expect(text).not.toContain("not a text"); expect(text).not.toContain(tmp);
  }, 30_000);

  it("a library copied into three has its own text, an unknown one counts as missing", () => {
    pkg("node_modules/three", "three", { LICENSE: "Three text" });
    const dir = `${tmp}/node_modules/three`;
    const list = noticesOf([`${dir}/build/three.module.js`, `${dir}/examples/jsm/libs/fflate.module.js?v=1`, `${dir}\\examples\\jsm\\libs\\new-lib.module.js`, "\0vite/preload-helper.js", `${tmp}/src/main.ts`]);
    expect(list.map((n) => [n.name, !!n.text])).toEqual([["fflate (inside three)", true], ["new-lib (inside three)", false], ["three 1.2.3", true]]);
    expect(licensesText(list)).toMatch(/fflate \(inside three\)\n.*\n\nMIT License\n\nCopyright \(c\) 2023 Arjun Barrett/);
  });
});
