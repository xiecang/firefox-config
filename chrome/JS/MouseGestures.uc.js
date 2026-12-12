// ==UserScript==
// @name                 Mousegestures.uc.js
// @namespace            Mousegestures@gmail.com
// @description          自定义鼠标手势
// @author               紫云飞&黒仪大螃蟹 / xiecang
// @homepageURL          https://github.com/xiecang/firefox-config
// @include              chrome://browser/content/browser.xhtml
// @compatibility        Firefox 161
// @version              2026.12.12
// @charset              UTF-8
// @note                 2026-12-12 移除常驻 mousemove 重复监听（改为右键按下按需绑定）、按视口尺寸创建轨迹画布降显存、清理已下线 Pocket 手势
// @note                 2026-12-06 修复重复关闭右侧标签、改用 wheel 事件与 SidebarController、修正 unload 清理与配置文件路径、移除废弃 -moz-box CSS
// ==/UserScript==

(function () {
    "use strict";

    function getSidebarController() {
        return window.SidebarController || window.SidebarUI || null;
    }

    function createMouseGestures() {
        const EVENT_TYPES = ["mousedown", "mouseup", "contextmenu", "wheel"];

        const ucjsMouseGestures = {
            lastX: 0,
            lastY: 0,
            directionChain: "",
            isMouseDownL: false,
            isMouseDownR: false,
            hideFireContext: false,
            shouldFireContext: false,
            xdTrailArea: null,
            xdTrailAreaContext: null,
            _statusTimer: null,
            _onUnload: null,

            GESTURES: {
                "L": { name: "后退", cmd: () => gBrowser.webNavigation.canGoBack && gBrowser.webNavigation.goBack() },
                "R": { name: "前进", cmd: () => gBrowser.webNavigation.canGoForward && gBrowser.webNavigation.goForward() },

                "U": { name: "向上滚动", cmd: () => goDoCommand("cmd_scrollPageUp") },
                "D": { name: "向下滚动", cmd: () => goDoCommand("cmd_scrollPageDown") },

                "UD": { name: "刷新", cmd: () => document.getElementById("Browser:Reload")?.doCommand() },
                "DU": { name: "强制刷新", cmd: () => document.getElementById("Browser:ReloadSkipCache")?.doCommand() },

                "RL": { name: "打开新标签", cmd: () => BrowserOpenTab() },
                "LR": {
                    name: "恢复关闭标签",
                    cmd: () => {
                        try {
                            document.getElementById("History:UndoCloseTab").doCommand();
                        } catch (ex) {
                            if ("undoRemoveTab" in gBrowser) gBrowser.undoRemoveTab();
                            else throw new Error("Session Restore feature is disabled.");
                        }
                    }
                },

                "UL": { name: "激活左边的标签页", cmd: () => gBrowser.tabContainer.advanceSelectedTab(-1, true) },
                "UR": { name: "激活右边的标签页", cmd: () => gBrowser.tabContainer.advanceSelectedTab(1, true) },

                "W+": { name: "激活右边的标签页", cmd: () => gBrowser.tabContainer.advanceSelectedTab(1, true) },
                "W-": { name: "激活左边的标签页", cmd: () => gBrowser.tabContainer.advanceSelectedTab(-1, true) },

                "DL": { name: "添加书签", cmd: () => document.getElementById("Browser:AddBookmarkAs")?.doCommand() },
                "DR": {
                    name: "关闭标签页",
                    cmd: () => {
                        if (gBrowser.selectedTab.getAttribute("pinned") !== "true") {
                            gBrowser.removeCurrentTab();
                        }
                    }
                },

                "RU": { name: "转到页首", cmd: () => goDoCommand("cmd_scrollTop") },
                "RD": { name: "转到页尾", cmd: () => goDoCommand("cmd_scrollBottom") },

                "LU": { name: "查看页面信息", cmd: () => BrowserPageInfo() },
                "LD": { name: "侧边栏打开历史记录", cmd: () => getSidebarController()?.toggle("viewHistorySidebar") },

                "LDR": {
                    name: "切换书签工具栏",
                    cmd: () => {
                        const bar = document.getElementById("PersonalToolbar");
                        if (bar) setToolbarVisibility(bar, bar.collapsed);
                    }
                },

                "RLRL": { name: "重启浏览器", cmd: () => Services.startup.quit(Services.startup.eRestart | Services.startup.eAttemptQuit) },
                "LRLR": { name: "重启浏览器", cmd: () => Services.startup.quit(Services.startup.eRestart | Services.startup.eAttemptQuit) },

                "LDL": {
                    name: "关闭左侧标签页",
                    cmd: () => {
                        for (let i = gBrowser.selectedTab._tPos - 1; i >= 0; i--) {
                            if (!gBrowser.tabs[i].pinned) {
                                gBrowser.removeTab(gBrowser.tabs[i], { animate: true });
                            }
                        }
                    }
                },
                "RDR": { name: "关闭右侧标签页", cmd: () => gBrowser.removeTabsToTheEndFrom(gBrowser.selectedTab) },
                "RDLRDL": { name: "关闭其他标签页", cmd: () => gBrowser.removeAllTabsBut(gBrowser.selectedTab) },

                "LDRUL": {
                    name: "打开鼠标手势设置文件",
                    cmd: () => {
                        const { FileUtils } = ChromeUtils.importESModule("resource://gre/modules/FileUtils.sys.mjs");
                        FileUtils.getFile("UChrm", ["JS", "MouseGestures.uc.js"]).launch();
                    }
                }
            },

            init() {
                if (!gBrowser?.tabpanels) return;
                EVENT_TYPES.forEach((type) => {
                    gBrowser.tabpanels.addEventListener(type, this, true);
                });
                this._onUnload = () => this.destroy();
                window.addEventListener("unload", this._onUnload, { once: true });
            },

            _detachMoveListener() {
                (gBrowser?.mPanelContainer || gBrowser?.tabpanels)?.removeEventListener("mousemove", this, false);
            },

            destroy() {
                if (this._statusTimer) {
                    clearTimeout(this._statusTimer);
                    this._statusTimer = null;
                }
                if (this.xdTrailArea?.parentNode) {
                    this.xdTrailArea.parentNode.removeChild(this.xdTrailArea);
                }
                this.xdTrailArea = null;
                this.xdTrailAreaContext = null;
                if (gBrowser?.tabpanels) {
                    EVENT_TYPES.forEach((type) => {
                        gBrowser.tabpanels.removeEventListener(type, this, true);
                    });
                }
                this._detachMoveListener();
                if (this._onUnload) {
                    window.removeEventListener("unload", this._onUnload);
                    this._onUnload = null;
                }
            },

            handleEvent(event) {
                switch (event.type) {
                    case "mousedown":
                        if (event.button === 2) {
                            (gBrowser.mPanelContainer || gBrowser.tabpanels).addEventListener("mousemove", this, false);
                            this.isMouseDownR = true;
                            this.hideFireContext = false;
                            [this.lastX, this.lastY, this.directionChain] = [event.screenX, event.screenY, ""];
                        }
                        if (event.button === 0) {
                            this.isMouseDownR = false;
                            this.stopGesture();
                        }
                        break;

                    case "mousemove":
                        if (this.isMouseDownR) {
                            const subX = event.screenX - this.lastX;
                            const subY = event.screenY - this.lastY;
                            const distX = Math.abs(subX);
                            const distY = Math.abs(subY);
                            if (distX < 10 && distY < 10) return;

                            const direction = distX > distY
                                ? (subX < 0 ? "L" : "R")
                                : (subY < 0 ? "U" : "D");

                            if (!this.xdTrailArea) {
                                this.xdTrailArea = document.createXULElement("hbox");
                                const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
                                const width = gBrowser.selectedBrowser.clientWidth || window.innerWidth || window.screen.width;
                                const height = gBrowser.selectedBrowser.clientHeight || window.innerHeight || window.screen.height;
                                canvas.setAttribute("width", width);
                                canvas.setAttribute("height", height);
                                this.xdTrailAreaContext = canvas.getContext("2d");
                                this.xdTrailArea.style.cssText =
                                    "-moz-user-focus: none !important; user-select: none !important; box-sizing: border-box !important; pointer-events: none !important; margin: 0 !important; padding: 0 !important; width: 100% !important; height: 100% !important; border: none !important; box-shadow: none !important; overflow: hidden !important; background: none !important; opacity: 1 !important; position: fixed !important; z-index: 2147483647 !important; display: block !important;";
                                this.xdTrailArea.appendChild(canvas);
                                gBrowser.selectedBrowser.parentNode.insertBefore(
                                    this.xdTrailArea,
                                    gBrowser.selectedBrowser.nextSibling
                                );
                            }
                            if (this.xdTrailAreaContext) {
                                this.hideFireContext = true;
                                this.xdTrailAreaContext.strokeStyle = "#0065ff";
                                this.xdTrailAreaContext.lineJoin = "round";
                                this.xdTrailAreaContext.lineCap = "round";
                                this.xdTrailAreaContext.lineWidth = 2;
                                this.xdTrailAreaContext.beginPath();
                                this.xdTrailAreaContext.moveTo(
                                    this.lastX - gBrowser.selectedBrowser.screenX,
                                    this.lastY - gBrowser.selectedBrowser.screenY
                                );
                                this.xdTrailAreaContext.lineTo(
                                    event.screenX - gBrowser.selectedBrowser.screenX,
                                    event.screenY - gBrowser.selectedBrowser.screenY
                                );
                                this.xdTrailAreaContext.closePath();
                                this.xdTrailAreaContext.stroke();
                                this.lastX = event.screenX;
                                this.lastY = event.screenY;
                            }
                            if (direction !== this.directionChain.charAt(this.directionChain.length - 1)) {
                                this.directionChain += direction;
                                if (typeof StatusPanel !== "undefined") {
                                    StatusPanel._label = this.GESTURES[this.directionChain]
                                        ? `手势: ${this.directionChain} ${this.GESTURES[this.directionChain].name}`
                                        : `未知手势: ${this.directionChain}`;
                                }
                            }
                        }
                        break;

                    case "mouseup":
                        if (this.isMouseDownR && event.button === 2) {
                            (gBrowser.mPanelContainer || gBrowser.tabpanels).removeEventListener("mousemove", this, false);
                            if (this.directionChain) this.shouldFireContext = false;
                            this.isMouseDownR = false;
                            if (this.directionChain) this.stopGesture();
                        }
                        break;

                    case "contextmenu":
                        if (this.isMouseDownR || this.hideFireContext) {
                            this.shouldFireContext = true;
                            this.hideFireContext = false;
                            event.preventDefault();
                            event.stopPropagation();
                        }
                        break;

                    case "wheel":
                        if (this.isMouseDownR && event.deltaY !== 0) {
                            this.shouldFireContext = false;
                            this.hideFireContext = true;
                            this.directionChain = "W" + (event.deltaY > 0 ? "+" : "-");
                            event.preventDefault();
                            this.stopGesture();
                        }
                        break;
                }
            },

            stopGesture() {
                this._detachMoveListener();
                if (this.GESTURES[this.directionChain]) {
                    this.GESTURES[this.directionChain].cmd();
                }
                if (this.xdTrailArea?.parentNode) {
                    this.xdTrailArea.parentNode.removeChild(this.xdTrailArea);
                }
                this.xdTrailArea = null;
                this.xdTrailAreaContext = null;
                this.directionChain = "";
                if (this._statusTimer) clearTimeout(this._statusTimer);
                this._statusTimer = setTimeout(() => {
                    if (typeof StatusPanel !== "undefined") StatusPanel._label = "";
                }, 2000);
                this.hideFireContext = true;
            }
        };

        return ucjsMouseGestures;
    }

    function boot() {
        window.ucjsMouseGestures?.destroy?.();
        const instance = createMouseGestures();
        instance.init();
        window.ucjsMouseGestures = instance;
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
