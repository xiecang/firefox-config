#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");

function printHelp() {
  console.log(`Usage:
  node scripts/deploy.mjs [options]

Options:
  --profile <dir|auto>   Target Firefox profile root directory (default: auto-discover).
  --profile-name <name>  Profile name/suffix for auto-discovery (default: default-release).
  --mode <copy|symlink>  Deployment mode for chrome/ (default: copy; macOS requires copy for userContent.css).
  --program [dir]        Also deploy program/config.js and program/defaults/ (auto-detects default install dir if omitted).
  --clear-cache          Delete the profile's startupCache directory so loader/script changes take effect cleanly.
  --restart              Gracefully quit Firefox before deploying, then relaunch it afterward.
  --dry-run              Preview all planned operations without modifying any files or processes.

Examples:
  node scripts/deploy.mjs --dry-run
  node scripts/deploy.mjs --clear-cache --restart
  node scripts/deploy.mjs --profile-name default-release --program --clear-cache --restart`);
}

function parseArgs(argv) {
  const opts = {
    profile: "auto",
    "profile-name": "default-release",
    mode: "copy",
    "dry-run": false,
    "clear-cache": false,
    restart: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        opts[key] = true;
      } else {
        opts[key] = next;
        i += 1;
      }
    }
  }
  return opts;
}

export function getFirefoxBaseDir({ platform = process.platform, homeDir = os.homedir(), appDataDir = process.env.APPDATA } = {}) {
  if (platform === "darwin") {
    return path.join(homeDir, "Library", "Application Support", "Firefox");
  }
  if (platform === "win32") {
    return path.join(appDataDir || path.join(homeDir, "AppData", "Roaming"), "Mozilla", "Firefox");
  }
  return path.join(homeDir, ".mozilla", "firefox");
}

export function parseProfilesIni(content, baseDir) {
  const sections = [];
  let current = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      current = { section: secMatch[1], values: {} };
      sections.push(current);
    } else if (current) {
      const eq = line.indexOf("=");
      if (eq > 0) {
        current.values[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
      }
    }
  }

  const installDefaults = new Set();
  for (const s of sections) {
    if (s.section.startsWith("Install") && s.values.Default) {
      installDefaults.add(s.values.Default);
    }
  }

  const profiles = [];
  for (const s of sections) {
    if (!s.section.startsWith("Profile") || !s.values.Path) continue;
    const isRelative = s.values.IsRelative !== "0";
    const fullPath = isRelative ? path.resolve(baseDir, s.values.Path) : path.resolve(s.values.Path);
    profiles.push({
      name: s.values.Name || "",
      rawPath: s.values.Path,
      fullPath,
      isDefault: s.values.Default === "1" || installDefaults.has(s.values.Path)
    });
  }
  return profiles;
}

export function discoverFirefoxProfile({
  platform = process.platform,
  homeDir = os.homedir(),
  appDataDir = process.env.APPDATA,
  profileName = "default-release"
} = {}) {
  const baseDir = getFirefoxBaseDir({ platform, homeDir, appDataDir });
  const iniPath = path.join(baseDir, "profiles.ini");

  // 1. Prefer official profiles.ini
  try {
    if (fs.existsSync(iniPath)) {
      const profiles = parseProfilesIni(fs.readFileSync(iniPath, "utf8"), baseDir);
      const exact = profiles.find(
        p => p.name === profileName || path.basename(p.fullPath).endsWith(`.${profileName}`)
      );
      if (exact && fs.existsSync(exact.fullPath)) return exact.fullPath;
      const def = profiles.find(p => p.isDefault && fs.existsSync(p.fullPath));
      if (def) return def.fullPath;
    }
  } catch (err) {
    if (err.code !== "EPERM" && err.code !== "EACCES") throw err;
  }

  // 2. Fallback: scan <baseDir>/Profiles/
  const profilesDir = path.join(baseDir, "Profiles");
  try {
    if (fs.existsSync(profilesDir)) {
      const entries = fs.readdirSync(profilesDir, { withFileTypes: true });
      const matched = entries.find(
        e => e.isDirectory() && (e.name === profileName || e.name.endsWith(`.${profileName}`))
      );
      if (matched) return path.join(profilesDir, matched.name);
    }
  } catch (err) {
    if (err.code === "EPERM" || err.code === "EACCES") {
      throw new Error(
        `Permission denied reading ${profilesDir} (${err.code}).\n` +
        `On macOS, run this command in your own Terminal.app, or grant Full Disk Access to the host app.`
      );
    }
    throw err;
  }

  throw new Error(
    `Could not auto-discover Firefox profile "${profileName}" under ${baseDir}. Pass --profile "<path>" explicitly.`
  );
}

