// ==UserScript==
// @name           Button Events
// @version        0.4.0
// @author         xiecang
// @homepageURL    https://github.com/xiecang/firefox-config
// @include        main
// @compatibility  Firefox 152
// @note           2026-12-06 v0.4.0 侧边栏顶栏新增一键固定/自动隐藏切换按钮 (#uc-sidebar-pin-button) 与快捷键 API
// @note           2026-12-06 v0.3.0 将「搜索和管理标签页」(#alltabs-button) 自动对齐到导航栏「新建隐私标签页」按钮旁
// @note           2026-12-06 补齐 UserScript 头，修复 Google 搜索 URL、地址栏 auxclick 中键复制、SidebarController 兼容、空值保护与 unload 清理
// @long-description
// @description
/*
中键点击地址栏自动复制网址
左键「侧边栏」打开历史记录，右键打开书签
双击侧边栏顶部切换左右停靠位置
右键「历史按钮」恢复最后关闭的标签
右键「下载按钮」打开下载历史
右键「三道杠」右侧打开侧边栏
右键「地址栏书签图标」打开书签管理界面
右键「新建标签按钮」访问剪贴板内容
中键「新建标签页按钮/标签栏」恢复关闭的标签页
右键「地址栏刷新按钮」强制刷新页面（跳过缓存）
*/
// @downloadURL    https://cdn.jsdelivr.net/gh/xiecang/firefox-config@master/chrome/JS/buttonEvents.uc.js
// @updateURL      https://cdn.jsdelivr.net/gh/xiecang/firefox-config@master/chrome/JS/buttonEvents.uc.js
// ==/UserScript==

