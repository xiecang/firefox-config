#!/usr/bin/env node
/**
 * One-click WebExtension configuration & userscript importer via Firefox DevTools RDP.
 *
 * Imports into any Firefox instance listening on loopback --start-debugger-server <port>:
 *   - Sidebery        (extensions/sidebery/sidebery-config.json)
 *   - ATBC            (extensions/atbc/atbc_pref.json)
 *   - uBlock Origin   (extensions/ublock-origin/ublock-backup.txt)
 *   - Header Editor   (extensions/header-editor/rules.json)
 *   - Violentmonkey   (userscripts/*.user.js + enabled userscripts/external-scripts.json)
 *
 * Usage:
 *   node scripts/import-extensions.mjs --port <PORT> [--only sidebery,atbc,ublock,header-editor,violentmonkey] [--no-external] [--dry-run] [--timeout 60000]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FirefoxRdpClient } from "../.agents/skills/debugging-firefox/scripts/firefox-rdp.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const ADDON_IDS = {
  sidebery: "{3c078156-979c-498b-8990-85f7987dd929}",
  atbc: "ATBC@EasonWong",
  ublock: "uBlock0@raymondhill.net",
  "header-editor": "headereditor-amo@addon.firefoxcn.net",
  violentmonkey: "{aecec67f-0d10-4fa7-b7c7-609a2db280cf}"
};

function printHelp() {
  console.log(`Usage:
  node scripts/import-extensions.mjs --port <PORT> [options]

Options:
  --port <1-65535>     Loopback RDP port (--start-debugger-server <PORT>)
  --only <list>        Comma-separated subset: sidebery,atbc,ublock,header-editor,violentmonkey
  --no-external        Skip fetching remote URLs listed in userscripts/external-scripts.json
  --timeout <ms>       Connection/eval timeout in ms (default: 60000; allows time to click Firefox prompt)
  --dry-run            Validate local config files & print import plan without connecting
  --help, -h           Show this help

Examples:
  node scripts/import-extensions.mjs --dry-run
  node scripts/import-extensions.mjs --port 65376
  node scripts/import-extensions.mjs --port 65376 --only ublock,header-editor,violentmonkey`);
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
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

function loadPayloads() {
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, rel), "utf8"));

  const userscriptsDir = path.join(REPO_ROOT, "userscripts");
  const userscripts = fs.existsSync(userscriptsDir)
    ? fs.readdirSync(userscriptsDir)
        .filter(f => f.endsWith(".user.js"))
        .sort()
        .map(filename => ({
          filename,
          code: fs.readFileSync(path.join(userscriptsDir, filename), "utf8"),
          url: null
        }))
    : [];

  const externalManifestPath = path.join(userscriptsDir, "external-scripts.json");
  let externalScripts = [];
  if (fs.existsSync(externalManifestPath)) {
    const rawExternal = JSON.parse(fs.readFileSync(externalManifestPath, "utf8"));
    if (!Array.isArray(rawExternal)) {
      throw new Error("userscripts/external-scripts.json must be a JSON array");
    }
    externalScripts = rawExternal
      .filter(entry => entry && entry.enabled !== false && typeof entry.url === "string" && entry.url.trim())
      .map(entry => ({
        name: String(entry.name || path.basename(entry.url)),
        url: entry.url.trim(),
        fallbackUrl: typeof entry.fallbackUrl === "string" && entry.fallbackUrl.trim() ? entry.fallbackUrl.trim() : null
      }));
  }

  return {
    sidebery: readJson("extensions/sidebery/sidebery-config.json"),
    atbc: readJson("extensions/atbc/atbc_pref.json"),
    ublock: readJson("extensions/ublock-origin/ublock-backup.txt"),
    "header-editor": readJson("extensions/header-editor/rules.json"),
    violentmonkey: userscripts,
    externalScripts
  };
}

async function fetchExternalUserscript(entry, timeoutMs = 15000) {
  const candidates = [entry.url, entry.fallbackUrl].filter(Boolean);
  let lastError = null;
  for (const url of candidates) {
    if (!/^https:\/\//i.test(url)) {
      throw new Error(`External userscript URL must use HTTPS: ${url}`);
    }
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const code = await res.text();
      if (!code.includes("==UserScript==")) {
        throw new Error(`Response from ${url} is missing ==UserScript== metadata block`);
      }
      return { filename: entry.name, code, url };
    } catch (err) {
      lastError = new Error(`Failed fetching ${entry.name} (${url}): ${err.message || err}`);
    }
  }
  throw lastError || new Error(`No valid URL for external userscript ${entry.name}`);
}

async function listAddons(client, timeoutMs) {
  client.send({ to: "root", type: "listAddons" });
  const resp = await client.next(
    p => p.from === "root" && (Array.isArray(p.addons) || p.error),
    timeoutMs,
    "listAddons"
  );
  if (resp.error) throw new Error(`listAddons failed: ${resp.message || resp.error}`);
  return resp.addons;
}

async function getAddonFrameTargets(client, addonActor, timeoutMs) {
  client.send({ to: addonActor, type: "getWatcher", isServerTargetSwitchingEnabled: true });
  const watcher = await client.next(
    p => p.from === addonActor && (p.actor || p.error),
    timeoutMs,
    "getWatcher"
  );
  if (watcher.error) throw new Error(`getWatcher failed: ${watcher.message || watcher.error}`);

  const targets = [];
  client.send({ to: watcher.actor, type: "watchTargets", targetType: "frame" });

  // Collect all target-available-form events until watchTargets reply arrives
  for (;;) {
    const pkt = await client.next(
      p => p.from === watcher.actor && (
        p.type === "target-available-form" ||
        p.error ||
        (!p.type)
      ),
      timeoutMs,
      "watchTargets"
    );
    if (pkt.error) throw new Error(`watchTargets failed: ${pkt.message || pkt.error}`);
    if (pkt.type === "target-available-form") {
      if (pkt.target?.consoleActor) targets.push(pkt.target);
      continue;
    }
    break;
  }

  return { watcherActor: watcher.actor, targets };
}

async function evalOnConsole(client, consoleActor, text, timeoutMs) {
  client.send({ to: consoleActor, type: "evaluateJSAsync", text, disableBreaks: true });
  const ack = await client.next(
    p => p.from === consoleActor && ((p.resultID && p.type !== "evaluationResult") || p.error),
    timeoutMs,
    "evaluateJSAsync(ack)"
  );
  if (ack.error) throw new Error(`evaluateJSAsync failed: ${ack.message || ack.error}`);
  const res = await client.next(
    p => p.from === consoleActor && ((p.type === "evaluationResult" && p.resultID === ack.resultID) || p.error),
    timeoutMs,
    "evaluateJSAsync(result)"
  );
  if (res.error) throw new Error(`evaluateJSAsync failed: ${res.message || res.error}`);
  if (res.hasException) {
    const msg = res.exceptionMessage || JSON.stringify(res.exception);
    throw new Error(`Extension eval exception: ${msg}`);
  }
  return res.result;
}

async function evalAsyncJson(client, consoleActor, asyncBody, timeoutMs = 20000) {
  const slot = `__xcImp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const kickoff = `(() => {
    globalThis[${JSON.stringify(slot)}] = null;
    (async () => {
      try {
        const value = await (async () => { ${asyncBody} })();
        globalThis[${JSON.stringify(slot)}] = JSON.stringify({ ok: true, value });
      } catch (err) {
        globalThis[${JSON.stringify(slot)}] = JSON.stringify({ ok: false, error: String(err?.stack || err) });
      }
    })();
    return "started";
  })()`;

  await evalOnConsole(client, consoleActor, kickoff, timeoutMs);

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const raw = await evalOnConsole(
      client,
      consoleActor,
      `(() => { const v = globalThis[${JSON.stringify(slot)}]; if (v !== null) delete globalThis[${JSON.stringify(slot)}]; return v; })()`,
      timeoutMs
    );
    if (typeof raw === "string") {
      const parsed = JSON.parse(raw);
      if (!parsed.ok) throw new Error(parsed.error || "Async extension import failed");
      return parsed.value;
    }
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for async extension import after ${timeoutMs} ms`);
}

function pickBestTarget(targets, preferredUrlPattern) {
  if (!targets.length) throw new Error("No WebExtension frame target available");
  if (preferredUrlPattern) {
    const found = targets.find(t => preferredUrlPattern.test(t.url || ""));
    if (found) return found;
  }
  return targets.find(t => /background/i.test(t.url || "")) || targets[0];
}

async function importSidebery(client, target, data, timeoutMs) {
  const payload = {};
  for (const key of ["settings", "sidebarCSS", "groupCSS", "containers", "sidebar"]) {
    if (data[key] !== undefined) payload[key] = data[key];
  }
  return evalAsyncJson(client, target.consoleActor, `
    const payload = ${JSON.stringify(payload)};
    await browser.storage.local.set(payload);
    setTimeout(() => { try { browser.runtime.reload(); } catch {} }, 150);
    return { keys: Object.keys(payload), reloaded: true };
  `, timeoutMs);
}

async function importAtbc(client, target, data, timeoutMs) {
  return evalAsyncJson(client, target.consoleActor, `
    const payload = ${JSON.stringify(data)};
    await browser.storage.local.set(payload);
    setTimeout(() => { try { browser.runtime.reload(); } catch {} }, 150);
    return { keys: Object.keys(payload).length, reloaded: true };
  `, timeoutMs);
}

async function importUblock(client, target, data, timeoutMs) {
  return evalAsyncJson(client, target.consoleActor, `
    const userData = ${JSON.stringify(data)};
    const ub = globalThis.µBlock;
    if (!ub) throw new Error("µBlock background singleton not found on target: " + location.href);

    if (userData.userSettings && typeof userData.userSettings === "object") {
      await browser.storage.local.set(userData.userSettings);
    }
    const netWhitelist = Array.isArray(userData.whitelist)
      ? userData.whitelist
      : (typeof userData.netWhitelist === "string" ? userData.netWhitelist.split("\\n") : []);

    await browser.storage.local.set({
      hiddenSettings: userData.hiddenSettings || {},
      netWhitelist,
      dynamicFilteringString: userData.dynamicFilteringString || "",
      urlFilteringString: userData.urlFilteringString || "",
      hostnameSwitchesString: userData.hostnameSwitchesString || "",
      lastRestoreFile: "ublock-backup.txt",
      lastRestoreTime: Date.now(),
      lastBackupFile: "",
      lastBackupTime: 0
    });

    const userFilters = Array.isArray(userData.userFilters)
      ? userData.userFilters.join("\\n")
      : (userData.userFilters || "");
    await ub.saveUserFilters(userFilters);

    if (Array.isArray(userData.selectedFilterLists)) {
      await ub.saveSelectedFilterLists(userData.selectedFilterLists);
    }

    setTimeout(() => { try { browser.runtime.reload(); } catch {} }, 250);
    return {
      filterLists: (userData.selectedFilterLists || []).length,
      importedLists: (userData.userSettings?.importedLists || []).length,
      userFilterLines: userFilters.split("\\n").filter(l => l.trim() && !l.trim().startsWith("!")).length,
      reloaded: true
    };
  `, timeoutMs);
}

async function importHeaderEditor(client, target, data, timeoutMs) {
  return evalAsyncJson(client, target.consoleActor, `
    const raw = ${JSON.stringify(data)};
    const stores = ["request", "sendHeader", "receiveHeader", "receiveBody"];

    function normalizeRule(rule, storeName) {
      const r = { ...rule };
      delete r.id;
      r.enable = r.enable === undefined ? true : Boolean(r.enable);
      r.isFunction = Boolean(r.isFunction);
      if (!r.condition) {
        r.condition = {};
        if (r.matchType === "regexp" && r.pattern) r.condition.regex = r.pattern;
        else if (r.matchType === "prefix" && r.pattern) r.condition.urlPrefix = r.pattern;
        else if (r.matchType === "domain" && r.pattern) r.condition.domain = [r.pattern];
        else if (r.matchType === "url" && r.pattern) r.condition.url = r.pattern;
        else if (r.matchType === "all") r.condition.all = true;
      }
      if ((storeName === "sendHeader" || storeName === "receiveHeader") && !r.isFunction) {
        if (!r.headers && r.action && typeof r.action === "object" && r.action.name) {
          r.headers = { [String(r.action.name).toLowerCase()]: r.action.value ?? "" };
        }
      }
      return r;
    }

    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("headereditor", 4);
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        for (const s of stores) {
          if (!d.objectStoreNames.contains(s)) {
            d.createObjectStore(s, { keyPath: "id", autoIncrement: true });
          }
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e.target.error || new Error("Failed to open headereditor IDB"));
    });

    const counts = {};
    for (const storeName of stores) {
      const list = Array.isArray(raw[storeName]) ? raw[storeName] : [];
      await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readwrite");
        const store = tx.objectStore(storeName);
        store.clear();
        for (const item of list) {
          store.add(normalizeRule(item, storeName));
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("IDB tx failed on " + storeName));
      });
      counts[storeName] = list.length;
    }
    db.close();

    await browser.storage.local.set({ "disable-all": false });
    setTimeout(() => { try { browser.runtime.reload(); } catch {} }, 150);
    return { counts, reloaded: true };
  `, timeoutMs);
}

async function importViolentmonkey(client, target, scripts, timeoutMs) {
  return evalAsyncJson(client, target.consoleActor, `
    const scripts = ${JSON.stringify(scripts)};
    const installed = [];
    for (const item of scripts) {
      let res;
      const data = { code: item.code, from: "firefox-config" };
      if (item.url) data.url = item.url;
      if (typeof globalThis.handleCommandMessage === "function") {
        res = await globalThis.handleCommandMessage({ cmd: "ParseScript", data });
      } else {
        res = await browser.runtime.sendMessage({ cmd: "ParseScript", data });
      }
      installed.push({
        filename: item.filename,
        id: res?.where?.id ?? res?.update?.props?.id ?? null,
        name: res?.update?.meta?.name || item.filename,
        source: item.url || "local"
      });
    }
    return { count: installed.length, installed };
  `, timeoutMs);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const payloads = loadPayloads();
  const allNames = Object.keys(ADDON_IDS);
  const selected = opts.only
    ? String(opts.only).split(",").map(s => s.trim()).filter(Boolean)
    : allNames;

  for (const name of selected) {
    if (!ADDON_IDS[name]) {
      throw new Error(`Unknown extension key "${name}". Valid: ${allNames.join(", ")}`);
    }
  }

  if (opts["dry-run"]) {
    console.log(JSON.stringify({
      dryRun: true,
      selected,
      summary: {
        sidebery: { hasSettings: Boolean(payloads.sidebery.settings), cssBytes: (payloads.sidebery.sidebarCSS || "").length },
        atbc: { keys: Object.keys(payloads.atbc).length },
        ublock: {
          filterLists: (payloads.ublock.selectedFilterLists || []).length,
          importedLists: (payloads.ublock.userSettings?.importedLists || []).length
        },
        "header-editor": {
          request: (payloads["header-editor"].request || []).length,
          sendHeader: (payloads["header-editor"].sendHeader || []).length,
          receiveHeader: (payloads["header-editor"].receiveHeader || []).length
        },
        violentmonkey: {
          local: payloads.violentmonkey.map(s => s.filename),
          external: opts["no-external"] ? [] : payloads.externalScripts.map(s => ({ name: s.name, url: s.url }))
        }
      }
    }, null, 2));
    return;
  }

  const port = Number(opts.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Provide --port <1-65535> (or use --dry-run)");
  }
  const timeoutMs = opts.timeout ? Number(opts.timeout) : 60000;

  console.error(`Connecting to Firefox RDP at 127.0.0.1:${port} (if Firefox prompts, click OK to allow remote debugging)...`);
  const client = new FirefoxRdpClient({ host: "127.0.0.1", port, timeoutMs });
  const results = {};

  try {
    await client.connect();
    const addons = await listAddons(client, timeoutMs);

    for (const key of selected) {
      const addonId = ADDON_IDS[key];
      const addon = addons.find(a => a.id === addonId);
      if (!addon) {
        results[key] = { ok: false, skipped: true, reason: `Addon ${addonId} not installed/active` };
        continue;
      }

      try {
        const { targets } = await getAddonFrameTargets(client, addon.actor, timeoutMs);
        const preferred =
          key === "ublock" ? /background\.html/i :
          key === "violentmonkey" ? /background/i :
          key === "header-editor" ? /background/i :
          null;
        const target = pickBestTarget(targets, preferred);

        let detail;
        if (key === "sidebery") detail = await importSidebery(client, target, payloads.sidebery, timeoutMs);
        else if (key === "atbc") detail = await importAtbc(client, target, payloads.atbc, timeoutMs);
        else if (key === "ublock") detail = await importUblock(client, target, payloads.ublock, timeoutMs);
        else if (key === "header-editor") detail = await importHeaderEditor(client, target, payloads["header-editor"], timeoutMs);
        else if (key === "violentmonkey") {
          const allScripts = [...payloads.violentmonkey];
          const externalErrors = [];
          if (!opts["no-external"]) {
            for (const entry of payloads.externalScripts) {
              try {
                allScripts.push(await fetchExternalUserscript(entry, Math.min(timeoutMs, 20000)));
              } catch (err) {
                externalErrors.push({ name: entry.name, error: err.message || String(err) });
              }
            }
          }
          detail = await importViolentmonkey(client, target, allScripts, timeoutMs);
          if (externalErrors.length) detail.externalErrors = externalErrors;
        }

        results[key] = { ok: true, targetUrl: target.url, detail };
      } catch (err) {
        results[key] = { ok: false, error: err.message || String(err) };
      }
    }

    console.log(JSON.stringify({ ok: Object.values(results).every(r => r.ok), results }, null, 2));
    if (!Object.values(results).every(r => r.ok)) {
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

main().catch(err => {
  console.error(err.message || err);
  process.exitCode = 1;
});