export function resolveStartupCacheDir(
  profileDir,
  { platform = process.platform, homeDir = os.homedir(), localAppDataDir = process.env.LOCALAPPDATA } = {}
) {
  const folder = path.basename(profileDir);
  if (platform === "darwin") {
    const macLocal = path.join(homeDir, "Library", "Caches", "Firefox", "Profiles", folder, "startupCache");
    if (fs.existsSync(path.dirname(macLocal))) return macLocal;
  } else if (platform === "win32") {
    const winBase = localAppDataDir || path.join(homeDir, "AppData", "Local");
    const winLocal = path.join(winBase, "Mozilla", "Firefox", "Profiles", folder, "startupCache");
    if (fs.existsSync(path.dirname(winLocal))) return winLocal;
  }
  return path.join(profileDir, "startupCache");
}

function detectDefaultProgramDir(platform = process.platform) {
  if (platform === "darwin") {
    const p = "/Applications/Firefox.app/Contents/Resources";
    return fs.existsSync(p) ? p : null;
  }
  if (platform === "win32") {
    const candidates = [
      path.join(process.env.ProgramFiles || "C:\\Program Files", "Mozilla Firefox"),
      path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Mozilla Firefox")
    ];
    return candidates.find(p => fs.existsSync(p)) || null;
  }
  return null;
}

function stamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function assertProfileWritable(profileDir) {
  try {
    fs.readdirSync(profileDir);
    fs.accessSync(profileDir, fs.constants.R_OK | fs.constants.W_OK);
  } catch (err) {
    if (err.code === "EPERM" || err.code === "EACCES") {
      throw new Error(
        `Permission denied accessing Firefox profile ${profileDir} (${err.code}).\n` +
        `On macOS, run this command directly in Terminal.app or grant Full Disk Access to the calling app.`
      );
    }
    throw err;
  }
}

