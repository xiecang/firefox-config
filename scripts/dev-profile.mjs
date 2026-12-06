#!/usr/bin/env node
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FirefoxRdpClient } from "../.agents/skills/debugging-firefox/scripts/firefox-rdp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const SENTINEL_FILE = ".firefox-config-dev-profile";

function printHelp() {
  console.log(`Usage:
  node scripts/dev-profile.mjs create [--dir <path>] [--mode symlink|copy]
  node scripts/dev-profile.mjs inspect --port <port> [--timeout <ms>]
  node scripts/dev-profile.mjs clean --dir <path>

Notes:
  - Isolated profiles live outside the repository (default: under OS temp dir) and never touch your daily Firefox profile.
  - 'create' appends loopback-only DevTools RDP prefs (prompt-connection stays enabled so you approve in Firefox UI).
  - 'inspect' connects to 127.0.0.1:<port> via debugging-firefox RDP and prints script load status & console errors.`);
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = rest[i + 1];
      if (!next || next.startsWith("--")) {
        opts[key] = true;
      } else {
        opts[key] = next;
        i += 1;
      }
    }
  }
  return { cmd, opts };
}

function detectFirefoxBinary() {
  if (process.platform === "darwin") {
    const p = "/Applications/Firefox.app/Contents/MacOS/firefox";
    return fs.existsSync(p) ? p : null;
  }
  if (process.platform === "win32") {
    const candidates = [
      path.join(process.env.ProgramFiles || "C:\\Program Files", "Mozilla Firefox", "firefox.exe"),
      path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Mozilla Firefox", "firefox.exe")
    ];
    return candidates.find(p => fs.existsSync(p)) || null;
  }
  return null;
}

function findFreeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

async function cmdCreate(opts) {
  // Default to 'copy' because macOS Firefox content sandbox (level 3) blocks
  // reading userContent.css across a symlink pointing outside the profile dir (0x80520015).
  const mode = opts.mode || "copy";
  if (mode !== "symlink" && mode !== "copy") {
    throw new Error("--mode must be 'symlink' or 'copy'");
  }
  const profileDir = opts.dir
    ? path.resolve(opts.dir)
    : fs.mkdtempSync(path.join(os.tmpdir(), "firefox-config-dev-"));
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, SENTINEL_FILE), `${new Date().toISOString()}\n`, "utf8");

  const srcChrome = path.join(REPO_ROOT, "chrome");
  const dstChrome = path.join(profileDir, "chrome");
  if (fs.existsSync(dstChrome)) {
    fs.rmSync(dstChrome, { recursive: true, force: true });
  }
  if (mode === "symlink") {
    fs.symlinkSync(srcChrome, dstChrome, process.platform === "win32" ? "junction" : "dir");
  } else {
    fs.cpSync(srcChrome, dstChrome, { recursive: true });
  }

  const baseUserJs = fs.readFileSync(path.join(REPO_ROOT, "user.js"), "utf8");
  const devOverrides = `
// --- dev-profile.mjs loopback RDP testing overrides (isolated profile only) ---
user_pref("devtools.chrome.enabled", true);
user_pref("devtools.debugger.remote-enabled", true);
user_pref("devtools.debugger.force-local", true);
user_pref("devtools.debugger.prompt-connection", true);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
`;
  fs.writeFileSync(path.join(profileDir, "user.js"), `${baseUserJs}\n${devOverrides}`, "utf8");

  const suggestedPort = await findFreeLoopbackPort();
  const firefoxBin = detectFirefoxBinary() || "<path-to-firefox>";
  console.log(JSON.stringify({
    profileDir,
    chromeMode: mode,
    firefoxBin,
    suggestedPort,
    launchCommand: `"${firefoxBin}" --no-remote --profile "${profileDir}" --start-debugger-server ${suggestedPort}`,
    inspectCommand: `node scripts/dev-profile.mjs inspect --port ${suggestedPort}`,
    cleanCommand: `node scripts/dev-profile.mjs clean --dir "${profileDir}"`
  }, null, 2));
}