(function () {
    "use strict";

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

    function getSidebarController() {
        return window.SidebarController || window.SidebarUI || null;
    }

    class ButtonEvents {
        constructor() {
            this._cleanups = [];
            this._lastMiddleCopyAt = 0;
            this._lastUndoCloseAt = 0;

            this.urlbarEvents();
            this.alignAllTabsButton();
            this.sidebarButtonEvents();
            this.sidebarHeaderEvents();
            this.sidebarPinToggle();
            this.historyPanelmenuEvents();
            this.rightClickOpenDownloadHistory();
            this.rightClickOpenSideBar();
            this.rightClickOpenBookmarkManager();
            this.rightClickNewTabButtonReadClipboard();
            this.middleClickNewTabButtonOpenLastCloseTab();
            this.rightClickReloadButtonSkipCache();

            const onUnload = () => this.destroy();
            window.addEventListener("unload", onUnload, { once: true });
            this._cleanups.push(() => window.removeEventListener("unload", onUnload));
        }

        _listen(target, type, handler, options = false) {
            if (!target || typeof target.addEventListener !== "function") return;
            target.addEventListener(type, handler, options);
            this._cleanups.push(() => target.removeEventListener(type, handler, options));
        }

        destroy() {
            while (this._cleanups.length > 0) {
                try {
                    this._cleanups.pop()();
                } catch (ex) {}
            }
        }

        // 中键点击地址栏自动复制网址（Firefox 136+ 同时覆盖 auxclick 与 click 并去重）
        urlbarEvents() {
            if (!location.href.startsWith("chrome://browser/content/browser.x")) return;
            const urlbar = document.getElementById("urlbar");
            if (!urlbar) return;

            const onMiddleClick = (e) => {
                if (e.button !== 1) return;
                const now = Date.now();
                if (now - this._lastMiddleCopyAt < 100) return;
                this._lastMiddleCopyAt = now;
                const clipboard = Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper);
                clipboard.copyString(gBrowser.currentURI.spec);
            };
            this._listen(urlbar, "auxclick", onMiddleClick, false);
            this._listen(urlbar, "click", onMiddleClick, false);
        }

        // 将「搜索和管理标签页」(#alltabs-button) 与「打开新的隐私标签」(#privateTab-button) 放在导航栏同一排且紧邻对齐
        alignAllTabsButton() {
            if (!location.href.startsWith("chrome://browser/content/browser.x")) return;
            if (typeof CustomizableUI === "undefined") return;
            try {
                const allTabsPlacement = CustomizableUI.getPlacementOfWidget("alltabs-button");
                if (!allTabsPlacement || allTabsPlacement.area !== CustomizableUI.AREA_TABSTRIP) return;
                const privatePlacement = CustomizableUI.getPlacementOfWidget("privateTab-button");
                if (privatePlacement && privatePlacement.area === CustomizableUI.AREA_NAVBAR) {
                    CustomizableUI.addWidgetToArea(
                        "alltabs-button",
                        CustomizableUI.AREA_NAVBAR,
                        privatePlacement.position + 1
                    );
                } else {
                    CustomizableUI.addWidgetToArea("alltabs-button", CustomizableUI.AREA_NAVBAR);
                }
            } catch (ex) {}
        }

        // 左键「侧边栏」打开历史记录，右键打开书签
        sidebarButtonEvents() {
            const btn = document.getElementById("sidebar-button");
            if (!btn) return;
            this._listen(btn, "click", (e) => {
                const sidebar = getSidebarController();
                if (!sidebar) return;
                if (e.button === 0) {
                    e.preventDefault();
                    e.stopPropagation();
                    sidebar.toggle("viewHistorySidebar");
                } else if (e.button === 2) {
                    e.preventDefault();
                    e.stopPropagation();
                    sidebar.toggle("viewBookmarksSidebar");
                }
            }, false);
        }

        // 双击侧边栏顶部切换左右停靠位置
        sidebarHeaderEvents() {
            const header = document.getElementById("sidebar-header");
            if (!header) return;
            this._listen(header, "dblclick", (e) => {
                if (e.button === 0) {
                    const key = "sidebar.position_start";
                    Services.prefs.setBoolPref(key, !Services.prefs.getBoolPref(key, true));
                }
            }, false);
        }

        // 侧边栏顶栏一键固定/取消自动隐藏按钮（实时切换 uc.tweak.sidebery-autohide，无需重启）
        sidebarPinToggle() {
            const PREF_KEY = "uc.tweak.sidebery-autohide";
            const header = document.getElementById("sidebar-header");
            const closeBtn = document.getElementById("sidebar-close");
            if (!header) return;

            let pinBtn = document.getElementById("uc-sidebar-pin-button");
            if (!pinBtn && typeof document.createXULElement === "function") {
                pinBtn = document.createXULElement("toolbarbutton");
                pinBtn.id = "uc-sidebar-pin-button";
                pinBtn.setAttribute("class", "close-icon tabbable");
                pinBtn.setAttribute("type", "checkbox");
                if (closeBtn && closeBtn.parentNode === header) {
                    header.insertBefore(pinBtn, closeBtn);
                } else {
                    header.appendChild(pinBtn);
                }
            }
            if (!pinBtn) return;

            const syncState = () => {
                const autoHide = Services.prefs.getBoolPref(PREF_KEY, false);
                const pinned = !autoHide;
                pinBtn.setAttribute("checked", pinned ? "true" : "false");
                pinBtn.setAttribute(
                    "tooltiptext",
                    pinned
                        ? "取消固定侧边栏（恢复悬停自动隐藏，Alt+S）"
                        : "固定侧边栏（暂停悬停自动隐藏，Alt+S）"
                );
            };

            this.toggleSidebarPin = () => {
                const autoHide = Services.prefs.getBoolPref(PREF_KEY, false);
                Services.prefs.setBoolPref(PREF_KEY, !autoHide);
                syncState();
            };

            this._listen(pinBtn, "command", () => this.toggleSidebarPin(), false);
            this._listen(pinBtn, "click", (e) => {
                if (e.button === 0 && e.type === "click") {
                    e.stopPropagation();
                }
            }, false);

            if (typeof Services.prefs.addObserver === "function") {
                const prefObserver = {
                    observe: (_subject, _topic, data) => {
                        if (data === PREF_KEY) syncState();
                    }
                };
                Services.prefs.addObserver(PREF_KEY, prefObserver);
                this._cleanups.push(() => {
                    try { Services.prefs.removeObserver(PREF_KEY, prefObserver); } catch (ex) {}
                });
            }

            syncState();
        }

        // 右键「历史按钮」恢复最后关闭的标签
        historyPanelmenuEvents() {
            const btn = document.getElementById("history-panelmenu");
            if (!btn) return;
            this._listen(btn, "click", (e) => {
                if (e.button === 2) {
                    e.preventDefault();
                    e.stopPropagation();
                    undoCloseTab();
                }
            }, false);
        }

        // 右键「下载按钮」打开下载历史
        rightClickOpenDownloadHistory() {
            const btn = document.getElementById("downloads-button");
            if (!btn) return;
            this._listen(btn, "click", (e) => {
                if (e.button === 2) {
                    e.preventDefault();
                    e.stopPropagation();
                    DownloadsPanel.showDownloadsHistory();
                }
            }, false);
        }

        // 右键「三道杠」右侧打开侧边栏
        rightClickOpenSideBar() {
            const btn = document.getElementById("PanelUI-menu-button");
            if (!btn) return;
            this._listen(btn, "click", (e) => {
                if (e.button === 2) {
                    e.preventDefault();
                    e.stopPropagation();
                    document.getElementById("sidebar-button")?.click();
                    Services.prefs.setBoolPref("sidebar.position_start", false);
                }
            }, false);
        }

        // 右键「地址栏书签图标」打开书签管理界面
        rightClickOpenBookmarkManager() {
            const box = document.getElementById("star-button-box");
            if (!box) return;
            this._listen(box, "click", (e) => {
                if (e.button === 2) {
                    e.preventDefault();
                    PlacesCommandHook.showPlacesOrganizer("AllBookmarks");
                }
            }, false);
        }

        // 右键「新建标签按钮」访问剪贴板内容
        rightClickNewTabButtonReadClipboard() {
            if (!location.href.startsWith("chrome://browser/content/browser.x")) return;
            this._listen(window, "click", (e) => {
                const orig = e.originalTarget;
                if (
                    e.button === 2 &&
                    orig &&
                    typeof orig.matches === "function" &&
                    (orig.matches("#tabs-newtab-button") || orig.matches("#new-tab-button"))
                ) {
                    const target = resolveClipboardTarget(readFromClipboard());
                    if (target) {
                        try {
                            switchToTabHavingURI(target, true);
                        } catch (ex) {
                            switchToTabHavingURI(
                                `https://www.google.com/search?q=${encodeURIComponent(readFromClipboard() || "")}`,
                                true
                            );
                        }
                    }
                    e.preventDefault();
                    e.stopPropagation();
                }
            }, false);
        }

        // 中键「新建标签页按钮/标签栏」恢复关闭的标签页（auxclick + click 去重）
        middleClickNewTabButtonOpenLastCloseTab() {
            const onMiddleClick = (e) => {
                if (e.button !== 1) return;
                if (e.target.localName !== "tabs" && e.target.localName !== "toolbarbutton") return;
                const now = Date.now();
                if (now - this._lastUndoCloseAt < 100) return;
                this._lastUndoCloseAt = now;
                undoCloseTab(0);
                e.preventDefault();
                e.stopPropagation();
            };
            const newTabBtn = document.getElementById("new-tab-button");
            if (newTabBtn) {
                this._listen(newTabBtn, "auxclick", onMiddleClick, false);
                this._listen(newTabBtn, "click", onMiddleClick, false);
            }
            if (gBrowser?.tabContainer) {
                this._listen(gBrowser.tabContainer, "auxclick", onMiddleClick, true);
                this._listen(gBrowser.tabContainer, "click", onMiddleClick, true);
            }
        }

        // 右键「地址栏刷新按钮」强制刷新页面（跳过缓存）
        rightClickReloadButtonSkipCache() {
            const btn = document.getElementById("reload-button");
            if (!btn) return;
            this._listen(btn, "click", (event) => {
                if (event.button === 2) {
                    event.preventDefault();
                    BrowserReloadSkipCache();
                }
            }, false);
        }
    }

    ButtonEvents.resolveClipboardTarget = resolveClipboardTarget;

    function boot() {
        window.xcButtonEvents?.destroy?.();
        window.xcButtonEvents = new ButtonEvents();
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
