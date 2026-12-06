// ==UserScript==
// @name           Tab Tool
// @version        0.3.0
// @author         xiecang
// @homepageURL    https://github.com/xiecang/firefox-config
// @include        main
// @compatibility  Firefox 152
// @note           2026-12-06 新增 tab data-url 同步以驱动按站点彩虹标签样式；修复双击关闭重复调用、BrowserUtils.whereToOpenLink 与捕获阶段拦截查看图片
// @long-description
// @description
/*
双击标签页关闭标签页
在新标签页查看图片
标签栏鼠标滚轮切换标签页
*/
// @downloadURL    https://cdn.jsdelivr.net/gh/xiecang/firefox-config@master/chrome/JS/tabTool.uc.js
// @updateURL      https://cdn.jsdelivr.net/gh/xiecang/firefox-config@master/chrome/JS/tabTool.uc.js
// ==/UserScript==

(function () {
    "use strict";

    class TabTool {
        constructor() {
            this._cleanups = [];

            this.doubleClickCloseTab();
            this.newTabViewImage();
            this.mouseScrollTab();
            this.syncTabDataUrl();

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

        // 双击标签页关闭标签页
        doubleClickCloseTab() {
            if (!gBrowser?.tabContainer) return;
            this._listen(gBrowser.tabContainer, "dblclick", (event) => {
                if (event.button === 0 && !event.ctrlKey) {
                    const tab = event.target.closest(".tabbrowser-tab");
                    if (!tab) return;
                    gBrowser.removeTab(tab, { animate: true });
                }
            }, false);
        }

        // 在新标签页查看图片（捕获阶段拦截，避免 Firefox 135+ 移除内联 oncommand 后重复触发）
        newTabViewImage() {
            if (location.href !== "chrome://browser/content/browser.xhtml") return;
            const viewImage = document.getElementById("context-viewimage");
            if (!viewImage) return;

            this._listen(viewImage, "command", (e) => {
                if (typeof gContextMenu === "undefined" || !gContextMenu) return;
                e.preventDefault();
                e.stopImmediatePropagation();

                const whereFn = window.BrowserUtils?.whereToOpenLink || window.whereToOpenLink;
                let where = typeof whereFn === "function" ? whereFn(e, false, false) : "tab";
                if (where === "current") {
                    where = "tab";
                }
                const referrerInfo = gContextMenu.contentData?.referrerInfo;
                const systemPrincipal = Services.scriptSecurityManager.getSystemPrincipal();
                const openFn = typeof openLinkIn === "function" ? openLinkIn : openTrustedLinkIn;

                if (gContextMenu.onCanvas) {
                    gContextMenu._canvasToBlobURL(gContextMenu.targetIdentifier).then((blobURL) => {
                        openFn(blobURL, where, {
                            referrerInfo,
                            triggeringPrincipal: systemPrincipal,
                            inBackground: e.button !== 0
                        });
                    }, Cu.reportError);
                } else {
                    urlSecurityCheck(
                        gContextMenu.mediaURL,
                        gContextMenu.principal,
                        Ci.nsIScriptSecurityManager.DISALLOW_SCRIPT
                    );
                    openFn(gContextMenu.mediaURL, where, {
                        referrerInfo,
                        forceAllowDataURI: true,
                        triggeringPrincipal: gContextMenu.principal,
                        csp: gContextMenu.csp,
                        inBackground: e.button !== 0
                    });
                }
            }, true);
        }

        // 标签栏鼠标滚轮切换标签页
        mouseScrollTab() {
            if (!location.href.startsWith("chrome://browser/content/browser.x")) return;
            if (!gBrowser?.tabContainer) return;
            const scrollRight = true;
            const wrap = true;
            this._listen(gBrowser.tabContainer, "wheel", (event) => {
                if (!event.deltaY) return;
                const dir = (scrollRight ? 1 : -1) * Math.sign(event.deltaY);
                setTimeout(() => {
                    gBrowser.tabContainer.advanceSelectedTab(dir, wrap);
                }, 0);
            }, true);
        }

        // 实时同步标签页 data-url 属性，供 tabbar.css 按站点配色使用
        syncTabDataUrl() {
            if (!gBrowser) return;
            const updateTabUrl = (tab, spec) => {
                if (!tab || typeof tab.setAttribute !== "function") return;
                const url = spec || gBrowser.getBrowserForTab?.(tab)?.currentURI?.spec || "";
                if (url) tab.setAttribute("data-url", url);
                else tab.removeAttribute?.("data-url");
            };

            if (Array.isArray(gBrowser.tabs)) {
                for (const tab of gBrowser.tabs) {
                    updateTabUrl(tab);
                }
            }

            if (gBrowser.tabContainer) {
                this._listen(gBrowser.tabContainer, "TabOpen", (event) => {
                    updateTabUrl(event.target);
                }, false);
            }

            if (typeof gBrowser.addTabsProgressListener === "function") {
                const progressListener = {
                    onLocationChange(aBrowser, _aWebProgress, _aRequest, aLocation) {
                        const tab = gBrowser.getTabForBrowser?.(aBrowser);
                        if (tab) {
                            updateTabUrl(tab, aLocation?.spec || aBrowser?.currentURI?.spec || "");
                        }
                    }
                };
                gBrowser.addTabsProgressListener(progressListener);
                this._cleanups.push(() => {
                    gBrowser.removeTabsProgressListener?.(progressListener);
                });
            }
        }
    }

    function boot() {
        window.xcTabTools?.destroy?.();
        window.xcTabTools = new TabTool();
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
