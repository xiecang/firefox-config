#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function printHelp() {
  console.log(`Usage:
  node scripts/deploy.mjs --profile <firefox-profile-dir> [--mode copy|symlink] [--program <firefox-resources-dir>] [--dry-run]

Options:
  --profile <dir>   Target Firefox profile root directory (required).
  --mode <mode>     'copy' (default) or 'symlink' for chrome/ directory.
  --program <dir>   Optional Firefox binary/Resources directory to copy program/config.js and program/defaults/.
                    macOS typical:   /Applications/Firefox.app/Contents/Resources
                    Windows typical: C:\\Program Files\\Mozilla Firefox
  --dry-run         Show planned operations without modifying any files.`);
}

function parseArgs(argv) {
  const opts = { mode: "copy", "dry-run": false };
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

function stamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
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
  if (opts.help || !opts.profile) {
    printHelp();
    if (!opts.help) process.exitCode = 1;
    return;
  }
  if (opts.mode !== "copy" && opts.mode !== "symlink") {
    throw new Error("--mode must be 'copy' or 'symlink'");
  }

  const dryRun = Boolean(opts["dry-run"]);
  const profileDir = path.resolve(opts.profile);
  if (profileDir === REPO_ROOT) {
    throw new Error("Refusing to deploy into the repository root itself.");
  }
  if (!fs.existsSync(profileDir) || !fs.statSync(profileDir).isDirectory()) {
    throw new Error(`Profile directory does not exist: ${profileDir}`);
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
    const programTarget = path.resolve(opts.program);
    if (!fs.existsSync(programTarget) || !fs.statSync(programTarget).isDirectory()) {
      throw new Error(`Firefox program directory does not exist: ${programTarget}`);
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

  console.log("\nDone. Remember to clear Startup Cache via about:support and restart Firefox.");
}

try {
  main();
} catch (err) {
  console.error(err.message || err);
  process.exitCode = 1;
}
