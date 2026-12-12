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
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.nextSibling = null;
    this.collapsed = false;
  }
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
