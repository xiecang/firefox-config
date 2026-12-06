import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  discoverFirefoxProfile,
  parseProfilesIni,
  resolveStartupCacheDir
} from "../scripts/deploy.mjs";

test("parseProfilesIni resolves relative paths and default-release preference", () => {
  const baseDir = "/fake/Firefox";
  const ini = `
[Install4F96D1932A9F858E]
Default=Profiles/hp2mwdlu.default-release
Locked=1

[Profile1]
Name=default
IsRelative=1
Path=Profiles/txrcfvgd.default

[Profile0]
Name=default-release
IsRelative=1
Path=Profiles/hp2mwdlu.default-release
Default=1
`;
  const profiles = parseProfilesIni(ini, baseDir);
  assert.equal(profiles.length, 2);
  const rel = profiles.find(p => p.name === "default-release");
  assert.ok(rel);
  assert.equal(rel.isDefault, true);
  assert.equal(rel.fullPath, path.resolve(baseDir, "Profiles/hp2mwdlu.default-release"));
});

test("discoverFirefoxProfile auto-discovers default-release via profiles.ini on macOS and Windows", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ff-deploy-test-"));
  try {
    const macBase = path.join(home, "Library", "Application Support", "Firefox");
    const macProfile = path.join(macBase, "Profiles", "abc12345.default-release");
    fs.mkdirSync(macProfile, { recursive: true });
    fs.writeFileSync(
      path.join(macBase, "profiles.ini"),
      "[Profile0]\nName=default-release\nIsRelative=1\nPath=Profiles/abc12345.default-release\nDefault=1\n",
      "utf8"
    );

    const foundMac = discoverFirefoxProfile({ platform: "darwin", homeDir: home });
    assert.equal(foundMac, macProfile);

    const cacheParent = path.join(home, "Library", "Caches", "Firefox", "Profiles", "abc12345.default-release");
    fs.mkdirSync(cacheParent, { recursive: true });
    assert.equal(
      resolveStartupCacheDir(macProfile, { platform: "darwin", homeDir: home }),
      path.join(cacheParent, "startupCache")
    );

    // Windows layout
    const winAppData = path.join(home, "AppData", "Roaming");
    const winLocal = path.join(home, "AppData", "Local");
    const winProfile = path.join(winAppData, "Mozilla", "Firefox", "Profiles", "xyz98765.default-release");
    fs.mkdirSync(winProfile, { recursive: true });
    const foundWin = discoverFirefoxProfile({
      platform: "win32",
      homeDir: home,
      appDataDir: winAppData
    });
    assert.equal(foundWin, winProfile);

    const winCacheParent = path.join(winLocal, "Mozilla", "Firefox", "Profiles", "xyz98765.default-release");
    fs.mkdirSync(winCacheParent, { recursive: true });
    assert.equal(
      resolveStartupCacheDir(winProfile, { platform: "win32", homeDir: home, localAppDataDir: winLocal }),
      path.join(winCacheParent, "startupCache")
    );
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
