#!/usr/bin/env node
/**
 * Local WYSIWYG verification & zero-cache dev server for userscripts/*.user.js.
 *
 * Subcommands:
 *   run   --url <url> --script <file> [--script <file2> ...]
 *         [--scroll <css-selector>] [--setup <js-file>] [--assert <js-file>]
 *         [--wait <ms>] [--width <px>] [--height <px>] [--out <dir>] [--profile <dir>]
 *   serve [--port <port>] [--dir <path>]
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function printHelp() {
  console.log(`Usage:
  node scripts/verify-userscript.mjs run \\
    --url <url> --script <userscript.js> [--script <extra.js> ...] \\
    [--scroll <selector>] [--setup <setup.js>] [--assert <assert.js>] \\
    [--wait <ms>] [--width <px>] [--height <px>] [--out <dir>] [--profile <dir>]

  node scripts/verify-userscript.mjs serve [--port <port>] [--dir <userscripts-dir>]

Examples:
  node scripts/verify-userscript.mjs run \\
    --url "https://www.v2ex.com/t/1263831" \\
    --script userscripts/v2ex-lite.user.js \\
    --scroll "#topic-replies" --wait 2500 --out /tmp/v2ex-check

  node scripts/verify-userscript.mjs serve --port 18888`);
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = { scripts: [] };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = rest[i + 1];
    if (key === "script" && next && !next.startsWith("--")) {
      opts.scripts.push(next);
      i += 1;
      continue;
    }
    if (!next || next.startsWith("--")) {
      opts[key] = true;
    } else {
      opts[key] = next;
      i += 1;
    }
  }
  return { cmd, opts };
}

function detectFirefoxBinary() {
  if (process.env.FIREFOX_BIN && fs.existsSync(process.env.FIREFOX_BIN)) {
    return process.env.FIREFOX_BIN;
  }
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
  return "firefox";
}

function createIsolatedProfile() {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "firefox-userscript-verify-"));
  fs.cpSync(path.join(REPO_ROOT, "chrome"), path.join(profileDir, "chrome"), { recursive: true });
  const baseUserJs = fs.readFileSync(path.join(REPO_ROOT, "user.js"), "utf8");
  const overrides = `
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
`;
  fs.writeFileSync(path.join(profileDir, "user.js"), `${baseUserJs}\n${overrides}`, "utf8");
  return profileDir;
}

function buildHarnessUcJs(config) {
  return `// ==UserScript==
// @name         Verify Userscript Harness (temporary)
// ==/UserScript==
(function () {
  const CFG = ${JSON.stringify(config)};
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function waitFor(fn, timeout = 30000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { const v = fn(); if (v) return v; } catch {}
      await wait(150);
    }
    return null;
  }

  async function captureRegion(win, browser, y, width, height, outPath) {
    const bmp = await browser.browsingContext.currentWindowGlobal.drawSnapshot(
      new DOMRect(0, y, width, height),
      1,
      "rgb(255,255,255)"
    );
    const canvas = win.document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext("2d").drawImage(bmp, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
    await IOUtils.write(outPath, new Uint8Array(await blob.arrayBuffer()));
  }

  function runInTab(browser, msgName, code) {
    return new Promise((resolve) => {
      const mm = browser.messageManager;
      const handler = (msg) => {
        mm.removeMessageListener(msgName, handler);
        resolve(msg.data);
      };
      mm.addMessageListener(msgName, handler);
      mm.loadFrameScript("data:application/javascript;charset=utf-8," + encodeURIComponent(code), false);
    });
  }

  Services.obs.addObserver(async function onReady(win) {
    if (win.document.documentElement.getAttribute("windowtype") !== "navigator:browser") return;
    Services.obs.removeObserver(onReady, "browser-delayed-startup-finished");

    const report = {
      url: CFG.url,
      scripts: CFG.scriptPaths,
      outDir: CFG.outDir,
      ok: false
    };

    try {
      win.resizeTo(CFG.width, CFG.height);
      await IOUtils.makeDirectory(CFG.outDir, { ignoreExisting: true });

      const tab = win.gBrowser.addTab(CFG.url, {
        triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()
      });
      win.gBrowser.selectedTab = tab;
      const browser = tab.linkedBrowser;

      await waitFor(() => {
        const spec = browser.currentURI?.spec || "";
        return spec && spec !== "about:blank" && !browser.webProgress?.isLoadingDocument;
      }, 30000);
      await wait(1000);

      // Optional pre-injection setup + compute scroll Y
      const beforeInfo = await runInTab(browser, "xc-vu-before", \`
        (function () {
          const doc = content.document;
          const win = content.window;
          win.__xcVerifyErrors = [];
          win.addEventListener("error", (e) => {
            win.__xcVerifyErrors.push(String(e.message || e.error || "error"));
          });
          win.addEventListener("unhandledrejection", (e) => {
            win.__xcVerifyErrors.push("UnhandledRejection: " + String(e.reason || ""));
          });
          try {
            \${CFG.setupCode || ""}
          } catch (err) {
            win.__xcVerifyErrors.push("SetupError: " + String(err));
          }
          const sel = \${JSON.stringify(CFG.scrollSelector || "")};
          const el = sel ? doc.querySelector(sel) : null;
          const y = el ? Math.max(0, Math.round(el.getBoundingClientRect().top + win.scrollY - 12)) : 0;
          sendAsyncMessage("xc-vu-before", { y, foundSelector: Boolean(el), title: doc.title });
        })();
      \`);
      report.before = beforeInfo;
      await wait(250);
      await captureRegion(win, browser, beforeInfo.y || 0, CFG.width, CFG.height, CFG.outDir + "/before.png");

      // Inject local userscripts with minimal GM_* shim
      const scriptSources = [];
      for (const p of CFG.scriptPaths) {
        scriptSources.push({ path: p, code: await IOUtils.readUTF8(p) });
      }
      const injectRes = await runInTab(browser, "xc-vu-inject", \`
        (function () {
          const win = content.window;
          const scripts = \${JSON.stringify(scriptSources)};
          const menus = [];
          const store = Object.create(null);
          win.__xcVerifyMenus = menus;
          if (typeof win.GM_registerMenuCommand !== "function") {
            win.GM_registerMenuCommand = (label, fn) => { menus.push(String(label)); return menus.length; };
          }
          if (typeof win.GM_unregisterMenuCommand !== "function") {
            win.GM_unregisterMenuCommand = () => {};
          }
          if (typeof win.GM_getValue !== "function") {
            win.GM_getValue = (k, def) => (k in store ? store[k] : def);
          }
          if (typeof win.GM_setValue !== "function") {
            win.GM_setValue = (k, v) => { store[k] = v; };
          }
          if (typeof win.GM_info === "undefined") {
            win.GM_info = { script: { version: "local-dev" }, scriptHandler: "verify-userscript" };
          }
          if (typeof win.unsafeWindow === "undefined") {
            win.unsafeWindow = win;
          }
          const loaded = [];
          for (const item of scripts) {
            try {
              const fn = new win.Function(item.code);
              fn();
              loaded.push({ path: item.path, ok: true });
            } catch (err) {
              loaded.push({ path: item.path, ok: false, error: String(err) });
              win.__xcVerifyErrors.push("InjectError(" + item.path + "): " + String(err));
            }
          }
          sendAsyncMessage("xc-vu-inject", { loaded, menus });
        })();
      \`);
      report.inject = injectRes;

      await wait(CFG.waitMs);

      const afterInfo = await runInTab(browser, "xc-vu-after", \`
        (async function () {
          const doc = content.document;
          const win = content.window;
          const sel = \${JSON.stringify(CFG.scrollSelector || "")};
          const el = sel ? doc.querySelector(sel) : null;
          const y = el ? Math.max(0, Math.round(el.getBoundingClientRect().top + win.scrollY - 12)) : 0;
          let assertion = null;
          const assertCode = \${JSON.stringify(CFG.assertCode || "")};
          if (assertCode) {
            try {
              const fn = new win.Function("document", "window", "return (async () => { " + assertCode + " })();");
              assertion = await fn(doc, win);
            } catch (err) {
              assertion = { ok: false, error: String(err) };
              win.__xcVerifyErrors.push("AssertError: " + String(err));
            }
          }
          sendAsyncMessage("xc-vu-after", {
            y,
            menus: win.__xcVerifyMenus || [],
            errors: win.__xcVerifyErrors || [],
            assertion
          });
        })();
      \`);
      report.after = afterInfo;
      await wait(250);
      await captureRegion(win, browser, afterInfo.y || 0, CFG.width, CFG.height, CFG.outDir + "/after.png");

      const allInjected = (injectRes.loaded || []).every(x => x.ok);
      const noErrors = (afterInfo.errors || []).length === 0;
      const assertOk = !afterInfo.assertion || afterInfo.assertion.ok !== false;
      report.ok = allInjected && noErrors && assertOk;
    } catch (fatal) {
      report.fatal = String(fatal);
      report.ok = false;
    } finally {
      await IOUtils.writeUTF8(CFG.outDir + "/report.json", JSON.stringify(report, null, 2));
      Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
    }
  }, "browser-delayed-startup-finished");
})();
`;
}

async function cmdRun(opts) {
  if (!opts.url || !opts.scripts.length) {
    printHelp();
    process.exit(2);
  }
  const firefoxBin = detectFirefoxBinary();
  if (!firefoxBin) {
    throw new Error("Firefox binary not found (set FIREFOX_BIN if installed in a custom path)");
  }

  const scriptPaths = opts.scripts.map(p => path.resolve(REPO_ROOT, p));
  for (const p of scriptPaths) {
    if (!fs.existsSync(p)) throw new Error(`Userscript not found: ${p}`);
  }

  const setupCode = opts.setup ? fs.readFileSync(path.resolve(REPO_ROOT, opts.setup), "utf8") : "";
  const assertCode = opts.assert ? fs.readFileSync(path.resolve(REPO_ROOT, opts.assert), "utf8") : "";
  const outDir = path.resolve(opts.out || fs.mkdtempSync(path.join(os.tmpdir(), "userscript-verify-out-")));
  fs.mkdirSync(outDir, { recursive: true });

  const ownProfile = !opts.profile;
  const profileDir = opts.profile ? path.resolve(opts.profile) : createIsolatedProfile();
  const harnessPath = path.join(profileDir, "chrome", "JS", "verifyUserscriptHarness.uc.js");

  const config = {
    url: opts.url,
    scriptPaths,
    scrollSelector: opts.scroll || "",
    setupCode,
    assertCode,
    waitMs: Number(opts.wait) || 1800,
    width: Number(opts.width) || 1280,
    height: Number(opts.height) || 960,
    outDir
  };

  fs.writeFileSync(harnessPath, buildHarnessUcJs(config), "utf8");
  const logPath = path.join(outDir, "firefox.log");

  try {
    await new Promise((resolve, reject) => {
      const logFd = fs.openSync(logPath, "w");
      const child = spawn(firefoxBin, ["-no-remote", "-profile", profileDir, "-headless"], {
        stdio: ["ignore", logFd, logFd]
      });
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("Timed out waiting for headless Firefox verification (60s)"));
      }, 60000);
      child.once("error", err => {
        clearTimeout(timer);
        fs.closeSync(logFd);
        reject(err);
      });
      child.once("exit", () => {
        clearTimeout(timer);
        fs.closeSync(logFd);
        resolve();
      });
    });
  } finally {
    fs.rmSync(harnessPath, { force: true });
    if (ownProfile && !opts["keep-profile"]) {
      fs.rmSync(profileDir, { recursive: true, force: true });
    }
  }

  const reportPath = path.join(outDir, "report.json");
  if (!fs.existsSync(reportPath)) {
    throw new Error(`Verification report was not produced; check ${logPath}`);
  }
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  console.log(JSON.stringify({
    ...report,
    beforeScreenshot: path.join(outDir, "before.png"),
    afterScreenshot: path.join(outDir, "after.png")
  }, null, 2));
  process.exit(report.ok ? 0 : 1);
}

function cmdServe(opts) {
  const port = Number(opts.port) || 18888;
  const baseDir = path.resolve(REPO_ROOT, opts.dir || "userscripts");
  if (!fs.existsSync(baseDir)) {
    throw new Error(`Directory not found: ${baseDir}`);
  }

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${port}`);
    const cleanName = path.basename(decodeURIComponent(reqUrl.pathname));

    if (reqUrl.pathname === "/" || !cleanName) {
      const files = fs.readdirSync(baseDir).filter(f => f.endsWith(".user.js")).sort();
      const body = files.map(f => `http://127.0.0.1:${port}/${f}`).join("\n") + "\n";
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store, max-age=0"
      });
      res.end(body);
      return;
    }

    const filePath = path.join(baseDir, cleanName);
    if (!cleanName.endsWith(".user.js") || !fs.existsSync(filePath)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found\n");
      return;
    }

    const content = fs.readFileSync(filePath, "utf8");
    res.writeHead(200, {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"
    });
    res.end(content);
  });

  server.listen(port, "127.0.0.1", () => {
    const files = fs.readdirSync(baseDir).filter(f => f.endsWith(".user.js")).sort();
    console.log(`Zero-cache local userscript dev server listening on http://127.0.0.1:${port}`);
    for (const f of files) {
      console.log(`  - http://127.0.0.1:${port}/${f}`);
    }
    console.log("Install or update from these URLs in Violentmonkey for instant local preview (Ctrl+C to stop).");
  });
}

const { cmd, opts } = parseArgs(process.argv.slice(2));
if (cmd === "run") {
  await cmdRun(opts);
} else if (cmd === "serve") {
  cmdServe(opts);
} else {
  printHelp();
  process.exit(cmd ? 2 : 0);
}