function isFirefoxRunning(platform = process.platform) {
  if (platform === "darwin") {
    return spawnSync("pgrep", ["-x", "firefox"], { stdio: "ignore" }).status === 0;
  }
  if (platform === "win32") {
    const res = spawnSync("tasklist", ["/FI", "IMAGENAME eq firefox.exe"], { encoding: "utf8" });
    return (res.stdout || "").toLowerCase().includes("firefox.exe");
  }
  return false;
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function quitFirefoxGracefully(dryRun, platform = process.platform) {
  if (!isFirefoxRunning(platform)) {
    console.log("Firefox is not currently running.");
    return false;
  }
  if (dryRun) {
    console.log("[dry-run] gracefully quit running Firefox");
    return true;
  }
  console.log("Requesting Firefox to quit gracefully...");
  if (platform === "darwin") {
    spawnSync("osascript", ["-e", 'tell application "Firefox" to quit'], { stdio: "inherit" });
  } else if (platform === "win32") {
    spawnSync("taskkill", ["/IM", "firefox.exe"], { stdio: "inherit" });
  }
  for (let i = 0; i < 30; i++) {
    if (!isFirefoxRunning(platform)) {
      console.log("Firefox exited cleanly.");
      return true;
    }
    sleepSync(500);
  }
  throw new Error("Firefox did not exit within 15 seconds. Please close Firefox manually and re-run.");
}

function launchFirefox(dryRun, platform = process.platform) {
  if (dryRun) {
    console.log("[dry-run] relaunch Firefox");
    return;
  }
  console.log("Launching Firefox...");
  if (platform === "darwin") {
    spawnSync("open", ["-a", "Firefox"], { stdio: "inherit" });
  } else if (platform === "win32") {
    const dir = detectDefaultProgramDir("win32");
    if (!dir) throw new Error("Cannot locate firefox.exe to relaunch.");
    const child = spawn(path.join(dir, "firefox.exe"), [], { detached: true, stdio: "ignore" });
    child.unref();
  }
}

function backupIfExists(target, backupSuffix, dryRun) {
  if (!fs.existsSync(target) && !fs.lstatSync(target, { throwIfNoEntry: false })) return;
  const backupPath = `${target}.backup-${backupSuffix}`;
  if (dryRun) {
    console.log(`[dry-run] backup ${target} -> ${backupPath}`);
  } else {
    fs.renameSync(target, backupPath);
    console.log(`Backed up ${target} -> ${backupPath}`);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }
  if (opts.mode !== "copy" && opts.mode !== "symlink") {
    throw new Error("--mode must be 'copy' or 'symlink'");
  }

  const dryRun = Boolean(opts["dry-run"]);
  const profileDir = opts.profile === "auto"
    ? discoverFirefoxProfile({ profileName: opts["profile-name"] })
    : path.resolve(opts.profile);

  if (profileDir === REPO_ROOT) {
    throw new Error("Refusing to deploy into the repository root itself.");
  }
  if (!fs.existsSync(profileDir) || !fs.statSync(profileDir).isDirectory()) {
    throw new Error(`Profile directory does not exist: ${profileDir}`);
  }

  console.log(`Target profile: ${profileDir}`);
  if (!dryRun) {
    assertProfileWritable(profileDir);
  }

  const shouldRestart = Boolean(opts.restart);
  if (shouldRestart) {
    quitFirefoxGracefully(dryRun);
  }

  const suffix = stamp();
  const srcChrome = path.join(REPO_ROOT, "chrome");
  const dstChrome = path.join(profileDir, "chrome");
  const srcUserJs = path.join(REPO_ROOT, "user.js");
  const dstUserJs = path.join(profileDir, "user.js");

  backupIfExists(dstChrome, suffix, dryRun);
  if (opts.mode === "symlink") {
    if (dryRun) {
      console.log(`[dry-run] symlink ${srcChrome} -> ${dstChrome}`);
    } else {
      fs.symlinkSync(srcChrome, dstChrome, process.platform === "win32" ? "junction" : "dir");
      console.log(`Symlinked ${dstChrome} -> ${srcChrome}`);
    }
  } else {
    if (dryRun) {
      console.log(`[dry-run] copy ${srcChrome} -> ${dstChrome}`);
    } else {
      fs.cpSync(srcChrome, dstChrome, { recursive: true });
      console.log(`Copied chrome/ -> ${dstChrome}`);
    }
  }

  backupIfExists(dstUserJs, suffix, dryRun);
  if (dryRun) {
    console.log(`[dry-run] copy ${srcUserJs} -> ${dstUserJs}`);
  } else {
    fs.copyFileSync(srcUserJs, dstUserJs);
    console.log(`Copied user.js -> ${dstUserJs}`);
  }

  if (opts.program) {
    const programTarget = opts.program === true
      ? detectDefaultProgramDir()
      : path.resolve(opts.program);
    if (!programTarget || !fs.existsSync(programTarget) || !fs.statSync(programTarget).isDirectory()) {
      throw new Error(`Firefox program directory does not exist: ${programTarget || "(auto-detect failed)"}`);
    }
    const pairs = [
      [path.join(REPO_ROOT, "program", "config.js"), path.join(programTarget, "config.js")],
      [
        path.join(REPO_ROOT, "program", "defaults", "pref", "config-prefs.js"),
        path.join(programTarget, "defaults", "pref", "config-prefs.js")
      ]
    ];
    for (const [src, dst] of pairs) {
      if (dryRun) {
        console.log(`[dry-run] copy ${src} -> ${dst}`);
      } else {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
        console.log(`Copied ${path.relative(REPO_ROOT, src)} -> ${dst}`);
      }
    }
  }

  if (opts["clear-cache"]) {
    const cacheDir = resolveStartupCacheDir(profileDir);
    if (dryRun) {
      console.log(`[dry-run] clear startupCache ${cacheDir}`);
    } else if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
      console.log(`Cleared startupCache: ${cacheDir}`);
    } else {
      console.log(`No startupCache directory found at ${cacheDir} (skipped).`);
    }
  }

  if (shouldRestart) {
    launchFirefox(dryRun);
  } else {
    console.log("\nDone. Clear Startup Cache via about:support (or re-run with --clear-cache --restart) and restart Firefox.");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err.message || err);
    process.exitCode = 1;
  }
}
