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

test("buttonEvents.uc.js fixes Google search URL, urlbar auxclick copy dedup, aligns alltabs-button, SidebarController, null safety, and unload cleanup", () => {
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
  assert.deepEqual(widgetMoves, [{ id: "alltabs-button", area: "nav-bar", position: 8 }]);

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

test("tabTool.uc.js removes tab only once on dblclick, intercepts view image in capture phase, syncs data-url, and cleans up on unload", () => {
  const progressListeners = new Set();
  const tab1 = new FakeNode("tab1", "tab");
  tab1.isTab = true;
  tab1.url = "https://github.com/xiecang/firefox-config";
  const browser1 = { currentURI: { spec: tab1.url } };

  const h = createWindowHarness({
    gContextMenu: {
      onCanvas: false,
      mediaURL: "https://example.com/cat.png",
      principal: { origin: "example" },
      csp: null,
      contentData: { referrerInfo: "ref" }
    }
  });
  h.ctx.gBrowser.tabs = [tab1];
  h.ctx.gBrowser.getBrowserForTab = t => (t === tab1 ? browser1 : { currentURI: { spec: "" } });
  h.ctx.gBrowser.getTabForBrowser = b => (b === browser1 ? tab1 : null);
  h.ctx.gBrowser.addTabsProgressListener = l => progressListeners.add(l);
  h.ctx.gBrowser.removeTabsProgressListener = l => progressListeners.delete(l);

  const viewImage = h.makeNode("context-viewimage", "menuitem");

  const src = fs.readFileSync(path.join(JS_DIR, "tabTool.uc.js"), "utf8");
  vm.runInNewContext(src, h.ctx, { filename: "tabTool.uc.js" });

  // Initial sync sets data-url on existing tabs, and location change updates it
  assert.equal(tab1.getAttribute("data-url"), "https://github.com/xiecang/firefox-config");
  for (const listener of progressListeners) {
    listener.onLocationChange(browser1, null, null, { spec: "https://www.bilibili.com/video/BV1" });
  }
  assert.equal(tab1.getAttribute("data-url"), "https://www.bilibili.com/video/BV1");

  h.tabContainer.dispatch("dblclick", { button: 0, ctrlKey: false, target: tab1 });
  assert.equal(h.removedTabs.length, 1);
  assert.equal(h.removedTabs[0].tab, tab1);
  assert.equal(h.removedTabs[0].opts.animate, true);

  const ev = viewImage.dispatch("command", { button: 0 });
  assert.equal(ev.immediateStopped, true);
  assert.equal(h.openedTabs.length, 1);
  assert.equal(h.openedTabs[0].url, "https://example.com/cat.png");
  assert.equal(h.openedTabs[0].where, "tab");

  h.tabContainer.dispatch("wheel", { deltaY: 120 });
  assert.deepEqual(h.advanced, [{ dir: 1, wrap: true }]);

  h.winNode.dispatch("unload");
  assert.equal(h.tabContainer.listenerCount("dblclick"), 0);
  assert.equal(viewImage.listenerCount("command"), 0);
  assert.equal(progressListeners.size, 0);
});

test("MouseGestures.uc.js runs RDR once, uses SidebarController & wheel, and cleans up on window unload", () => {
  const h = createWindowHarness();
  const src = fs.readFileSync(path.join(JS_DIR, "MouseGestures.uc.js"), "utf8");
  vm.runInNewContext(src, h.ctx, { filename: "MouseGestures.uc.js" });

  const mg = h.ctx.ucjsMouseGestures;
  assert.ok(mg);

  // RDR closes tabs to the end ONCE (no triple call)
  mg.GESTURES.RDR.cmd();
  assert.equal(h.removedTabs.length, 1);
  assert.equal(h.removedTabs[0].endFrom, h.ctx.gBrowser.selectedTab);

  // LD toggles history sidebar via SidebarController
  mg.GESTURES.LD.cmd();
  assert.deepEqual(h.sidebarToggles, ["viewHistorySidebar"]);

  // Right-button + wheel switches tabs via modern 'wheel' event
  h.tabpanels.dispatch("mousedown", { button: 2, screenX: 100, screenY: 100 });
  h.tabpanels.dispatch("wheel", { deltaY: 50 });
  assert.deepEqual(h.advanced, [{ dir: 1, wrap: true }]);

  // Window unload cleans up listeners on tabpanels
  h.winNode.dispatch("unload");
  assert.equal(h.tabpanels.listenerCount("wheel"), 0);
  assert.equal(h.tabpanels.listenerCount("mousedown"), 0);
});

test("_keychanger.js supports relevantGlobal on Alt+P, preserves URLs on Alt+V, and uses \\n for Markdown links", () => {
  const h = createWindowHarness();
  h.ctx.keys = {};
  h.ctx.gBrowser.tabs = [
    { label: "A", url: "https://a.test" },
    { label: "B", url: "https://b.test" }
  ];

  const src = fs.readFileSync(path.join(JS_DIR, "_keychanger.js"), "utf8");
  vm.runInNewContext(src, h.ctx, { filename: "_keychanger.js" });

  // Alt+P uses relevantGlobal (Firefox 152+)
  let pageInfoCalled = false;
  h.ctx.keys["Alt+P"]({ target: { relevantGlobal: { BrowserPageInfo: () => { pageInfoCalled = true; } } } });
  assert.equal(pageInfoCalled, true);

  // Alt+V handles full URL without corrupting via encodeURIComponent and accepts event safely
  h.ctx.readFromClipboard = () => "https://github.com/MrOtherGuy/fx-autoconfig";
  h.ctx.keys["Alt+V"]({ preventDefault() {}, stopPropagation() {} });
  assert.equal(h.openedTabs.at(-1).url, "https://github.com/MrOtherGuy/fx-autoconfig");

  // Alt+V handles plain search query
  h.ctx.readFromClipboard = () => "firefox rdp";
  h.ctx.keys["Alt+V"]({ preventDefault() {}, stopPropagation() {} });
  assert.equal(h.openedTabs.at(-1).url, "https://www.google.com/search?q=firefox%20rdp");

  // Ctrl+Shift+Alt+C uses \n line breaks
  h.ctx.keys["Ctrl+Shift+Alt+C"]();
  assert.equal(h.copied.at(-1), "[A](https://a.test)\n[B](https://b.test)\n");
});
