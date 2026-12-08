import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
test("release is a native Tauri window with embedded assets and NSIS bootstrapper", () => {
  const config = JSON.parse(read("../src-tauri/tauri.conf.json"));
  assert.equal(config.productName, "Flaivor Boost");
  assert.equal(config.build.frontendDist, "../dist");
  assert.equal(config.app.windows[0].title, "Flaivor Boost");
  assert.equal(config.app.windows[0].url, undefined);
  assert.deepEqual(config.bundle.targets, ["nsis"]);
  assert.deepEqual(config.bundle.windows.webviewInstallMode, {
    type: "embedBootstrapper",
    silent: true,
  });
  assert.equal(config.bundle.windows.nsis.installMode, "currentUser");
  assert.equal(config.app.withGlobalTauri, false);
});
test("Windows delivery gates the single setup file on a native-window smoke test", () => {
  const ci = read("../.github/workflows/windows-desktop-build.yml");
  const script = read("../scripts/verify-windows-installer.ps1");
  assert.match(ci, /npm run desktop:build/);
  assert.match(ci, /verify-windows-installer\.ps1/);
  assert.match(ci, /name: Flaivor-Boost-Windows-x64/);
  assert.match(ci, /path: \$\{\{ steps\.artifacts\.outputs\.installer \}\}/);
  assert.match(script, /Flaivor-Boost-Setup\.exe/);
  assert.match(script, /MainWindowHandle/);
  assert.match(script, /Get-FileHash/);
  assert.match(script, /Get-AuthenticodeSignature/);
});
