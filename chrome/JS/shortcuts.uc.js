// ==UserScript==
// @name           Shortcuts
// @version        1.0.0
// @author         xiecang
// @homepageURL    https://github.com/xiecang/firefox-config
// @include        main
// @compatibility  Firefox 161
// @note           2026-12-12 v1.0.0 以零沙盒、零选区 IPC 的原生 keydown 监听替代 KeyChanger.uc.js + _keychanger.js，按 event.code 兼容 macOS Option 与中文输入法
// @description    轻量自维护全局快捷键（F1-F4、Alt 组合键与 Markdown 链接复制）
// ==/UserScript==

(function () {
    "use strict";

    function copyToClipboard(text) {
        const helper = Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper);
        helper.copyString(text);
    }

    function resolveClipboardTarget(rawText) {
        const text = (rawText || "").trim();
        if (!text) return null;
        if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(text)) {
            return text;
        }
        const domainLike = /^[a-zA-Z0-9][-a-zA-Z0-9]{0,62}(\.[a-zA-Z0-9][-a-zA-Z0-9]{0,62})+\.?(?:[/:?#].*)?$/;
        if (domainLike.test(text)) {
            return `https://${text}`;
        }
        return `https://www.google.com/search?q=${encodeURIComponent(text)}`;
    }

    function normalizeShortcutId(event) {
        if (!event) return null;
        const parts = [];
        if (event.ctrlKey) parts.push("Ctrl");
        if (event.altKey) parts.push("Alt");
        if (event.shiftKey) parts.push("Shift");
        if (event.metaKey) parts.push("Meta");

        const code = event.code || "";
        let main = "";
        if (/^F([1-9]|1[0-2])$/.test(code)) {
            main = code;
        } else if (/^Key([A-Z])$/.test(code)) {
            main = code.slice(3);
        } else if (code === "Backquote") {
            main = "`";
        } else if (typeof event.key === "string" && event.key.length > 0) {
            if (event.key === "·") {
                main = "`";
            } else if (/^F([1-9]|1[0-2])$/i.test(event.key)) {
                main = event.key.toUpperCase();
            } else if (event.key.length === 1) {
                main = event.key.toUpperCase();
            }
        }
        if (!main) return null;
        parts.push(main);
        return parts.join("+");
    }

    class Shortcuts {
        constructor() {
            this._cleanups = [];
            this.actions = {
                "F1": () => {
                    document.getElementById("cmd_newNavigatorTab")?.doCommand();
                },
                "F2": () => {
                    gBrowser.tabContainer.advanceSelectedTab(-1, true);
                },
                "F3": () => {
                    gBrowser.getFindBar().then((findBar) => {
                        if (findBar.hidden || findBar.getAttribute("hidden")) {
                            gBrowser.tabContainer.advanceSelectedTab(1, true);
                        } else {
                            findBar.getElement("find-next")?.doCommand();
                        }
                    });
                },
                "F4": () => {
                    if (typeof duplicateTabIn === "function") {
                        duplicateTabIn(gBrowser.selectedTab, "tab");
                    } else if (typeof gBrowser.duplicateTab === "function") {
                        gBrowser.selectedTab = gBrowser.duplicateTab(gBrowser.selectedTab);
                    }
                },
                "Alt+`": () => {
                    document.getElementById("unified-extensions-button")?.click();
                },
                "Alt+F1": () => {
                    if (gBrowser.selectedTab.getAttribute("pinned") !== "true") {
                        gBrowser.removeCurrentTab();
                    }
                },
                "Alt+F2": () => {
                    gBrowser.removeTabsToTheEndFrom(gBrowser.selectedTab);
                },
                "Alt+F3": () => {
                    gBrowser.removeAllTabsBut(gBrowser.selectedTab);
                },
                "Alt+F": () => {
                    const bar = document.getElementById("PersonalToolbar");
                    if (bar) setToolbarVisibility(bar, bar.collapsed);
                },
                "Alt+S": () => {
                    const key = "uc.tweak.sidebery-autohide";
                    if (window.xcButtonEvents?.toggleSidebarPin) {
                        window.xcButtonEvents.toggleSidebarPin();
                    } else {
                        Services.prefs.setBoolPref(key, !Services.prefs.getBoolPref(key, false));
                    }
                },
                "Alt+P": (event) => {
                    const win = event?.target?.relevantGlobal || event?.target?.ownerGlobal || window;
                    win.BrowserPageInfo();
                },
                "Alt+Z": () => {
                    try {
                        const cmd = document.getElementById("History:UndoCloseTab");
                        if (cmd) cmd.doCommand();
                        else undoCloseTab(0);
                    } catch (ex) {
                        if (typeof undoCloseTab === "function") undoCloseTab(0);
                    }
                },
                "Alt+V": () => {
                    const raw = (readFromClipboard() || "").trim();
                    const target = resolveClipboardTarget(raw);
                    if (!target) return;
                    try {
                        switchToTabHavingURI(target, true);
                    } catch (ex) {
                        switchToTabHavingURI(
                            `https://www.google.com/search?q=${encodeURIComponent(raw)}`,
                            true
                        );
                    }
                },
                "Alt+C": () => {
                    const url = gBrowser.currentURI.spec;
                    const title = gBrowser.contentTitle;
                    copyToClipboard(`[${title}](${url})`);
                },
                "Ctrl+Alt+Shift+C": () => {
                    let out = "";
                    for (const tab of gBrowser.tabs) {
                        const url = gBrowser.getBrowserForTab(tab).currentURI.spec;
                        out += `[${tab.label}](${url})\n`;
                    }
                    copyToClipboard(out);
                }
            };

            const onKeydown = (event) => this.handleKeydown(event);
            window.addEventListener("keydown", onKeydown, true);
            this._cleanups.push(() => window.removeEventListener("keydown", onKeydown, true));

            const onUnload = () => this.destroy();
            window.addEventListener("unload", onUnload, { once: true });
            this._cleanups.push(() => window.removeEventListener("unload", onUnload));
        }

        handleKeydown(event) {
            if (!event || event.isTrusted === false || event.isComposing || event.keyCode === 229) return;
            if (event.getModifierState?.("AltGraph")) return;

            const id = normalizeShortcutId(event);
            const action = id && this.actions[id];
            if (!action) return;

            event.preventDefault();
            event.stopImmediatePropagation();
            action(event);
        }

        destroy() {
            while (this._cleanups.length > 0) {
                try {
                    this._cleanups.pop()();
                } catch (ex) {}
            }
        }
    }

    Shortcuts.normalizeShortcutId = normalizeShortcutId;
    Shortcuts.resolveClipboardTarget = resolveClipboardTarget;

    function boot() {
        window.xcShortcuts?.destroy?.();
        window.xcShortcuts = new Shortcuts();
    }

    if (typeof gBrowserInit !== "undefined" && gBrowserInit.delayedStartupFinished) {
        boot();
    } else {
        const delayedListener = (subject, topic) => {
            if (topic === "browser-delayed-startup-finished" && subject === window) {
                Services.obs.removeObserver(delayedListener, topic);
                boot();
            }
        };
        Services.obs.addObserver(delayedListener, "browser-delayed-startup-finished");
    }
})();
