import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const INSTALL_SH = path.join(REPO_ROOT, "install.sh");
const INSTALL_PS1 = path.join(REPO_ROOT, "install.ps1");

function makeFakeMacHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ff-install-test-"));
  const ffBase = path.join(home, "Library", "Application Support", "Firefox");
  const profileDir = path.join(ffBase, "Profiles", "test1234.default-release");
  const cacheDir = path.join(home, "Library", "Caches", "Firefox", "Profiles", "test1234.default-release", "startupCache");
  const programDir = path.join(home, "FakeFirefoxResources");

  fs.mkdirSync(profileDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(programDir, { recursive: true });
  fs.writeFileSync(path.join(cacheDir, "startupCache.8.little"), "cached", "utf8");
  fs.writeFileSync(
    path.join(ffBase, "profiles.ini"),
    [
      "[Install4F96D1932A9F858E]",
      "Default=Profiles/test1234.default-release",
      "Locked=1",
      "",
      "[Profile0]",
      "Name=default-release",
      "IsRelative=1",
      "Path=Profiles/test1234.default-release",
      "Default=1"
    ].join("\n") + "\n",
    "utf8"
  );

  // Seed pre-existing chrome/ and user.js to verify backup behavior
  fs.mkdirSync(path.join(profileDir, "chrome"), { recursive: true });
  fs.writeFileSync(path.join(profileDir, "chrome", "old.css"), "/* old */", "utf8");
  fs.writeFileSync(path.join(profileDir, "user.js"), 'user_pref("old.pref", true);\n', "utf8");

  return { home, profileDir, cacheDir, programDir };
}

test("install.sh passes bash syntax check and supports piped --dry-run on macOS/Linux", { skip: process.platform === "win32" }, () => {
  const syntax = spawnSync("/bin/bash", ["-n", INSTALL_SH], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr);

  const fixture = makeFakeMacHome();
  try {
    const scriptContent = fs.readFileSync(INSTALL_SH, "utf8");
    const env = { ...process.env, HOME: fixture.home };
    const args = ["-s", "--", "--dry-run", "--no-restart", "--program-dir", fixture.programDir];
    if (process.platform === "linux") {
      args.push("--profile", fixture.profileDir);
    }
    const res = spawnSync("/bin/bash", args, { input: scriptContent, encoding: "utf8", env });
    assert.equal(res.status, 0, `stderr:\n${res.stderr}\nstdout:\n${res.stdout}`);
    assert.match(res.stdout, /\[dry-run\] backup .*chrome/);
    assert.match(res.stdout, /\[dry-run\] copy chrome\//);
    assert.match(res.stdout, /\[dry-run\] copy program\/config\.js/);
    // Dry-run must leave existing files untouched
    assert.ok(fs.existsSync(path.join(fixture.profileDir, "chrome", "old.css")));
    assert.ok(fs.existsSync(fixture.cacheDir));
  } finally {
    fs.rmSync(fixture.home, { recursive: true, force: true });
  }
});

test("install.sh installs chrome/, user.js, program/ with backups and clears startupCache", { skip: process.platform === "win32" }, () => {
  const fixture = makeFakeMacHome();
  try {
    const env = { ...process.env, HOME: fixture.home };
    const args = [INSTALL_SH, "--no-restart", "--program-dir", fixture.programDir];
    if (process.platform === "linux") {
      args.push("--profile", fixture.profileDir);
    }
    const res = spawnSync("/bin/bash", args, { encoding: "utf8", env });
    assert.equal(res.status, 0, `stderr:\n${res.stderr}\nstdout:\n${res.stdout}`);

    // New files copied cleanly
    assert.ok(fs.existsSync(path.join(fixture.profileDir, "chrome", "userChrome.css")));
    assert.ok(fs.existsSync(path.join(fixture.profileDir, "chrome", "css", "sidebery-content.css")));
    assert.ok(fs.existsSync(path.join(fixture.profileDir, "user.js")));
    assert.ok(fs.existsSync(path.join(fixture.programDir, "config.js")));
    assert.ok(fs.existsSync(path.join(fixture.programDir, "defaults", "pref", "config-prefs.js")));

    // Existing chrome/ and user.js backed up
    const entries = fs.readdirSync(fixture.profileDir);
    const chromeBackup = entries.find(e => e.startsWith("chrome.backup-"));
    const userJsBackup = entries.find(e => e.startsWith("user.js.backup-"));
    assert.ok(chromeBackup, "expected timestamped chrome backup");
    assert.ok(userJsBackup, "expected timestamped user.js backup");
    assert.ok(fs.existsSync(path.join(fixture.profileDir, chromeBackup, "old.css")));

    // startupCache cleared on macOS
    if (process.platform === "darwin") {
      assert.equal(fs.existsSync(fixture.cacheDir), false, "expected macOS startupCache to be cleared");
    }
  } finally {
    fs.rmSync(fixture.home, { recursive: true, force: true });
  }
});

test("install.ps1 exists and covers core Windows installation contract", () => {
  const ps1 = fs.readFileSync(INSTALL_PS1, "utf8");
  assert.match(ps1, /\[CmdletBinding\(\)\]/);
  assert.match(ps1, /profiles\.ini/);
  assert.match(ps1, /program\\config\.js/);
  assert.match(ps1, /program\\defaults\\pref\\config-prefs\.js/);
  assert.match(ps1, /startupCache/);
  assert.match(ps1, /\{3c078156-979c-498b-8990-85f7987dd929\}\.xpi/);
  assert.match(ps1, /ATBC@EasonWong\.xpi/);
  assert.match(ps1, /@testpilot-containers\.xpi/);
});
