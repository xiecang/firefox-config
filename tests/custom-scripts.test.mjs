import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const JS_DIR = path.resolve(__dirname, "..", "chrome", "JS");

class FakeNode {
  constructor(id = "", localName = "box") {
    this.id = id;
    this.localName = localName;
    this.listeners = new Map();
    this.attrs = new Map();
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.nextSibling = null;
    this.collapsed = false;
  }
  get isConnected() { return Boolean(this.parentNode); }
  addEventListener(type, fn, opts) {
    const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture);
    const list = this.listeners.get(type) || [];
    list.push({ fn, capture, once: Boolean(opts?.once) });
    this.listeners.set(type, list);
  }
  removeEventListener(type, fn, opts) {
    const capture = typeof opts === "boolean" ? opts : Boolean(opts?.capture);
    const list = this.listeners.get(type) || [];
    this.listeners.set(
      type,
      list.filter(entry => !(entry.fn === fn && entry.capture === capture))
    );
  }
  dispatch(type, event = {}) {
    const list = [...(this.listeners.get(type) || [])];
    event.type = type;
    event.target ||= this;
    event.originalTarget ||= event.target;
    event.preventDefault ||= () => { event.defaultPrevented = true; };
    event.stopPropagation ||= () => { event.propagationStopped = true; };
    event.stopImmediatePropagation ||= () => { event.immediateStopped = true; };
    for (const entry of list) {
      if (typeof entry.fn === "function") entry.fn(event);
      else if (entry.fn && typeof entry.fn.handleEvent === "function") entry.fn.handleEvent(event);
      if (entry.once) this.removeEventListener(type, entry.fn, entry.capture);
      if (event.immediateStopped) break;
    }
    return event;
  }
  listenerCount(type) {
    return (this.listeners.get(type) || []).length;
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  insertBefore(child) { child.parentNode = this; this.children.push(child); return child; }
  after(child) {
    if (this.parentNode) {
      child.parentNode = this.parentNode;
      const idx = this.parentNode.children.indexOf(this);
      this.parentNode.children.splice(idx + 1, 0, child);
    }
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  removeChild(child) {
    this.children = this.children.filter(c => c !== child);
    child.parentNode = null;
  }
  matches(sel) { return sel === `#${this.id}`; }
  closest(sel) { return sel === ".tabbrowser-tab" && this.isTab ? this : null; }
}

function createWindowHarness(overrides = {}) {
  const nodes = new Map();
  const makeNode = (id, localName) => {
    const n = new FakeNode(id, localName);
    if (id) nodes.set(id, n);
    return n;
  };
  const winNode = new FakeNode("window", "window");
  const tabContainer = makeNode("tabbrowser-tabs", "tabs");
  const tabpanels = makeNode("tabbrowser-tabpanels", "tabpanels");
  const selectedBrowser = makeNode("browser", "browser");
  selectedBrowser.screenX = 0;
  selectedBrowser.screenY = 0;
  selectedBrowser.clientWidth = 1280;
  selectedBrowser.clientHeight = 760;
  const browserParent = makeNode("browser-parent", "stack");
  browserParent.appendChild(selectedBrowser);

  const prefs = new Map();
  const copied = [];
  const openedTabs = [];
  const removedTabs = [];
  const sidebarToggles = [];
  const advanced = [];

  const ctx = {
    location: { href: "chrome://browser/content/browser.xhtml" },
    screen: { width: 1440, height: 900 },
    document: {
      getElementById: id => nodes.get(id) || null,
      createXULElement: tag => new FakeNode("", tag),
      createElementNS: (_ns, tag) => {
        const el = new FakeNode("", tag);
        el.getContext = () => ({
          beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}
        });
        return el;
      }
    },
    gBrowserInit: { delayedStartupFinished: true },
    gBrowser: {
      currentURI: { spec: "https://example.com/page" },
      contentTitle: "Example Title",
      tabContainer,
      tabpanels,
      selectedBrowser,
      selectedTab: { _tPos: 1, label: "Tab 1", getAttribute: () => null },
      tabs: [],
      removeTab: (tab, opts) => removedTabs.push({ tab, opts }),
      removeTabsToTheEndFrom: tab => removedTabs.push({ endFrom: tab }),
      removeCurrentTab: () => removedTabs.push({ current: true }),
      removeAllTabsBut: tab => removedTabs.push({ allBut: tab }),
      getBrowserForTab: tab => ({ currentURI: { spec: tab.url } }),
      webNavigation: { canGoBack: true, goBack() {}, canGoForward: true, goForward() {} }
    },
    SidebarController: {
      toggle: id => sidebarToggles.push(id)
    },
    Services: {
      locale: { appLocaleAsBCP47: "zh-CN" },
      prefs: {
        getBoolPref: (k, def = false) => (prefs.has(k) ? prefs.get(k) : def),
        setBoolPref: (k, v) => prefs.set(k, v)
      },
      obs: { addObserver() {}, removeObserver() {} },
      scriptSecurityManager: { getSystemPrincipal: () => ({ system: true }) }
    },
    Cc: {
      "@mozilla.org/widget/clipboardhelper;1": {
        getService: () => ({ copyString: s => copied.push(s) })
      }
    },
    Ci: {
      nsIClipboardHelper: {},
      nsIScriptSecurityManager: { DISALLOW_SCRIPT: 1 }
    },
    Cu: { reportError: err => { throw err; } },
    BrowserUtils: { whereToOpenLink: () => "current" },
    urlSecurityCheck() {},
    openLinkIn: (url, where, opts) => openedTabs.push({ url, where, opts }),
    switchToTabHavingURI: (url, ignoreFragment) => openedTabs.push({ url, ignoreFragment }),
    readFromClipboard: () => "hello world",
    undoCloseTab: () => openedTabs.push({ undoCloseTab: true }),
    BrowserReloadSkipCache: () => openedTabs.push({ reloadSkipCache: true }),
    BrowserPageInfo: () => openedTabs.push({ pageInfo: true }),
    DownloadsPanel: { showDownloadsHistory: () => openedTabs.push({ downloads: true }) },
    PlacesCommandHook: { showPlacesOrganizer: arg => openedTabs.push({ organizer: arg }) },
    StatusPanel: { _label: "" },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout() {},
    addEventListener: (...args) => winNode.addEventListener(...args),
    removeEventListener: (...args) => winNode.removeEventListener(...args),
    Date,
    Math,
    URL,
    encodeURIComponent,
    console,
    ...overrides
  };
  tabContainer.advanceSelectedTab = (dir, wrap) => advanced.push({ dir, wrap });
  ctx.window = ctx;
  ctx.Components = { classes: ctx.Cc, interfaces: ctx.Ci };

  return {
    ctx,
    winNode,
    makeNode,
    tabContainer,
    tabpanels,
    copied,
    openedTabs,
    removedTabs,
    sidebarToggles,
    advanced,
    prefs
  };
}

test("buttonEvents.uc.js fixes Google search URL, urlbar auxclick copy dedup, preserves alltabs-button position, SidebarController, null safety, and unload cleanup", () => {
  const widgetMoves = [];
  const h = createWindowHarness({
    CustomizableUI: {
      AREA_TABSTRIP: "TabsToolbar",
      AREA_NAVBAR: "nav-bar",
      getPlacementOfWidget(id) {
        if (id === "alltabs-button") return { area: "TabsToolbar", position: 3 };
        if (id === "privateTab-button") return { area: "nav-bar", position: 7 };
        return null;
      },
      addWidgetToArea(id, area, position) {
        widgetMoves.push({ id, area, position });
      }
    }
  });
  const urlbar = h.makeNode("urlbar", "hbox");
  const sidebarBtn = h.makeNode("sidebar-button", "toolbarbutton");
  const sidebarHeader = h.makeNode("sidebar-header", "box");
  const sidebarClose = h.makeNode("sidebar-close", "toolbarbutton");
  sidebarHeader.appendChild(sidebarClose);
  h.prefs.set("uc.tweak.sidebery-autohide", true);
  // Intentionally omit #new-tab-button to verify null safety

  const src = fs.readFileSync(path.join(JS_DIR, "buttonEvents.uc.js"), "utf8");
  vm.runInNewContext(src, h.ctx, { filename: "buttonEvents.uc.js" });

  assert.ok(h.ctx.xcButtonEvents);
  assert.deepEqual(widgetMoves, []);

  // Sidebar pin toggle button created inside #sidebar-header and flips uc.tweak.sidebery-autohide live
  const pinBtn = sidebarHeader.children.find(c => c.id === "uc-sidebar-pin-button");
  assert.ok(pinBtn);
  assert.equal(pinBtn.getAttribute("checked"), "false");
  pinBtn.dispatch("command");
  assert.equal(h.prefs.get("uc.tweak.sidebery-autohide"), false);
  assert.equal(pinBtn.getAttribute("checked"), "true");
  h.ctx.xcButtonEvents.toggleSidebarPin();
  assert.equal(h.prefs.get("uc.tweak.sidebery-autohide"), true);
  assert.equal(pinBtn.getAttribute("checked"), "false");

  // Middle click via auxclick + duplicate click within 100ms only copies once
  urlbar.dispatch("auxclick", { button: 1 });
  urlbar.dispatch("click", { button: 1 });
  assert.deepEqual(h.copied, ["https://example.com/page"]);

  // Left and right click on sidebar button use SidebarController
  sidebarBtn.dispatch("click", { button: 0 });
  sidebarBtn.dispatch("click", { button: 2 });
  assert.deepEqual(h.sidebarToggles, ["viewHistorySidebar", "viewBookmarksSidebar"]);

  // Right click on #tabs-newtab-button resolves search query to Google /search?q=
  const fakeNewTab = h.makeNode("tabs-newtab-button", "toolbarbutton");
  h.winNode.dispatch("click", { button: 2, originalTarget: fakeNewTab });
  assert.equal(h.openedTabs[0].url, "https://www.google.com/search?q=hello%20world");

  // Middle click on tabContainer via auxclick + click within 100ms only restores once
  h.tabContainer.dispatch("auxclick", { button: 1 });
  h.tabContainer.dispatch("click", { button: 1 });
  assert.equal(h.openedTabs.filter(x => x.undoCloseTab).length, 1);

  // Unload cleans up listeners
  h.winNode.dispatch("unload");
  assert.equal(urlbar.listenerCount("auxclick"), 0);
  assert.equal(sidebarBtn.listenerCount("click"), 0);
});

