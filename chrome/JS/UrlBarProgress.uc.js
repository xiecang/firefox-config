// ==UserScript==
// @name           UrlBarProgress.uc.js
// @version        2026.12.14
// @author         VicDobrov, Ryan, xiecang
// @include        main
// @compatibility  Firefox 161
// @description    在地址栏背景以柔和进度条显示当前页面加载进度（支持明暗主题自适应与 about:config 自定义配色）
// @note           2026-12-14 移植自 FirefoxCustomize 并适配 Firefox 161（移除 Cu.import、适配 :popover-open 地址栏、优化明暗默认配色与 unload 清理）
// ==/UserScript==

(function () {
    "use strict";

    const STYLE_ID = "uc-urlbar-progress-style";
    const ROOT_ATTR = "urlbar-progress-root";
    const LOADING_ATTR = "urlbar-progress-loading";
    const MIN_FINISH_PROGRESS = 0.95;
    const COMPLETE_DELAY = 900;
    const HIDE_DELAY = 650;

    const INTERNAL_SCHEMES = new Set(["about", "chrome", "moz-icon", "moz-src", "resource"]);
    const COLOR_PREFS = [
        { key: "userChrome.UrlBarProgress.primaryColor", variable: "--uc-urlbar-progress-primary" },
        { key: "userChrome.UrlBarProgress.secondaryColor", variable: "--uc-urlbar-progress-secondary" }
    ];

    const CSS = `
        [${ROOT_ATTR}] {
            --uc-urlbar-progress-primary: light-dark(rgba(37, 99, 235, 0.16), rgba(96, 165, 250, 0.22));
            --uc-urlbar-progress-secondary: light-dark(rgba(56, 189, 248, 0.24), rgba(45, 212, 191, 0.28));
            background-image:
                repeating-linear-gradient(
                    -45deg,
                    transparent 0px,
                    transparent 6px,
                    light-dark(rgba(255, 255, 255, 0.22), rgba(255, 255, 255, 0.08)) 6px,
                    light-dark(rgba(255, 255, 255, 0.22), rgba(255, 255, 255, 0.08)) 12px
                ),
                linear-gradient(to right, var(--uc-urlbar-progress-primary) 0%, var(--uc-urlbar-progress-secondary) 100%);
            background-position: 0 0;
            background-repeat: repeat-x, no-repeat;
            background-size: 0% 100%;
            transition: background-size 260ms ease;
        }
        [${ROOT_ATTR}][${LOADING_ATTR}] {
            animation: uc-urlbar-progress-stripes 1.8s linear infinite;
        }
        #urlbar:is([open], :popover-open) [${ROOT_ATTR}] {
            background-image: none;
            animation: none;
        }
        @keyframes uc-urlbar-progress-stripes {
            from { background-position: 0 0; }
            to { background-position: 51px 0; }
        }
        @media (prefers-reduced-motion: reduce) {
            [${ROOT_ATTR}][${LOADING_ATTR}] { animation: none; }
        }
    `;

    function readHexColor(key) {
        try {
            const val = Services.prefs.getStringPref(key, "").trim();
            return /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(val) ? val : "";
        } catch {
            return "";
        }
    }

    function applyColorPref(target, pref) {
        const val = readHexColor(pref.key);
        if (val) target.style.setProperty(pref.variable, val);
        else target.style.removeProperty(pref.variable);
    }

    function isInternalURI(uri) {
        if (!uri) return false;
        let scheme = "";
        try {
            scheme = uri.scheme;
        } catch {
            return false;
        }
        if (scheme === "view-source") {
            try {
                return isInternalURI(Services.io.newURI(uri.spec.slice("view-source:".length)));
            } catch {
                return false;
            }
        }
        return INTERNAL_SCHEMES.has(scheme);
    }

    function getRequestURI(request) {
        if (!request) return null;
        try {
            return request.QueryInterface(Ci.nsIChannel).URI;
        } catch {
            return null;
        }
    }

    function init() {
        window.UrlBarProgress?.destroy?.();

        const urlbar = document.getElementById("urlbar");
        const urlbarBackground =
            urlbar?.querySelector("#urlbar-input-container > #urlbar-background") ||
            urlbar?.querySelector(".urlbar-input-container > .urlbar-background") ||
            document.getElementById("urlbar-background") ||
            urlbar?.querySelector(".urlbar-background");
        if (!urlbarBackground || !window.gBrowser) return;

        document.getElementById(STYLE_ID)?.remove();
        const style = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
        style.id = STYLE_ID;
        style.textContent = CSS;
        document.documentElement.appendChild(style);

        const prefObserver = {
            observe(_subject, _topic, key) {
                const pref = COLOR_PREFS.find(item => item.key === key);
                if (pref) applyColorPref(urlbarBackground, pref);
            }
        };
        for (const pref of COLOR_PREFS) {
            applyColorPref(urlbarBackground, pref);
            Services.prefs.addObserver(pref.key, prefObserver);
        }

        const timers = new Set();
        let pageProgress = 0;

        urlbarBackground.setAttribute(ROOT_ATTR, "true");

        function clearTimers() {
            for (const timer of timers) window.clearTimeout(timer);
            timers.clear();
        }

        function schedule(callback, ms) {
            const timer = window.setTimeout(() => {
                timers.delete(timer);
                callback();
            }, ms);
            timers.add(timer);
        }

        function setProgress(value) {
            const clamped = Math.max(0, Math.min(1, Number(value) || 0));
            pageProgress = clamped;
            urlbarBackground.style.backgroundSize = `${clamped * 100}% 100%`;
            if (clamped > 0) urlbarBackground.setAttribute(LOADING_ATTR, "true");
            else urlbarBackground.removeAttribute(LOADING_ATTR);
        }

        function resetProgress() {
            clearTimers();
            pageProgress = 0;
            urlbarBackground.style.backgroundSize = "0% 100%";
            urlbarBackground.removeAttribute(LOADING_ATTR);
        }

        function shouldShowProgress(browser, request) {
            if (browser !== gBrowser.selectedBrowser) return false;
            return !isInternalURI(getRequestURI(request)) && !isInternalURI(browser.currentURI);
        }

        const listener = {
            onChangeTab() {
                resetProgress();
            },

            onProgressChange(browser, _webProgress, request, _curSelf, _maxSelf, curTotal, maxTotal) {
                if (!shouldShowProgress(browser, request) || maxTotal <= 0 || curTotal < 0) return;
                const progress = Math.max(pageProgress, curTotal / maxTotal);
                setProgress(progress);
                if (progress > 0.9) {
                    schedule(() => {
                        if (pageProgress > MIN_FINISH_PROGRESS) setProgress(1);
                    }, COMPLETE_DELAY);
                }
            },

            onStateChange(browser, _webProgress, request, stateFlags) {
                if (browser !== gBrowser.selectedBrowser) return;
                const wpl = Ci.nsIWebProgressListener;
                if ((stateFlags & wpl.STATE_START) && (stateFlags & wpl.STATE_IS_NETWORK)) {
                    if (!shouldShowProgress(browser, request)) {
                        resetProgress();
                        return;
                    }
                    clearTimers();
                    setProgress(0.08);
                    return;
                }
                if ((stateFlags & wpl.STATE_STOP) && (stateFlags & wpl.STATE_IS_NETWORK)) {
                    if (!shouldShowProgress(browser, request)) {
                        resetProgress();
                        return;
                    }
                    setProgress(1);
                    schedule(resetProgress, HIDE_DELAY);
                }
            }
        };

        gBrowser.tabContainer.addEventListener("TabSelect", listener.onChangeTab);
        gBrowser.addTabsProgressListener(listener);
        resetProgress();

        const api = {
            destroy() {
                clearTimers();
                try { gBrowser.tabContainer.removeEventListener("TabSelect", listener.onChangeTab); } catch {}
                try { gBrowser.removeTabsProgressListener(listener); } catch {}
                for (const pref of COLOR_PREFS) {
                    try { Services.prefs.removeObserver(pref.key, prefObserver); } catch {}
                    urlbarBackground.style.removeProperty(pref.variable);
                }
                urlbarBackground.style.removeProperty("background-size");
                urlbarBackground.removeAttribute(LOADING_ATTR);
                urlbarBackground.removeAttribute(ROOT_ATTR);
                style.remove();
                if (window.UrlBarProgress === api) delete window.UrlBarProgress;
            }
        };
        window.UrlBarProgress = api;
        window.addEventListener("unload", () => api.destroy(), { once: true });
    }

    if (window.gBrowserInit?.delayedStartupFinished) {
        init();
    } else {
        const observer = (subject, topic) => {
            if (topic === "browser-delayed-startup-finished" && subject === window) {
                Services.obs.removeObserver(observer, topic);
                init();
            }
        };
        Services.obs.addObserver(observer, "browser-delayed-startup-finished");
    }
})();