async function cmdInspect(opts) {
  const port = Number(opts.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Provide a valid --port <1-65535>");
  }
  const timeoutMs = opts.timeout ? Number(opts.timeout) : 45000;
  const client = new FirefoxRdpClient({ host: "127.0.0.1", port, timeoutMs });
  try {
    await client.connect();

    const readinessExpr = String.raw`(() => {
      const out = [];
      const en = Services.wm.getEnumerator("navigator:browser");
      while (en.hasMoreElements()) {
        const w = en.getNext();
        out.push({
          ready: !!w.gBrowser && w.gBrowserInit?.delayedStartupFinished === true,
          url: w.location?.href || null
        });
      }
      return JSON.stringify({ count: out.length, ready: out.filter(x => x.ready).length });
    })()`;

    const readiness = await client.pollJson(
      readinessExpr,
      res => res.count > 0 && res.ready > 0,
      { timeoutMs: 20000, intervalMs: 250, label: "browser readiness" }
    );

    const inspectExpr = String.raw`(() => {
      const win = Services.wm.getMostRecentWindow("navigator:browser");
      const appInfo = {
        name: Services.appinfo.name,
        version: Services.appinfo.version,
        platformVersion: Services.appinfo.platformVersion,
        os: Services.appinfo.OS
      };

      let scripts = [];
      let loaderError = null;
      try {
        const uc = ChromeUtils.importESModule("chrome://userchromejs/content/uc_api.sys.mjs");
        scripts = uc.Scripts.getScriptData().map(s => ({
          filename: s.filename,
          name: s.name || null,
          version: s.version || null,
          isEnabled: s.isEnabled,
          isRunning: s.isRunning,
          injectionFailed: s.injectionFailed,
          isESM: s.isESM
        }));
      } catch (ex) {
        loaderError = String(ex);
      }

      const consoleMessages = Services.console.getMessageArray()
        .map(msg => {
          const isScriptError = msg instanceof Ci.nsIScriptError;
          return {
            isScriptError,
            flags: isScriptError ? msg.flags : 0,
            sourceName: isScriptError ? msg.sourceName : "",
            lineNumber: isScriptError ? msg.lineNumber : 0,
            message: isScriptError ? msg.errorMessage : msg.message
          };
        })
        .filter(m =>
          /userscripts|userchromejs|userChrome\.css|userContent\.css|chrome\/JS/i.test(m.sourceName + " " + m.message)
          || (m.isScriptError && (m.flags & Ci.nsIScriptError.errorFlag) && !m.sourceName.startsWith("resource://gre"))
        )
        .slice(-60);

      const ui = {
        hasButtonEvents: !!win?.xcButtonEvents,
        hasTabTools: !!win?.xcTabTools,
        hasMouseGestures: !!win?.ucjsMouseGestures,
        hasKeyChanger: !!win?.KeyChanger,
        keyChangerFile: win?.KeyChanger?.FILE?.path || null,
        hasAddMenu: !!win?.addMenu,
        addMenuFile: win?.addMenu?.FILE?.path || null,
        hasPrivateTab: !!win?.privateTab,
        hasBookmarkOpt: !!win?.BookmarkOpt || !!win?.bookmarkOpt,
        hasBMMultiColumn: !!win?.BMMultiColumn,
        hasSidebarBox: !!win?.document.getElementById("sidebar-box"),
        hasSidebarContainer: !!win?.document.getElementById("sidebar-container"),
        hideTabsPref: Services.prefs.getBoolPref("uc.tweak.hide-tabs-bar", false),
        stylesheetsPref: Services.prefs.getBoolPref("toolkit.legacyUserProfileCustomizations.stylesheets", false),
        sandboxLevel: Services.prefs.getIntPref("security.sandbox.content.level", -1)
      };

      return JSON.stringify({ appInfo, loaderError, scriptCount: scripts.length, scripts, ui, consoleMessages });
    })()`;

    const report = await client.evaluateJson(inspectExpr);

    console.log(JSON.stringify({ tcpAccepted: client.tcpAccepted, readiness, report }, null, 2));
  } finally {
    await client.close();
  }
}

function cmdClean(opts) {
  if (!opts.dir) throw new Error("Provide --dir <path>");
  const target = path.resolve(opts.dir);
  const sentinel = path.join(target, SENTINEL_FILE);
  if (!fs.existsSync(sentinel)) {
    throw new Error(`Refusing to remove ${target}: missing ${SENTINEL_FILE} marker`);
  }
  fs.rmSync(target, { recursive: true, force: true });
  console.log(`Cleaned isolated test profile: ${target}`);
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  if (!cmd || cmd === "--help" || cmd === "-h" || opts.help) {
    printHelp();
    return;
  }
  if (cmd === "create") return cmdCreate(opts);
  if (cmd === "inspect") return cmdInspect(opts);
  if (cmd === "clean") return cmdClean(opts);
  throw new Error(`Unknown command: ${cmd}`);
}

main().catch(err => {
  console.error(err.message || err);
  process.exitCode = 1;
});