test("buttonEvents.uc.js handles context menu enhancements, syncs tab data-url, and cleans up on unload", () => {
  const progressListeners = new Set();
  let viewImgCalled = false;
  const tab1 = new FakeNode("tab1", "tab");
  tab1.url = "https://github.com/xiecang/firefox-config";
  const browser1 = { currentURI: { spec: tab1.url } };

  const h = createWindowHarness({
    gContextMenu: {
      onImage: true,
      onLink: true,
      linkTextStr: "Firefox Config",
      viewImageInfo: () => { viewImgCalled = true; }
    }
  });
  h.ctx.gBrowser.tabs = [tab1];
  h.ctx.gBrowser.getBrowserForTab = t => (t === tab1 ? browser1 : { currentURI: { spec: "" } });
  h.ctx.gBrowser.getTabForBrowser = b => (b === browser1 ? tab1 : null);
  h.ctx.gBrowser.addTabsProgressListener = l => progressListeners.add(l);
  h.ctx.gBrowser.removeTabsProgressListener = l => progressListeners.delete(l);

  const ctxMenu = h.makeNode("contentAreaContextMenu", "menupopup");
  const copyImg = h.makeNode("context-copyimage", "menuitem");
  const copyLink = h.makeNode("context-copylink", "menuitem");
  ctxMenu.appendChild(copyImg);
  ctxMenu.appendChild(copyLink);

  const src = fs.readFileSync(path.join(JS_DIR, "buttonEvents.uc.js"), "utf8");
  vm.runInNewContext(src, h.ctx, { filename: "buttonEvents.uc.js" });

  // Initial sync sets data-url and deterministic data-accent (0-11), and location change updates both
  assert.equal(tab1.getAttribute("data-url"), "https://github.com/xiecang/firefox-config");
  const accent1 = tab1.getAttribute("data-accent");
  assert.match(accent1, /^(?:[0-9]|1[01])$/);
  for (const listener of progressListeners) {
    browser1.currentURI.spec = "https://www.bilibili.com/video/BV1";
    listener.onLocationChange(browser1, { isTopLevel: true }, null, { spec: "https://www.bilibili.com/video/BV1" });
  }
  assert.equal(tab1.getAttribute("data-url"), "https://www.bilibili.com/video/BV1");
  const accent2 = tab1.getAttribute("data-accent");
  assert.match(accent2, /^(?:[0-9]|1[01])$/);
  // Subframe (iframe) navigation must NOT overwrite top-level tab data-url or data-accent
  for (const listener of progressListeners) {
    listener.onLocationChange(browser1, { isTopLevel: false }, null, { spec: "https://s1.hdslb.com/iframe.html" });
  }
  assert.equal(tab1.getAttribute("data-url"), "https://www.bilibili.com/video/BV1");
  assert.equal(tab1.getAttribute("data-accent"), accent2);
  for (const listener of progressListeners) {
    browser1.currentURI.spec = "https://search.bilibili.com/all?keyword=test";
    listener.onLocationChange(browser1, { isTopLevel: true }, null, { spec: "https://search.bilibili.com/all?keyword=test" });
  }
  assert.equal(tab1.getAttribute("data-accent"), accent2);

  // Context menu items injected & visibility synced
  const viewImgItem = ctxMenu.children.find(c => c.id === "uc-context-view-image-info");
  const copyLinkTextItem = ctxMenu.children.find(c => c.id === "uc-context-copy-link-text");
  assert.ok(viewImgItem);
  assert.ok(copyLinkTextItem);

  ctxMenu.dispatch("popupshowing");
  assert.equal(viewImgItem.hidden, false);
  assert.equal(copyLinkTextItem.hidden, false);

  viewImgItem.dispatch("command");
  assert.equal(viewImgCalled, true);

  copyLinkTextItem.dispatch("command");
  assert.equal(h.copied.at(-1), "Firefox Config");

  // Duplicate, leading, and trailing separators (including across CSS-hidden items) are collapsed cleanly
  const cssHidden = new FakeNode("h1", "menuitem");
  const h2 = createWindowHarness({
    getComputedStyle: el => ({ display: el === cssHidden ? "none" : "flex", order: "0" })
  });
  const tabMenu = h2.makeNode("tabContextMenu", "menupopup");
  const sepLead = new FakeNode("s0", "menuseparator");
  const itemA = new FakeNode("a", "menuitem");
  const sep1 = new FakeNode("s1", "menuseparator");
  const sep2 = new FakeNode("s2", "menuseparator");
  const itemB = new FakeNode("b", "menuitem");
  const sepTrail = new FakeNode("s3", "menuseparator");
  for (const n of [sepLead, itemA, sep1, cssHidden, sep2, itemB, sepTrail]) tabMenu.appendChild(n);

  vm.runInNewContext(src, h2.ctx, { filename: "buttonEvents.uc.js" });
  tabMenu.dispatch("popupshowing");
  assert.equal(sepLead.getAttribute("data-uc-sep-hidden"), "true");
  assert.equal(sep1.getAttribute("data-uc-sep-hidden"), null);
  assert.equal(sep2.getAttribute("data-uc-sep-hidden"), "true");
  assert.equal(sepTrail.getAttribute("data-uc-sep-hidden"), "true");
  h2.winNode.dispatch("unload");

  h.winNode.dispatch("unload");
  assert.equal(progressListeners.size, 0);
  assert.equal(ctxMenu.children.find(c => c.id === "uc-context-view-image-info"), undefined);
});

test("MouseGestures.uc.js attaches mousemove on demand, sizes canvas to viewport, removes dead Pocket gestures, and cleans up on unload", () => {
  const h = createWindowHarness();
  const src = fs.readFileSync(path.join(JS_DIR, "MouseGestures.uc.js"), "utf8");
  vm.runInNewContext(src, h.ctx, { filename: "MouseGestures.uc.js" });

  const mg = h.ctx.ucjsMouseGestures;
  assert.ok(mg);
  assert.equal(mg.GESTURES.RULD, undefined);
  assert.equal(mg.GESTURES.RULDR, undefined);
  // No permanent mousemove listener before right-button drag starts
  assert.equal(h.tabpanels.listenerCount("mousemove"), 0);

  // RDR closes tabs to the end ONCE (no triple call)
  mg.GESTURES.RDR.cmd();
  assert.equal(h.removedTabs.length, 1);
  assert.equal(h.removedTabs[0].endFrom, h.ctx.gBrowser.selectedTab);

  // LD toggles history sidebar via SidebarController
  mg.GESTURES.LD.cmd();
  assert.deepEqual(h.sidebarToggles, ["viewHistorySidebar"]);

  // Right-drag attaches mousemove once, creates viewport-sized canvas, and detaches on mouseup
  h.tabpanels.dispatch("mousedown", { button: 2, screenX: 100, screenY: 100 });
  assert.equal(h.tabpanels.listenerCount("mousemove"), 1);
  h.tabpanels.dispatch("mousemove", { screenX: 140, screenY: 100 });
  const canvas = mg.xdTrailArea?.children?.[0];
  assert.equal(canvas?.getAttribute("width"), "1280");
  assert.equal(canvas?.getAttribute("height"), "760");
  h.tabpanels.dispatch("mouseup", { button: 2, screenX: 140, screenY: 100 });
  assert.equal(h.tabpanels.listenerCount("mousemove"), 0);

  // Right-button + wheel switches tabs via modern 'wheel' event
  h.tabpanels.dispatch("mousedown", { button: 2, screenX: 100, screenY: 100 });
  h.tabpanels.dispatch("wheel", { deltaY: 50 });
  assert.deepEqual(h.advanced, [{ dir: 1, wrap: true }]);
  assert.equal(h.tabpanels.listenerCount("mousemove"), 0);

  // Window unload cleans up listeners on tabpanels
  h.winNode.dispatch("unload");
  assert.equal(h.tabpanels.listenerCount("wheel"), 0);
  assert.equal(h.tabpanels.listenerCount("mousedown"), 0);
});

test("shortcuts.uc.js matches by event.code (macOS Option safe), handles Alt+P/Alt+V/Markdown copy, and cleans up on unload", () => {
  const h = createWindowHarness();
  h.ctx.gBrowser.tabs = [
    { label: "A", url: "https://a.test" },
    { label: "B", url: "https://b.test" }
  ];

  const src = fs.readFileSync(path.join(JS_DIR, "shortcuts.uc.js"), "utf8");
  vm.runInNewContext(src, h.ctx, { filename: "shortcuts.uc.js" });

  assert.ok(h.ctx.xcShortcuts);

  // Alt+P uses relevantGlobal (Firefox 152+) and works even when macOS produces "π" as event.key
  let pageInfoCalled = false;
  h.winNode.dispatch("keydown", {
    altKey: true,
    code: "KeyP",
    key: "π",
    target: { relevantGlobal: { BrowserPageInfo: () => { pageInfoCalled = true; } } }
  });
  assert.equal(pageInfoCalled, true);

  // Alt+V handles full URL without corrupting via encodeURIComponent
  h.ctx.readFromClipboard = () => "https://github.com/MrOtherGuy/fx-autoconfig";
  h.winNode.dispatch("keydown", { altKey: true, code: "KeyV", key: "√" });
  assert.equal(h.openedTabs.at(-1).url, "https://github.com/MrOtherGuy/fx-autoconfig");

  // Alt+V handles plain search query
  h.ctx.readFromClipboard = () => "firefox rdp";
  h.winNode.dispatch("keydown", { altKey: true, code: "KeyV", key: "√" });
  assert.equal(h.openedTabs.at(-1).url, "https://www.google.com/search?q=firefox%20rdp");

  // Alt+C copies current tab as Markdown
  h.winNode.dispatch("keydown", { altKey: true, code: "KeyC", key: "ç" });
  assert.equal(h.copied.at(-1), "[Example Title](https://example.com/page)");

  // Ctrl+Shift+Alt+C copies all tabs with \n line breaks
  h.winNode.dispatch("keydown", { ctrlKey: true, altKey: true, shiftKey: true, code: "KeyC", key: "Ç" });
  assert.equal(h.copied.at(-1), "[A](https://a.test)\n[B](https://b.test)\n");

  // F2 advances to previous tab
  h.winNode.dispatch("keydown", { code: "F2", key: "F2" });
  assert.deepEqual(h.advanced.at(-1), { dir: -1, wrap: true });

  // Unload cleans up keydown listener
  h.winNode.dispatch("unload");
  assert.equal(h.winNode.listenerCount("keydown"), 0);
});

test("textLink.uc.js extracts plain-text URLs safely, opens background/foreground/current tabs, and cleans up on unload", () => {
  const listeners = new Map();
  const loadedScripts = [];
  const openedLinks = [];
  const savedUrls = [];

  const h = createWindowHarness({
    URL,
    messageManager: {
      addMessageListener(name, fn) {
        listeners.set(name, fn);
      },
      removeMessageListener(name, fn) {
        if (listeners.get(name) === fn) listeners.delete(name);
      },
      loadFrameScript(uri, allowDelayed) {
        loadedScripts.push({ uri, allowDelayed });
      }
    },
    PrivateBrowsingUtils: { isWindowPrivate: () => false },
    openLinkIn(url, where, params) {
      openedLinks.push({ url, where, params });
    },
    saveURL(url) {
      savedUrls.push(url);
    }
  });
  h.ctx.Services.scriptSecurityManager = {
    createNullPrincipal: () => ({ isNullPrincipal: true })
  };

  const src = fs.readFileSync(path.join(JS_DIR, "textLink.uc.js"), "utf8");
  vm.runInNewContext(src, h.ctx, { filename: "textLink.uc.js" });

  assert.equal(loadedScripts.length, 1);
  assert.equal(loadedScripts[0].allowDelayed, true);
  assert.ok(listeners.has("xc_textlink:open"));

  const { extractUrlAtOffset, normalizeCandidateUrl } = h.ctx.window.__xcTextLink;
  assert.equal(
    extractUrlAtOffset("请看 https://www.v2ex.com/t/1264097#reply28，谢谢", 12),
    "https://www.v2ex.com/t/1264097#reply28"
  );
  assert.equal(
    extractUrlAtOffset("wiki (https://en.wikipedia.org/wiki/Firefox_(browser)).", 20),
    "https://en.wikipedia.org/wiki/Firefox_(browser)"
  );
  assert.equal(
    extractUrlAtOffset("残缺协议补全：ttps://www.v2ex.com/t/1264095 或 hxxps://mozilla.org", 15),
    "https://www.v2ex.com/t/1264095"
  );
  assert.equal(
    extractUrlAtOffset("残缺协议补全：ttps://www.v2ex.com/t/1264095 或 hxxps://mozilla.org", 48),
    "https://mozilla.org/"
  );
  assert.equal(normalizeCandidateUrl("ttps://github.com/xiecang/firefox-config"), "https://github.com/xiecang/firefox-config");
  assert.equal(normalizeCandidateUrl("hxxp://example.com/a"), "http://example.com/a");
  assert.equal(normalizeCandidateUrl("ｈｔｔｐｓ：／／example.com/test"), "https://example.com/test");
  assert.equal(normalizeCandidateUrl("github.com/xiecang/firefox-config"), "https://github.com/xiecang/firefox-config");
  // Must NOT false-trigger on code identifiers or unsafe protocols
  assert.equal(normalizeCandidateUrl("obj.length"), null);
  assert.equal(normalizeCandidateUrl("javascript:alert(1)"), null);

  const onMsg = listeners.get("xc_textlink:open");
  // Default double-click -> background tab
  onMsg({ name: "xc_textlink:open", data: { url: "https://example.com/bg", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false } });
  assert.equal(openedLinks.at(-1).where, "tab");
  assert.equal(openedLinks.at(-1).params.inBackground, true);
  assert.equal(openedLinks.at(-1).params.noReferrer, true);

  // Shift+double-click -> foreground tab
  onMsg({ name: "xc_textlink:open", data: { url: "https://example.com/fg", shiftKey: true, ctrlKey: false, metaKey: false, altKey: false } });
  assert.equal(openedLinks.at(-1).where, "tab");
  assert.equal(openedLinks.at(-1).params.inBackground, false);

  // Ctrl+double-click -> current tab
  onMsg({ name: "xc_textlink:open", data: { url: "https://example.com/cur", shiftKey: false, ctrlKey: true, metaKey: false, altKey: false } });
  assert.equal(openedLinks.at(-1).where, "current");

  // Alt+double-click -> saveURL
  onMsg({ name: "xc_textlink:open", data: { url: "https://example.com/file.zip", shiftKey: false, ctrlKey: false, metaKey: false, altKey: true } });
  assert.deepEqual(savedUrls, ["https://example.com/file.zip"]);

  // Rejects non-http(s)/ftp protocol on Chrome side too
  const countBefore = openedLinks.length;
  onMsg({ name: "xc_textlink:open", data: { url: "javascript:alert(1)" } });
  assert.equal(openedLinks.length, countBefore);

  // Unload cleans up message listener
  h.winNode.dispatch("unload");
  assert.equal(listeners.size, 0);
});

test("v2ex-lite.user.js decodes padded, unpadded, CJK-punctuated, and subtle Base64 without false positives", () => {
  const USERSCRIPTS_DIR = path.resolve(__dirname, "..", "userscripts");
  const src = fs.readFileSync(path.join(USERSCRIPTS_DIR, "v2ex-lite.user.js"), "utf8");
  assert.match(src, /\/\/ @name\s+V2EX Lite\b/);

  class MiniEl {
    constructor(tag, { id = "", className = "", text = "", attrs = {} } = {}) {
      this.tagName = tag.toUpperCase();
      this.id = id;
      this.className = className;
      this.dataset = {};
      this.style = {};
      this.attrs = new Map(Object.entries(attrs));
      this.children = [];
      this.textNodes = [];
      this.parentElement = null;
      this.classList = {
        add: (...cls) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) cur.add(c);
          this.className = Array.from(cur).join(" ");
        },
        contains: (c) => this.className.split(/\s+/).includes(c)
      };
      if (text) this.addText(text);
    }
    addText(val) {
      const tn = { nodeType: 3, nodeValue: val, parentElement: this };
      this.textNodes.push(tn);
      return tn;
    }
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    after() {}
    remove() {}
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    addEventListener() {}
    get textContent() {
      const own = this.textNodes.map(n => n.nodeValue).join("");
      const sub = this.children.map(c => c.textContent).join("");
      return own + sub;
    }
    set textContent(v) {
      this.children = [];
      this.textNodes = v ? [{ nodeType: 3, nodeValue: String(v), parentElement: this }] : [];
    }
    matches(sel) {
      return sel.split(",").some(part => {
        const s = part.trim();
        if (s === "a") return this.tagName === "A";
        if (s.startsWith(".")) return this.classList.contains(s.slice(1));
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (el) => {
        for (const c of el.children) {
          if (sel === ".xc-v2-decode" && c.classList.contains("xc-v2-decode")) out.push(c);
          else if (sel === ".xc-v2-decode-line" && c.classList.contains("xc-v2-decode-line")) out.push(c);
          else if (sel === ".reply_content" && c.classList.contains("reply_content")) out.push(c);
          else if (sel === ".topic_content" && c.classList.contains("topic_content")) out.push(c);
          else if (sel === "img" && c.tagName === "IMG") out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const head = new MiniEl("head");
  const body = new MiniEl("body");

  const makeTopic = (text) => {
    const el = new MiniEl("div", { className: "topic_content", text });
    body.appendChild(el);
    return el;
  };
  const makeReply = (id, setup) => {
    const cell = new MiniEl("div", { id, className: "cell" });
    const content = new MiniEl("div", { className: "reply_content" });
    setup(content);
    cell.appendChild(content);
    body.appendChild(cell);
    return content;
  };

  const mainTopic = makeTopic("PokoShot 兑换码 POKO-58ZD-WHQD-8PKF-1G72 https://pokoshot.app/");
  const subtleTopic = makeTopic("附言：5b6u5L+h77yaYWJjMTIz");

  const r1 = makeReply("r_1", c => c.addText("MzM0NjM1MTkyM0BxcS5jb20= 求个码"));
  const r2 = makeReply("r_2", c => c.addText("am9rZXJfcnVubmVyQHFxLmNvbQ== 求个码"));
  const r3 = makeReply("r_3", c => c.addText("bGl0dXJpYnlAb3V0bG9vay5jb20=，求个码"));
  const r4 = makeReply("r_4", c => c.addText("邮箱:aUBhb2l6ei5jb20= 和 base64=bWt3YXlAZHVjay5jb20="));
  const r5 = makeReply("r_5", c => c.addText("短码 YUBxcS5jb20= 与 MTIzNDU="));
  const r6 = makeReply("r_6", c => c.addText("无填充 MzM0NjM1MTkyM0BxcS5jb20 与换行 bGJienlmMDIyNkBnbWFpbC5jb20K"));
  const r7 = makeReply("r_7", c => {
    c.addText("@");
    c.appendChild(new MiniEl("a", { text: "MzM2ODkx", attrs: { href: "/member/MzM2ODkx" } }));
    c.addText(" 已发邮箱，ScreenStudio 很棒 ");
    c.appendChild(new MiniEl("a", { text: "https://shizo.app/p/sz-mplzslq", attrs: { href: "https://shizo.app/p/sz-mplzslq" } }));
  });

  const allTopicBodies = [mainTopic, subtleTopic];
  const allReplyCells = body.children.filter(c => c.id.startsWith("r_"));

  const doc = {
    head,
    body,
    getElementById: () => null,
    createElement: (tag) => new MiniEl(tag),
    addEventListener: () => {},
    querySelector: (sel) => {
      if (sel === ".topic_content") return allTopicBodies[0];
      return null;
    },
    querySelectorAll: (sel) => {
      if (sel === ".topic_content") return allTopicBodies;
      if (sel === '#Main .box .cell[id^="r_"]') return allReplyCells;
      return [];
    },
    createTreeWalker: (root) => {
      const list = [];
      const collect = (el) => {
        for (const tn of el.textNodes) list.push(tn);
        for (const c of el.children) collect(c);
      };
      collect(root);
      let idx = 0;
      return { nextNode: () => list[idx++] || null };
    }
  };

  const storage = new Map();
  const ctx = vm.createContext({
    document: doc,
    window: {},
    location: { pathname: "/t/1264572", reload: () => {} },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    NodeFilter: { SHOW_TEXT: 4 },
    atob,
    TextDecoder,
    Uint8Array,
    CSS: { escape: (s) => s },
    console,
    setTimeout,
    fetch: async () => ({ ok: false, text: async () => "" })
  });

  vm.runInNewContext(src, ctx, { filename: "v2ex-lite.user.js" });

  const decodedOf = (el) =>
    el.querySelectorAll(".xc-v2-decode-line").map(line => line.textContent.replace(/^Base64 解码：/, ""));

  assert.deepEqual(decodedOf(mainTopic), []);
  assert.deepEqual(decodedOf(subtleTopic), ["微信：abc123"]);
  assert.deepEqual(decodedOf(r1), ["3346351923@qq.com"]);
  assert.deepEqual(decodedOf(r2), ["joker_runner@qq.com"]);
  assert.deepEqual(decodedOf(r3), ["lituriby@outlook.com"]);
  assert.deepEqual(decodedOf(r4), ["i@aoizz.com", "mkway@duck.com"]);
  assert.deepEqual(decodedOf(r5), ["a@qq.com", "12345"]);
  assert.deepEqual(decodedOf(r6), ["3346351923@qq.com", "lbbzyf0226@gmail.com"]);
  assert.deepEqual(decodedOf(r7), []);
});

test("v2ex-lite.user.js nests self-replies, plain/case-insensitive @, N楼, data-parent-id, and grafts orphans into official .reply-threads-d/.reply-threads-f", async () => {
  const USERSCRIPTS_DIR = path.resolve(__dirname, "..", "userscripts");
  const src = fs.readFileSync(path.join(USERSCRIPTS_DIR, "v2ex-lite.user.js"), "utf8");

  class DomEl {
    constructor(tag, { id = "", className = "", text = "", attrs = {}, dataset = {} } = {}) {
      this.tagName = tag.toUpperCase();
      this.id = id;
      this.className = className;
      this.dataset = { ...dataset };
      this.style = {
        props: {},
        setProperty(k, v) { this.props[k] = String(v); }
      };
      this.attrs = new Map(Object.entries(attrs));
      this.children = [];
      this.textNodes = [];
      this.parentElement = null;
      this.classList = {
        add: (...cls) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) cur.add(c);
          this.className = Array.from(cur).join(" ");
        },
        remove: (...cls) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const c of cls) cur.delete(c);
          this.className = Array.from(cur).join(" ");
        },
        contains: (c) => this.className.split(/\s+/).includes(c)
      };
      if (text) this.addText(text);
    }
    get firstChild() { return this.children[0] || null; }
    addText(val) {
      const tn = { nodeType: 3, nodeValue: val, parentElement: this };
      this.textNodes.push(tn);
      return tn;
    }
    appendChild(child) {
      if (child.tagName === "#FRAGMENT") {
        for (const sub of [...child.children]) this.appendChild(sub);
        return child;
      }
      if (child.parentElement) {
        child.parentElement.children = child.parentElement.children.filter(c => c !== child);
      }
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.tagName === "#FRAGMENT") {
        for (const sub of [...child.children]) this.insertBefore(sub, ref);
        return child;
      }
      if (child.parentElement) {
        child.parentElement.children = child.parentElement.children.filter(c => c !== child);
      }
      const idx = this.children.indexOf(ref);
      child.parentElement = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      return child;
    }
    contains(node) {
      if (!node) return false;
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    after() {}
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter(c => c !== this);
        this.parentElement = null;
      }
    }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    addEventListener() {}
    get textContent() {
      return this.textNodes.map(n => n.nodeValue).join("") + this.children.map(c => c.textContent).join("");
    }
    set textContent(v) {
      this.children = [];
      this.textNodes = v ? [{ nodeType: 3, nodeValue: String(v), parentElement: this }] : [];
    }
    matches(sel) {
      return sel.split(",").some(raw => {
        const s = raw.trim();
        if (s === "a") return this.tagName === "A";
        if (s === "code") return this.tagName === "CODE";
        if (s === "pre") return this.tagName === "PRE";
        if (s === 'a[href^="/member/"]') return this.tagName === "A" && String(this.getAttribute("href") || "").startsWith("/member/");
        if (s === "strong a.dark") return this.tagName === "A" && this.classList.contains("dark") && this.parentElement?.tagName === "STRONG";
        if (s === 'strong a[href^="/member/"]') return this.matches('a[href^="/member/"]') && this.parentElement?.tagName === "STRONG";
        if (s === "span.no") return this.tagName === "SPAN" && this.classList.contains("no");
        if (s === ".cell[id^=\"r_\"]") return this.classList.contains("cell") && this.id.startsWith("r_");
        if (s === ".cell[data-depth]") return this.classList.contains("cell") && this.attrs.has("data-depth");
        if (s.startsWith(".")) return this.classList.contains(s.slice(1));
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      if (sel === ':scope > .cell[id^="r_"]') {
        return this.children.filter(c => c.classList.contains("cell") && c.id.startsWith("r_"));
      }
      if (sel === ":scope > table") {
        return this.children.filter(c => c.tagName === "TABLE");
      }
      const out = [];
      const walk = (el) => {
        for (const c of el.children) {
          if (sel === '.cell[id^="r_"] .cell[id^="r_"]') {
            if (c.classList.contains("cell") && c.id.startsWith("r_") && c.parentElement?.closest?.('.cell[id^="r_"]')) {
              out.push(c);
            }
          } else if (sel.split(",").some(part => {
            const p = part.trim();
            if (p === "img") return c.tagName === "IMG";
            return c.matches(p);
          })) {
            out.push(c);
          }
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  function runTopic({ boxClass = "box reply-threads reply-threads-off", repliesSpec = [], hasPager = false } = {}) {
    const head = new DomEl("head");
    const body = new DomEl("body");
    const replyBox = new DomEl("div", { className: boxClass });
    body.appendChild(replyBox);

    if (hasPager) {
      const pager = new DomEl("div", { className: "cell ps_container" });
      pager.appendChild(new DomEl("a", { className: "page_current", text: "1" }));
      pager.appendChild(new DomEl("a", { className: "page_normal", text: "2" }));
      replyBox.appendChild(pager);
    }

    const cellsByFloor = new Map();
    for (const r of repliesSpec) {
      const cell = new DomEl("div", {
        id: `r_${r.replyId || r.floor}`,
        className: "cell",
        attrs: r.attrs || {},
        dataset: { replyId: String(r.replyId || r.floor), ...(r.parentId ? { parentId: String(r.parentId) } : {}) }
      });
      const strong = new DomEl("strong");
      strong.appendChild(new DomEl("a", { className: "dark", text: r.author, attrs: { href: `/member/${r.author}` } }));
      cell.appendChild(strong);
      cell.appendChild(new DomEl("span", { className: "no", text: String(r.floor) }));
      const content = new DomEl("div", { className: "reply_content" });
      r.build(content, DomEl);
      cell.appendChild(content);
      replyBox.appendChild(cell);
      cellsByFloor.set(r.floor, cell);
    }

    const fetched = [];
    let drawLinesCalls = 0;
    const doc = {
      head,
      body,
      getElementById: (id) => (id === "topic-replies" ? body : null),
      createElement: (tag) => new DomEl(tag),
      createDocumentFragment: () => new DomEl("#fragment"),
      addEventListener: () => {},
      querySelector: (sel) => {
        if (sel === "#topic-replies .box") return replyBox;
        return body.querySelector(sel);
      },
      querySelectorAll: (sel) => {
        if (sel === '#Main .box .cell[id^="r_"]') return Array.from(cellsByFloor.values());
        return body.querySelectorAll(sel);
      },
      createTreeWalker: (root) => {
        const list = [];
        const collect = (el) => {
          for (const tn of el.textNodes) list.push(tn);
          for (const c of el.children) collect(c);
        };
        collect(root);
        let idx = 0;
        return { nextNode: () => list[idx++] || null };
      }
    };

    const storage = new Map();
    const winObj = {
      drawReplyLines: () => { drawLinesCalls += 1; }
    };
    const ctx = vm.createContext({
      document: doc,
      window: winObj,
      location: { pathname: "/t/1265335", reload: () => {} },
      localStorage: {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v))
      },
      NodeFilter: { SHOW_TEXT: 4 },
      atob,
      TextDecoder,
      Uint8Array,
      CSS: { escape: (s) => s },
      console,
      setTimeout,
      clearTimeout,
      fetch: async (url) => {
        fetched.push(url);
        return { ok: false, text: async () => "" };
      }
    });

    vm.runInNewContext(src, ctx, { filename: "v2ex-lite.user.js" });
    return { replyBox, cellsByFloor, fetched, getDrawLinesCalls: () => drawLinesCalls };
  }

  // 1. Flat mode: self-reply, case-insensitive @, plain @ after CJK punctuation, N楼, #N mismatch preference, PR #N ignore
    const flatRes = runTopic({
    repliesSpec: [
      { floor: 1, author: "Alice", build: (c) => c.addText("原帖首发回复") },
      { floor: 2, author: "Bob", build: (c) => c.addText("另一个独立观点") },
      { floor: 3, author: "Alice", build: (c, E) => { c.addText("@"); c.appendChild(new E("a", { text: "Alice", attrs: { href: "/member/Alice" } })); c.addText(" 补充一句"); } },
      { floor: 4, author: "Carol", build: (c, E) => { c.addText("@"); c.appendChild(new E("a", { text: "bob", attrs: { href: "/member/bob" } })); c.addText(" 同意"); } },
      { floor: 5, author: "Dave", build: (c) => c.addText("前面说的不错，@Carol 我也遇到过，联系 foo@Bob.com") },
      { floor: 6, author: "Eve", build: (c) => c.addText("同 1 楼，确实如此") },
      { floor: 7, author: "Frank", build: (c, E) => { c.addText("@"); c.appendChild(new E("a", { text: "Bob", attrs: { href: "/member/Bob" } })); c.addText(" 看看 #1 这个现象"); } },
      { floor: 8, author: "Grace", build: (c) => c.addText("独立回复，参考 PR #1 即可") },
      { floor: 9, author: "Heidi", build: (c, E) => { c.addText("@"); c.appendChild(new E("a", { text: "Alice", attrs: { href: "/member/Alice" } })); c.addText(" #1F 精准回复一楼"); } }
    ]
  });
  await new Promise(r => setTimeout(r, 10));

  const parentFloorOf = (res, floor) => {
    const cell = res.cellsByFloor.get(floor);
    const wrap = cell.parentElement;
    if (!wrap?.classList?.contains("xc-v2-nested")) return 0;
    return Number(wrap.parentElement.querySelector("span.no")?.textContent || 0);
  };

  assert.equal(parentFloorOf(flatRes, 3), 1, "self-reply @Alice attaches to Alice's prior floor");
  assert.equal(parentFloorOf(flatRes, 4), 2, "case-insensitive @bob attaches to Bob");
  assert.equal(parentFloorOf(flatRes, 5), 4, "unlinked plain ，@Carol attaches to Carol");
  assert.equal(parentFloorOf(flatRes, 6), 1, "Chinese '同 1 楼' attaches to floor 1");
  assert.equal(parentFloorOf(flatRes, 7), 2, "@Bob with unrelated #1 prefers Bob instead of hijacking to Alice #1");
  assert.equal(parentFloorOf(flatRes, 8), 0, "PR #1 does not falsely attach to floor 1");
  assert.equal(parentFloorOf(flatRes, 9), 1, "@Alice #1F attaches to exact floor 1 instead of Alice's latest #3");

  // 2. Official style-b (flat quote chips with data-parent-id) still nests cleanly
  const styleBRes = runTopic({
    boxClass: "box reply-threads reply-threads-b",
    repliesSpec: [
      { floor: 1, replyId: 1001, author: "Alice", build: (c) => c.addText("首评") },
      { floor: 2, replyId: 1002, parentId: 1001, author: "Bob", build: (c) => c.addText("无 @ 但带 data-parent-id") }
    ]
  });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(parentFloorOf(styleBRes, 2), 1);

  // 3. Official style-d (.reply-threads-d): grafts orphan data-depth="0" replies (e.g. t/1265335 #38 -> #33) into native tree without .xc-v2-nested double-wrapping
  const styleDRes = runTopic({
    boxClass: "box reply-threads reply-threads-d",
    repliesSpec: [
      { floor: 33, replyId: 18396242, author: "Inn0Vat10n", attrs: { "data-depth": "0" }, build: (c) => c.addText("据说沙丘 3 评分最差") },
      { floor: 35, replyId: 18396248, author: "caoliu", attrs: { "data-depth": "0" }, build: (c) => c.addText("我觉得还行") },
      { floor: 36, replyId: 18396288, author: "Bologna", attrs: { "data-depth": "1" }, build: (c) => c.addText("官方已嵌套回复 35") },
      { floor: 38, replyId: 18396340, author: "Bologna", attrs: { "data-depth": "0" }, build: (c, E) => { c.addText("@"); c.appendChild(new E("a", { text: "Inn0Vat10n", attrs: { href: "/member/Inn0Vat10n" } })); c.addText(" #33 应该比复联质感强一些"); } },
      { floor: 46, replyId: 18396490, author: "other", attrs: { "data-depth": "0" }, build: (c, E) => { c.addText("@"); c.appendChild(new E("a", { text: "Inn0Vat10n", attrs: { href: "/member/Inn0Vat10n" } })); c.addText(" 同感"); } }
    ]
  });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(styleDRes.replyBox.querySelectorAll(".xc-v2-nested").length, 0, "official .reply-threads-d must never use .xc-v2-nested wrappers");
  const orderedFloors = styleDRes.replyBox.querySelectorAll(':scope > .cell[id^="r_"]').map(c => ({
    floor: Number(c.querySelector("span.no")?.textContent || 0),
    depth: Number(c.dataset.depth),
    hasToggle: Boolean(c.querySelector(".reply-toggle")),
    joinFor: c.querySelector(".reply-tree-join")?.dataset?.for || "",
    linesFor: c.querySelectorAll(".reply-tree-line").map(l => l.dataset.for),
    more: c.querySelector(".reply-tree-more")?.textContent || ""
  }));
  assert.deepEqual(orderedFloors, [
    { floor: 33, depth: 0, hasToggle: true, joinFor: "", linesFor: [], more: "2 replies" },
    { floor: 38, depth: 1, hasToggle: false, joinFor: "18396242", linesFor: ["18396242"], more: "" },
    { floor: 46, depth: 1, hasToggle: false, joinFor: "18396242", linesFor: [], more: "" },
    { floor: 35, depth: 0, hasToggle: true, joinFor: "", linesFor: [], more: "1 reply" },
    { floor: 36, depth: 1, hasToggle: false, joinFor: "18396248", linesFor: [], more: "" }
  ]);

  // 4. Official style-f (.reply-threads-f): fills missing data-parent-id on orphan replies and triggers official drawReplyLines
  const styleFRes = runTopic({
    boxClass: "box reply-threads reply-threads-f",
    repliesSpec: [
      { floor: 33, replyId: 18396242, author: "Inn0Vat10n", build: (c) => c.addText("沙丘 3") },
      { floor: 38, replyId: 18396340, author: "Bologna", build: (c, E) => { c.addText("@"); c.appendChild(new E("a", { text: "Inn0Vat10n", attrs: { href: "/member/Inn0Vat10n" } })); c.addText(" #33 质感强一些"); } }
    ]
  });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(styleFRes.cellsByFloor.get(38).dataset.parentId, "18396242");
  assert.equal(styleFRes.getDrawLinesCalls(), 1);
});

test("ported UC scripts (SaveAsPNG, DragAndGo, UrlBarProgress) pass runtime helpers and lifecycle cleanup", () => {
  // 1. SaveAsPNG filename sanitization (macOS + Windows)
  {
    const h = createWindowHarness();
    const menu = h.makeNode("contentAreaContextMenu", "menupopup");
    const anchor = h.makeNode("context-saveimage", "menuitem");
    menu.appendChild(anchor);
    h.ctx.gBrowserInit = { delayedStartupFinished: true };
    h.ctx.Services.locale = { appLocaleAsBCP47: "zh-CN" };

    const src = fs.readFileSync(path.join(JS_DIR, "SaveAsPNG.uc.js"), "utf8");
    vm.runInNewContext(src, h.ctx, { filename: "SaveAsPNG.uc.js" });

    const { sanitizeFilename } = h.ctx.window.__xcSaveAsPng;
    assert.equal(sanitizeFilename("https://cdn.example.com/a/photo.webp?w=800#top"), "photo.png");
    assert.equal(sanitizeFilename("https://example.com/bad:name*.avif"), "bad_name_.png");
    assert.equal(sanitizeFilename("data:image/webp;base64,AAAA"), "image.png");
    assert.ok(menu.children.some(c => c.id === "uc-context-saveimage-png"));

    h.ctx.window.gContextMenu = { onImage: true };
    menu.dispatch("popupshowing", { target: menu });
    assert.equal(menu.children.find(c => c.id === "uc-context-saveimage-png").hidden, false);
    h.ctx.window.gContextMenu = { onImage: false };
    menu.dispatch("popupshowing", { target: menu });
    assert.equal(menu.children.find(c => c.id === "uc-context-saveimage-png").hidden, true);

    h.winNode.dispatch("unload");
    assert.equal(menu.children.some(c => c.id === "uc-context-saveimage-png"), false);
  }

  // 2. DragAndGo parent-process drag architecture, DataTransfer classification & lifecycle cleanup
  {
    const h = createWindowHarness();
    const loadedFrames = [];
    const removedDelayedFrames = [];
    const nullPrincipalCalls = [];
    const addTabCalls = [];
    h.ctx.document.documentElement = new FakeNode("root", "window");
    h.ctx.gBrowserInit = { delayedStartupFinished: true };
    h.ctx.Services.locale = { appLocaleAsBCP47: "zh-CN" };
    h.ctx.Services.scriptSecurityManager = {
      createNullPrincipal: (attrs) => {
        nullPrincipalCalls.push(attrs);
        return { attrs };
      }
    };
    h.ctx.window.mozInnerScreenX = 100;
    h.ctx.window.mozInnerScreenY = 80;
    h.ctx.window.innerWidth = 1400;
    h.ctx.window.innerHeight = 900;
    h.ctx.gBrowser.selectedBrowser.ownerDocument = h.ctx.document;
    h.ctx.gBrowser.selectedBrowser.nodeType = 1;
    h.ctx.gBrowser.selectedBrowser.currentURI = { host: "www.v2ex.com", spec: "https://www.v2ex.com/t/1265331#reply30" };
    h.ctx.gBrowser.selectedBrowser.getBoundingClientRect = () => ({ left: 48, top: 72, width: 1340, height: 820 });
    h.ctx.window.gBrowser = {
      ...h.ctx.gBrowser,
      addTab: (url, opts) => {
        addTabCalls.push({ url, opts });
        return { url, opts };
      }
    };
    h.ctx.window.messageManager = {
      loadFrameScript: (url) => loadedFrames.push(url),
      removeDelayedFrameScript: (url) => removedDelayedFrames.push(url)
    };

    // Minimal DOMParser stub for text/html payload classification tests
    class FakeDOMParser {
      parseFromString(html) {
        const aMatch = html.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        const imgMatch = html.match(/<img\b[^>]*src=["']([^"']+)["'][^>]*>/i);
        const hMatch = aMatch?.[2]?.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
        const stripTags = (s) => String(s || "").replace(/<[^>]+>/g, "");
        const anchorEl = aMatch ? {
          href: aMatch[1],
          textContent: stripTags(aMatch[2]),
          getAttribute: () => null,
          querySelector: (sel) => (sel.includes("h1") && hMatch ? { textContent: stripTags(hMatch[1]) } : null)
        } : null;
        const imgEl = imgMatch ? {
          getAttribute: (k) => (k === "src" ? imgMatch[1] : null)
        } : null;
        return {
          querySelector: (sel) => {
            if (sel === "a[href]") return anchorEl;
            if (sel === "img[src]") return imgEl;
            return null;
          }
        };
      }
    }
    h.ctx.DOMParser = FakeDOMParser;

    const src = fs.readFileSync(path.join(JS_DIR, "DragAndGo.uc.js"), "utf8");
    vm.runInNewContext(src, h.ctx, { filename: "DragAndGo.uc.js" });

    // Optional preview-only frame script still compiles cleanly and only hooks dragstart
    assert.equal(loadedFrames.length, 1);
    const decodedPreviewScript = decodeURIComponent(loadedFrames[0].replace(/^data:application\/javascript;charset=utf-8,/, ""));
    new vm.Script(decodedPreviewScript, { filename: "DragAndGo-preview.js" });
    assert.equal(h.tabpanels.listenerCount("dragstart"), 1);
    assert.equal(h.winNode.listenerCount("dragover"), 0);
    assert.equal(h.winNode.listenerCount("drop"), 0);
    assert.equal(h.winNode.listenerCount("dragend"), 0);

    const {
      calcDirection,
      matchRule,
      getRules,
      formatMarkdownLink,
      describeInvalidState,
      resolveDataTransferPayload,
      isInsideBrowserViewport
    } = h.ctx.window.__xcDragAndGo;
    const rules = getRules(true);

    // Pure vector direction: short threshold, generous 60deg cardinal cones, deliberate 30deg diagonal cones
    assert.equal(calcDirection(8, 6).tooShort, true);
    assert.equal(calcDirection(0, -40).dir, "U");
    assert.equal(calcDirection(0, 40).dir, "D");
    assert.equal(calcDirection(-40, 0).dir, "L");
    assert.equal(calcDirection(40, 0).dir, "R");
    assert.equal(calcDirection(60, 20).dir, "R");
    assert.equal(calcDirection(-60, 20).dir, "L");
    assert.deepEqual(
      { dir: calcDirection(-40, 40).dir, cardinal: calcDirection(-40, 40).cardinal },
      { dir: "DL", cardinal: "D" }
    );
    assert.equal(calcDirection(40, 40).dir, "DR");
    assert.equal(calcDirection(40, -40).dir, "UR");
    assert.equal(calcDirection(-40, -40).dir, "UL");

    assert.equal(
      formatMarkdownLink("DIFFERENT [Def] & Meaning\nExtra", "https://www.merriam-webster.com/dictionary/different"),
      "[DIFFERENT \\[Def\\] & Meaning Extra](https://www.merriam-webster.com/dictionary/different)"
    );
    assert.equal(formatMarkdownLink("", "https://example.com"), "[https://example.com](https://example.com)");

    // Core rules + diagonal Wayback + unbound diagonal fallback + unbound modifier explanation
    assert.equal(matchRule(rules, "link", "U", {})?.where, "tab");
    assert.equal(matchRule(rules, "link", "R", {})?.where, "tabshifted");
    assert.equal(matchRule(rules, "link", "D", {})?.where, "current");
    assert.equal(matchRule(rules, "link", "L", {})?.action, "copyMarkdown");
    assert.equal(matchRule(rules, "link", "L", { shiftKey: true })?.action, "copy");
    assert.equal(matchRule(rules, "link", "DL", { cardinal: "D" })?.action, "archive");
    assert.equal(matchRule(rules, "link", "DR", { cardinal: "R" })?.where, "tabshifted");
    assert.equal(matchRule(rules, "link", "R", { shiftKey: true }), null);

    assert.equal(matchRule(rules, "text", "U", {})?.action, "search");
    assert.equal(matchRule(rules, "text", "R", {})?.where, "tabshifted");
    assert.equal(matchRule(rules, "text", "D", { metaKey: true })?.where, "current");
    assert.equal(matchRule(rules, "text", "D", { ctrlKey: true })?.where, "current");
    assert.equal(matchRule(rules, "image", "D", {})?.action, "saveUrl");
    assert.equal(matchRule(rules, "image", "L", {})?.action, "copy");

    assert.match(describeInvalidState("link", "", {}, "short", true, false), /距离过短/);
    assert.match(describeInvalidState("link", "", {}, "short", true, true), /已取消/);
    assert.match(describeInvalidState("link", "R", { shiftKey: true }, "unbound", true, false), /⇧→.*未绑定/);
    assert.match(describeInvalidState("image", "U", { ctrlKey: true }, "unbound", true, true), /图片未绑定操作/);

    // DataTransfer payload classification matrix
    const makeDt = (map, extra = {}) => ({
      mozItemCount: 1,
      dropEffect: "none",
      mozUserCancelled: false,
      mozShowFailAnimation: true,
      getData: (k) => map[k] || "",
      ...extra
    });

    // V2EX t/1265331 #27 plain http:// link
    const p27 = resolveDataTransferPayload(makeDt({
      "text/x-moz-url-data": "http://shipautopsy.com/",
      "text/x-moz-url": "http://shipautopsy.com/\nshipautopsy.com",
      "text/html": '<a href="http://shipautopsy.com" rel="nofollow">shipautopsy.com</a>',
      "text/plain": "http://shipautopsy.com/"
    }), { DOMParserCtor: FakeDOMParser });
    assert.equal(p27.type, "link");
    assert.equal(p27.value, "http://shipautopsy.com/");
    assert.equal(p27.linkText, "shipautopsy.com");

    // Standalone extensionless CDN image
    const pImg = resolveDataTransferPayload(makeDt({
      "text/x-moz-url-data": "https://pbs.twimg.com/media/abc?format=jpg",
      "application/x-moz-file-promise-url": "https://pbs.twimg.com/media/abc?format=jpg",
      "text/html": '<img src="https://pbs.twimg.com/media/abc?format=jpg">'
    }), { DOMParserCtor: FakeDOMParser });
    assert.equal(pImg.type, "image");
    assert.equal(pImg.value, "https://pbs.twimg.com/media/abc?format=jpg");

    // Linked image: default -> link, accel -> image (with relative src resolution)
    const linkedImgDt = makeDt({
      "text/x-moz-url-data": "https://example.com/post/1",
      "text/html": '<a href="https://example.com/post/1"><img src="/assets/pic.webp"></a>'
    });
    assert.equal(resolveDataTransferPayload(linkedImgDt, { accel: false, DOMParserCtor: FakeDOMParser }).type, "link");
    const pLinkedImgAccel = resolveDataTransferPayload(linkedImgDt, { accel: true, DOMParserCtor: FakeDOMParser });
    assert.equal(pLinkedImgAccel.type, "image");
    assert.equal(pLinkedImgAccel.value, "https://example.com/assets/pic.webp");

    // Selected text vs bare domain text vs javascript: link vs file drag
    assert.equal(resolveDataTransferPayload(makeDt({ "text/plain": "Firefox 162" })).type, "text");
    const pBareDomain = resolveDataTransferPayload(makeDt({ "text/plain": "shipautopsy.com" }));
    assert.equal(pBareDomain.type, "link");
    assert.equal(pBareDomain.value, "https://shipautopsy.com");
    assert.equal(resolveDataTransferPayload(makeDt({ "text/x-moz-url-data": "javascript:void(0)" })), null);
    assert.equal(resolveDataTransferPayload(makeDt({ "text/plain": "file" }, { files: [{}] })), null);
    assert.equal(resolveDataTransferPayload(makeDt({}, { mozItemCount: 0 })), null);

    // Viewport bounds check excludes URL bar (top < 80+72=152) and Sidebery sidebar (left < 100+48=148)
    const browserNode = h.ctx.gBrowser.selectedBrowser;
    assert.equal(isInsideBrowserViewport({ x: 300, y: 300 }, "screen", browserNode, h.ctx.window), true);
    assert.equal(isInsideBrowserViewport({ x: 300, y: 120 }, "screen", browserNode, h.ctx.window), false);
    assert.equal(isInsideBrowserViewport({ x: 120, y: 300 }, "screen", browserNode, h.ctx.window), false);

    // End-to-end parent-process drag lifecycle:
    // Case A: remote <browser> drag right on V2EX #27 link in container tab (userContextId=2) -> opens background tab
    browserNode.setAttribute("usercontextid", "2");
    const v27Dt = makeDt({
      "text/x-moz-url-data": "http://shipautopsy.com/",
      "text/x-moz-url": "http://shipautopsy.com/\nshipautopsy.com",
      "text/html": '<a href="http://shipautopsy.com" rel="nofollow">shipautopsy.com</a>'
    });
    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 400, screenY: 400, dataTransfer: v27Dt });
    assert.equal(v27Dt.mozShowFailAnimation, false);
    assert.equal(h.winNode.listenerCount("dragover"), 1);
    h.winNode.dispatch("dragover", { screenX: 480, screenY: 400, dataTransfer: v27Dt });
    const tipEl = h.ctx.document.documentElement.children.find(c => c.id === "uc-drag-go-tooltip");
    assert.equal(tipEl?.dataset?.visible, "true");
    assert.match(tipEl?.textContent || "", /→ 后台新标签打开链接/);
    h.winNode.dispatch("dragend", { screenX: 480, screenY: 400, dataTransfer: v27Dt });
    assert.equal(addTabCalls.length, 1);
    assert.equal(addTabCalls[0].url, "http://shipautopsy.com/");
    assert.equal(addTabCalls[0].opts.inBackground, true);
    assert.equal(addTabCalls[0].opts.userContextId, 2);
    assert.equal(nullPrincipalCalls.at(-1).userContextId, 2);
    assert.equal(h.winNode.listenerCount("dragover"), 0);

    // Case B: dragging UP into URL bar hides tooltip and cancels on dragend
    addTabCalls.length = 0;
    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 400, screenY: 400, dataTransfer: v27Dt });
    h.winNode.dispatch("dragover", { screenX: 400, screenY: 110, dataTransfer: v27Dt });
    assert.equal(tipEl?.dataset?.visible, "false");
    h.winNode.dispatch("dragend", { screenX: 400, screenY: 110, dataTransfer: v27Dt });
    assert.equal(addTabCalls.length, 0);

    // Case C: dropping onto an in-page <input> (browser target with dropEffect="copy") cancels super-drag
    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 400, screenY: 400, dataTransfer: v27Dt });
    h.winNode.dispatch("dragover", { screenX: 480, screenY: 400, dataTransfer: v27Dt });
    h.winNode.dispatch("drop", { target: browserNode, originalTarget: browserNode, dataTransfer: makeDt({}, { dropEffect: "copy" }) });
    h.winNode.dispatch("dragend", { screenX: 480, screenY: 400, dataTransfer: makeDt({}, { dropEffect: "copy" }) });
    assert.equal(addTabCalls.length, 0);

    // Case D: Esc cancel (mozUserCancelled=true) cancels super-drag
    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 400, screenY: 400, dataTransfer: v27Dt });
    h.winNode.dispatch("dragover", { screenX: 480, screenY: 400, dataTransfer: v27Dt });
    h.winNode.dispatch("dragend", { screenX: 480, screenY: 400, dataTransfer: makeDt({}, { mozUserCancelled: true }) });
    assert.equal(addTabCalls.length, 0);

    // Case E: FindBar <input> inside tabpanels (same chrome document) is ignored on dragstart
    const findbarInput = new FakeNode("findbar-textbox", "input");
    findbarInput.nodeType = 1;
    findbarInput.ownerDocument = h.ctx.document;
    h.tabpanels.dispatch("dragstart", { target: findbarInput, originalTarget: findbarInput, screenX: 400, screenY: 400, dataTransfer: makeDt({ "text/plain": "search" }) });
    assert.equal(h.winNode.listenerCount("dragover"), 0);

    // Case F: non-remote about: page (different ownerDocument, non-editable) still drags cleanly
    const aboutLink = new FakeNode("about-link", "a");
    aboutLink.nodeType = 1;
    aboutLink.ownerDocument = { different: true };
    aboutLink.closest = () => null;
    h.tabpanels.dispatch("dragstart", { target: aboutLink, originalTarget: aboutLink, screenX: 400, screenY: 400, dataTransfer: v27Dt });
    assert.equal(h.winNode.listenerCount("dragover"), 1);
    h.winNode.dispatch("dragend", { screenX: 480, screenY: 400, dataTransfer: v27Dt });
    assert.equal(addTabCalls.length, 1);

    // Case G: Exact macOS Firefox 162.0.1 [DragProbe] sequence:
    // dragstart -> dragover -> draggingExited dragleave(relatedTarget=null) at interior release coords -> EndAsStale dragend at (wx, wy)
    addTabCalls.length = 0;
    const macDt = makeDt({
      "text/x-moz-url-data": "http://shipautopsy.com/",
      "text/x-moz-url": "http://shipautopsy.com/\nshipautopsy.com",
      "text/html": '<a href="http://shipautopsy.com" rel="nofollow">shipautopsy.com</a>'
    });
    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 523, screenY: 636, dataTransfer: macDt });
    assert.equal(macDt.mozShowFailAnimation, false);
    h.winNode.dispatch("dragover", { screenX: 748, screenY: 615, dataTransfer: makeDt({}, { dropEffect: "move" }) });
    h.winNode.dispatch("dragleave", { relatedTarget: null, screenX: 748, screenY: 615, dataTransfer: makeDt({}, { dropEffect: "none" }) });
    h.winNode.dispatch("dragend", { screenX: 100, screenY: 80, dataTransfer: makeDt({}, { mozUserCancelled: true, dropEffect: "none" }) });
    assert.equal(addTabCalls.length, 1);
    assert.equal(addTabCalls[0].url, "http://shipautopsy.com/");
    assert.equal(addTabCalls[0].opts.inBackground, true);
    assert.equal(h.winNode.listenerCount("dragleave"), 0);
    assert.equal(h.winNode.listenerCount("keydown"), 0);

    // Case H: Real Escape cancel (either keydown Escape or mozUserCancelled at non-origin screen coords) still cancels
    addTabCalls.length = 0;
    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 550, screenY: 556, dataTransfer: v27Dt });
    h.winNode.dispatch("dragover", { screenX: 690, screenY: 530, dataTransfer: v27Dt });
    h.winNode.dispatch("dragend", { screenX: 690, screenY: 530, dataTransfer: makeDt({}, { mozUserCancelled: true, dropEffect: "none" }) });
    assert.equal(addTabCalls.length, 0);

    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 550, screenY: 556, dataTransfer: v27Dt });
    h.winNode.dispatch("dragover", { screenX: 690, screenY: 530, dataTransfer: v27Dt });
    h.winNode.dispatch("keydown", { key: "Escape" });
    h.winNode.dispatch("dragend", { screenX: 100, screenY: 80, dataTransfer: makeDt({}, { mozUserCancelled: true, dropEffect: "none" }) });
    assert.equal(addTabCalls.length, 0);

    // Case I: Genuinely leaving window (dragleave outside browser viewport) or dragging over URL bar before EndAsStale does NOT false-trigger
    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 550, screenY: 556, dataTransfer: v27Dt });
    h.winNode.dispatch("dragover", { screenX: 690, screenY: 530, dataTransfer: v27Dt });
    h.winNode.dispatch("dragleave", { relatedTarget: null, screenX: 1550, screenY: 530 });
    assert.equal(tipEl?.dataset?.visible, "false");
    h.winNode.dispatch("dragend", { screenX: 100, screenY: 80, dataTransfer: makeDt({}, { mozUserCancelled: true, dropEffect: "none" }) });
    assert.equal(addTabCalls.length, 0);

    h.tabpanels.dispatch("dragstart", { target: browserNode, originalTarget: browserNode, screenX: 550, screenY: 556, dataTransfer: v27Dt });
    h.winNode.dispatch("dragover", { screenX: 400, screenY: 110, dataTransfer: v27Dt });
    h.winNode.dispatch("dragend", { screenX: 100, screenY: 80, dataTransfer: makeDt({}, { mozUserCancelled: true, dropEffect: "none" }) });
    assert.equal(addTabCalls.length, 0);

    h.winNode.dispatch("unload");
    assert.equal(h.tabpanels.listenerCount("dragstart"), 0);
    assert.equal(h.winNode.listenerCount("dragover"), 0);
    assert.equal(h.winNode.listenerCount("dragleave"), 0);
    assert.equal(h.winNode.listenerCount("keydown"), 0);
    assert.equal(removedDelayedFrames.length, 1);
    assert.equal(h.ctx.window.UCDragAndGo, undefined);
  }

  // 3. UrlBarProgress registers/cleans up listeners (kept available when re-enabled)
  {
    const h = createWindowHarness();
    h.ctx.document.documentElement = new FakeNode("root", "window");
    h.ctx.document.createElementNS = (_, tag) => new FakeNode("", tag);
    const urlbar = h.makeNode("urlbar", "hbox");
    const urlbarBg = h.makeNode("urlbar-background", "hbox");
    urlbar.querySelector = (sel) => (sel.includes("urlbar-background") ? urlbarBg : null);
    urlbarBg.style = {
      props: {},
      setProperty(k, v) { this.props[k] = v; },
      removeProperty(k) { delete this.props[k]; }
    };
    urlbarBg.removeAttribute = (k) => urlbarBg.attrs.delete(k);
    h.ctx.gBrowserInit = { delayedStartupFinished: true };
    h.ctx.window.gBrowser = h.ctx.gBrowser;
    const progressListeners = [];
    h.ctx.gBrowser.addTabsProgressListener = (l) => progressListeners.push(l);
    h.ctx.gBrowser.removeTabsProgressListener = (l) => {
      const idx = progressListeners.indexOf(l);
      if (idx >= 0) progressListeners.splice(idx, 1);
    };
    h.ctx.Services.prefs.addObserver = () => {};
    h.ctx.Services.prefs.removeObserver = () => {};
    h.ctx.Services.prefs.getStringPref = () => "";

    const src = fs.readFileSync(path.join(JS_DIR, "UrlBarProgress.uc.js"), "utf8");
    vm.runInNewContext(src, h.ctx, { filename: "UrlBarProgress.uc.js" });

    assert.equal(progressListeners.length, 1);
    assert.equal(urlbarBg.getAttribute("urlbar-progress-root"), "true");
    h.winNode.dispatch("unload");
    assert.equal(progressListeners.length, 0);
    assert.equal(h.ctx.window.UrlBarProgress, undefined);
  }
});
