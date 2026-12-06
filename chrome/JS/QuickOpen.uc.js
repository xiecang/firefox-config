// ==UserScript==
// @name           QuickOpen.uc.js
// @description    QuickOpen 快速打开指定选项
// @author         Runningcheese
// @namespace      https://www.runningcheese.com
// @include        main
// @license        MIT License
// @compatibility  Firefox 90+
// @charset        UTF-8
// @version        2026.03.26
// @version        2025.09.28
// @version        2025.09.14
// @version        2022.05.25
// @version        2020.05.11
// @homepage       https://www.runningcheese.com/firefox
// ==/UserScript==

(function () {
    'use strict';

    // ==========================================
    // 1. 核心工具函数 (Core Utilities)
    // ==========================================

    const getChromeIconPath = (iconName) => {
        try {
            const file = Services.dirsvc.get('UChrm', Ci.nsIFile);
            file.append('icons');
            file.append(iconName);
            if (file.exists()) {
                return Services.io.newFileURI(file).spec;
            }
        } catch (e) {
            console.error(e);
        }
        return '';
    };

    const launchApp = (path) => {
        try {
            const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
            file.initWithPath(path);
            if (file.exists()) {
                file.launch();
            } else {
                console.warn(`App not found: ${path}`);
            }
        } catch (e) {
            console.error(`Failed to launch: ${path}`, e);
        }
    };

    const openFolder = (dirSvcKey, subPaths = []) => {
        try {
            const file = Services.dirsvc.get(dirSvcKey, Ci.nsIFile);
            for (const p of subPaths) {
                file.append(p);
            }
            if (file.exists()) {
                file.launch();
            } else {
                console.warn(`Path not found: ${file.path}`);
            }
        } catch (e) {
            console.error(`Failed to open folder/file: ${dirSvcKey}`, e);
        }
    };

    const revealPath = (dirSvcKey, subPaths = []) => {
        try {
            const file = Services.dirsvc.get(dirSvcKey, Ci.nsIFile);
            for (const p of subPaths) {
                file.append(p);
            }
            if (file.exists()) {
                file.reveal();
            }
        } catch (e) {
            console.error(`Failed to reveal: ${dirSvcKey}`, e);
        }
    };

    const takeFirefoxScreenshot = () => {
        if (globalThis.ScreenshotsUtils) {
            globalThis.ScreenshotsUtils.notify(window, "shortcut");
        } else {
            try {
                const { ScreenshotsUtils } = ChromeUtils.importESModule("resource:///modules/ScreenshotsUtils.sys.mjs");
                ScreenshotsUtils.notify(window, "shortcut");
            } catch(e) {
                try {
                    const { ScreenshotsUtils } = ChromeUtils.import("resource:///modules/ScreenshotsUtils.jsm");
                    ScreenshotsUtils.notify(window, "shortcut");
                } catch(err) {
                    console.error("Failed to load ScreenshotsUtils", err);
                }
            }
        }
    };

    const createElement = (doc, tag, attrs = {}, children = []) => {
        const el = doc.createElement(tag);
        for (const [k, v] of Object.entries(attrs)) {
            if (k === 'className') {
                el.className = v;
            } else if (k === 'text') {
                el.textContent = v;
            } else if (k.startsWith('on') && typeof v === 'function') {
                el.addEventListener(k.substring(2), v);
            } else if (v !== undefined && v !== null) {
                el.setAttribute(k, v);
            }
        }
        for (const child of children) {
            if (child) el.appendChild(child);
        }
        return el;
    };

    // ==========================================
    // 2. 标签页高级设置 (Advanced Tab Settings)
    // ==========================================
    const SETTINGS = [
        ['sidebar.revamp', '新版侧边栏'],
        ['browser.urlbar.scotchBonnet.enableOverride', '新版搜索引擎'],
        ['separator', ''],
        ['userChromeJS.enableRightClickCloseTab', '右键关闭标签页'],
        ['browser.tabs.closeTabByDblclick', '双击关闭标签页'],
        ['userChromeJS.enableTabScroll', '滚轮切换标签页'],
        ['userChromeJS.enableTabHover', '悬停切换标签页'],
        ['browser.tabs.hoverPreview.enabled', '标签页悬停预览'],
        ['separator', ''],
        ['browser.urlbar.openintab', '地址栏在新标签页打开'],
        ['browser.tabs.loadBookmarksInTabs', '书签栏在新标签页打开'],
        ['browser.search.openintab', '搜索框在新标签页打开'],
        ['userChromeJS.historyInTab', '历史栏在新标签页打开'],
        ['userChromeJS.viewImageInNewTab', '新标签页前台查看图片'],
        ['separator', ''],
        ['userChromeJS.selectLeftTabOnClose', '关闭标签页后选择左侧标签页'],
        ['browser.tabs.insertAfterCurrent', '当前标签页右侧打开新标签页']
    ];

    const cleanupFunctions = new Set();
    const prefCache = new Map();
    const prefObservers = new Map();
    let styleEl = null;
    let dialogEl = null;

    const domCache = {};
    const getDomCache = (key, fetcher) => {
        if (!domCache[key]) {
            domCache[key] = fetcher();
        }
        return domCache[key];
    };

    const getPref = (k, d = false) => {
        if (prefCache.has(k)) {
            return prefCache.get(k);
        }
        try {
            let value;
            const prefType = Services.prefs.getPrefType(k);
            if (prefType === Services.prefs.PREF_BOOL) {
                value = Services.prefs.getBoolPref(k, d);
            } else if (prefType === Services.prefs.PREF_STRING) {
                value = Services.prefs.getCharPref(k, d);
            } else {
                value = d;
            }
            prefCache.set(k, value);
            return value;
        } catch (e) {
            return d;
        }
    };

    const setPref = (k, v) => {
        try {
            if (typeof v === 'boolean') Services.prefs.setBoolPref(k, v);
            else if (typeof v === 'string') Services.prefs.setCharPref(k, v);
            prefCache.set(k, v);
        } catch (e) {
            console.error(`Failed to set preference ${k}:`, e);
        }
    };

    // --- 特性实现函数 ---
    function handleTabContainerRightClick(e) {
        if (e.button !== 2 || e.ctrlKey) return;
        const tab = e.target.closest('.tabbrowser-tab');
        if (getPref('userChromeJS.enableRightClickCloseTab') && tab) {
            e.preventDefault();
            e.stopPropagation();
            gBrowser[tab.multiselected ? 'removeMultiSelectedTabs' : 'removeTab'](tab, { animate: true, triggeringEvent: e });
        }
    }

    function setupRightClickHandler() {
        const container = getDomCache('tabContainer', () => gBrowser?.tabContainer);
        if (!container) return;
        const enabled = getPref('userChromeJS.enableRightClickCloseTab');
        container.removeEventListener('contextmenu', handleTabContainerRightClick, true);
        if (enabled) {
            container.addEventListener('contextmenu', handleTabContainerRightClick, true);
            cleanupFunctions.add(() => container.removeEventListener('contextmenu', handleTabContainerRightClick, true));
        }
    }

    function setupHistoryInTab() {
        if (getPref('userChromeJS.historyInTab')) {
            if (location != AppConstants.BROWSER_CHROME_URL) return;

            PlacesUIUtils.openNodeWithEvent = function PUIU_openNodeWithEvent(aNode, aEvent) {
                let window = aEvent.target.ownerGlobal;
                let browserWindow = (window && window.document.documentElement.getAttribute('windowtype') == 'navigator:browser')
                    ? window : BrowserWindowTracker.getTopWindow();
                let where = window.BrowserUtils.whereToOpenLink(aEvent, false, true);
                if (this.loadBookmarksInTabs) {
                    if (where == 'current' && !aNode.uri.startsWith('javascript:')) {
                        where = 'tab';
                    }
                    if (where == 'tab' && browserWindow.gBrowser.selectedTab.isEmpty) {
                        where = 'current';
                    }
                }
                this._openNodeIn(aNode, where, window);
            };

            let onPopupshowing = function () {
                let historyMenu = document.getElementById('history-menu');
                if (!historyMenu._placesView) {
                    new HistoryMenu(event);
                    historyMenu._placesView._onCommand = function HM__onCommand(aEvent) {
                        let placesNode = aEvent.target._placesNode;
                        if (placesNode) {
                            PlacesUIUtils.openNodeWithEvent(placesNode, aEvent);
                        }
                    };
                }
            };

            let historyPopup = document.getElementById('goPopup');
            if (historyPopup) {
                historyPopup.setAttribute('onpopupshowing', '(' + onPopupshowing.toString() + ')()');
            }
        }
    }

    let hoverTimeout;
    function handleTabHover(e) {
        const tab = e.target.closest('.tabbrowser-tab');
        if (!tab) return;
        hoverTimeout = setTimeout(() => gBrowser.selectedTab = tab, 150);
    }

    function handleTabHoverOut() {
        clearTimeout(hoverTimeout);
    }

    function setupTabHover() {
        const container = getDomCache('tabContainer', () => gBrowser?.tabContainer);
        if (!container) return;
        container.removeEventListener('mouseover', handleTabHover, false);
        container.removeEventListener('mouseout', handleTabHoverOut, false);

        if (getPref('userChromeJS.enableTabHover')) {
            container.addEventListener('mouseover', handleTabHover, false);
            container.addEventListener('mouseout', handleTabHoverOut, false);
            cleanupFunctions.add(() => {
                container.removeEventListener('mouseover', handleTabHover, false);
                container.removeEventListener('mouseout', handleTabHoverOut, false);
            });
        }
    }

    function handleTabScroll(event) {
        if (!location.href.startsWith('chrome://browser/content/browser.x')) return;
        const scrollRight = true;
        const wrap = true;
        let dir = (scrollRight ? 1 : -1) * Math.sign(event.deltaY);
        setTimeout(function() {
            gBrowser.tabContainer.advanceSelectedTab(dir, wrap);
        }, 0);
    }

    function setupTabScroll() {
        const container = getDomCache('tabContainer', () => gBrowser?.tabContainer);
        if (!container) return;
        container.removeEventListener('wheel', handleTabScroll, true);

        if (getPref('userChromeJS.enableTabScroll')) {
            container.addEventListener('wheel', handleTabScroll, true);
            cleanupFunctions.add(() => container.removeEventListener('wheel', handleTabScroll, true));
        }
    }

    function handleTabClose(event) {
        var tab = event.target;
        gBrowser.selectedTab = tab;
        if (gBrowser.selectedTab._tPos != 0) {
            gBrowser.tabContainer.advanceSelectedTab(-1, true);
        }
    }

    function setupSelectLeftTabOnClose() {
        const container = getDomCache('tabContainer', () => gBrowser?.tabContainer);
        if (!container) return;
        container.removeEventListener('TabClose', handleTabClose, false);

        if (getPref('userChromeJS.selectLeftTabOnClose')) {
            container.addEventListener('TabClose', handleTabClose, false);
            cleanupFunctions.add(() => container.removeEventListener('TabClose', handleTabClose, false));
        }
    }

    function viewImageCommandHandler(e) {
        e.stopPropagation();
        e.preventDefault();

        let where = "tab";
        let referrerInfo = gContextMenu.contentData.referrerInfo;
        let systemPrincipal = Services.scriptSecurityManager.getSystemPrincipal();

        if (gContextMenu.onCanvas) {
            gContextMenu._canvasToBlobURL(gContextMenu.targetIdentifier).then(function (blobURL) {
                openLinkIn(blobURL, where, {
                    referrerInfo,
                    triggeringPrincipal: systemPrincipal,
                    inBackground: false
                });
            }, console.error);
        } else {
            urlSecurityCheck(
                gContextMenu.mediaURL,
                gContextMenu.principal,
                Ci.nsIScriptSecurityManager.DISALLOW_SCRIPT
            );

            openLinkIn(gContextMenu.mediaURL, where, {
                referrerInfo,
                forceAllowDataURI: true,
                triggeringPrincipal: gContextMenu.principal,
                csp: gContextMenu.csp,
                inBackground: false
            });
        }
    }

    function setupViewImageInNewTab() {
        setTimeout(function() {
            const viewImage = document.getElementById('context-viewimage');
            if (!viewImage) return;

            viewImage.removeEventListener('command', viewImageCommandHandler);

            if (getPref('userChromeJS.viewImageInNewTab')) {
                viewImage.removeAttribute('oncommand');
                viewImage.addEventListener('command', viewImageCommandHandler);
                cleanupFunctions.add(() => viewImage.removeEventListener('command', viewImageCommandHandler));
            } else {
                viewImage.setAttribute('oncommand', 'gContextMenu.viewMedia(event);');
            }
        }, 1000);
    }

    const PREF_HANDLERS = {
        'userChromeJS.enableRightClickCloseTab': setupRightClickHandler,
        'userChromeJS.historyInTab': setupHistoryInTab,
        'userChromeJS.enableTabHover': setupTabHover,
        'userChromeJS.enableTabScroll': setupTabScroll,
        'userChromeJS.selectLeftTabOnClose': setupSelectLeftTabOnClose,
        'userChromeJS.viewImageInNewTab': setupViewImageInNewTab
    };

    const baseCSS = `
    #adv-settings-dialog {
      position: fixed; top: 20%; left: 50%; transform: translate(-50%, 0);
      background: #fff; border: none; border-radius: 8px; padding: 4px;
      width: 250px; box-shadow: 0 4px 12px rgba(0,0,0,0.25); z-index: 999999;
      cursor: move; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 14px; line-height: 14px; margin: 0;
    }
    #adv-settings-dialog::backdrop { background: color-mix(in srgb, currentColor 10%, transparent); }
    .adv-settings-form { display: flex; flex-direction: column; gap: 2px; }
    .setting-item { 
      cursor: pointer; padding: 0px 10px; height: 32px; transition: all 0.2s ease;
      border-radius: 6px; font-size: 14px; color: #333; display: flex; align-items: center; gap: 8px;
    }
    .setting-item:hover { background-color: #dadada; }
    .setting-item.title-item {
      display: flex; justify-content: space-between; align-items: center;
      padding: 4px 10px; font-size: 14px; color: #333; border-bottom: 1px solid #eee;
      margin-bottom: 2px; cursor: default;
    }
    .setting-item.title-item:hover { background-color: transparent; }
    .setting-label { flex: 1; cursor: pointer; }
    .close-btn {
      cursor: pointer; color: #999; width: 20px; height: 20px;
      display: flex; align-items: center; justify-content: center;
      border-radius: 50%; transition: all 0.2s ease;
    }
    .close-btn:hover { background-color: #dadada; }
    input[type="checkbox"] { margin: 0; }
    .setting-separator { border: none; border-top: 1px solid #eee; margin: 4px 10px; height: 0; }
  `;

    function applyStyleToWindow(doc) {
        let windowStyleEl = doc.getElementById('adv-settings-style');
        if (!windowStyleEl) {
            windowStyleEl = doc.createElement('style');
            windowStyleEl.id = 'adv-settings-style';
            doc.head.appendChild(windowStyleEl);
            cleanupFunctions.add(() => windowStyleEl?.remove());
        }
        windowStyleEl.textContent = baseCSS;
    }

    function createAndShowDialog() {
        const currentWindow = Services.wm.getMostRecentWindow("navigator:browser");
        const currentDocument = currentWindow ? currentWindow.document : document;

        if (!dialogEl || !dialogEl.parentNode) {
            dialogEl = currentDocument.createElement('div');
            dialogEl.id = 'adv-settings-dialog';
            cleanupFunctions.add(() => dialogEl?.remove());

            let isDragging = false, startX = 0, startY = 0, offsetX = 0, offsetY = 0;

            dialogEl.onmousedown = (e) => {
                if (e.target.classList.contains('close-btn') || e.target.type === 'checkbox') return;
                isDragging = true;
                startX = e.clientX; startY = e.clientY;
                offsetX = dialogEl.offsetLeft; offsetY = dialogEl.offsetTop;
                dialogEl.style.transform = 'translateX(-50%)';
            };

            currentDocument.onmousemove = (e) => {
                if (!isDragging) return;
                dialogEl.style.left = (offsetX + (e.clientX - startX)) + 'px';
                dialogEl.style.top = (offsetY + (e.clientY - startY)) + 'px';
            };

            currentDocument.onmouseup = () => { isDragging = false; };

            let lastEscTime = 0;
            const escHandler = (evt) => {
                if (evt.key === 'Escape') {
                    const now = Date.now();
                    if (now - lastEscTime <= 300) {
                        dialogEl.remove();
                        dialogEl = null;
                        currentDocument.removeEventListener('keydown', escHandler);
                    }
                    lastEscTime = now;
                }
            };
            currentDocument.addEventListener('keydown', escHandler);

            const form = currentDocument.createElement('div');
            form.className = 'adv-settings-form';

            const titleDiv = currentDocument.createElement('div');
            titleDiv.className = 'setting-item title-item';
            titleDiv.innerHTML = '▼ 标签页设置';

            const closeBtn = currentDocument.createElement('span');
            closeBtn.className = 'close-btn';
            closeBtn.textContent = '✕';
            closeBtn.onclick = () => {
                dialogEl.remove();
                dialogEl = null;
                currentDocument.removeEventListener('keydown', escHandler);
            };

            titleDiv.appendChild(closeBtn);
            form.appendChild(titleDiv);

            SETTINGS.forEach(([pref, label]) => {
                if (pref === 'separator') {
                    const separator = currentDocument.createElement('hr');
                    separator.className = 'setting-separator';
                    form.appendChild(separator);
                    return;
                }

                const div = currentDocument.createElement('div');
                div.className = 'setting-item';

                const checkbox = currentDocument.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.id = `pref-${pref}`;

                const labelEl = currentDocument.createElement('label');
                labelEl.htmlFor = checkbox.id;
                labelEl.className = 'setting-label';
                labelEl.textContent = label;

                checkbox.addEventListener('change', (e) => setPref(pref, e.target.checked));

                div.append(checkbox, labelEl);
                form.appendChild(div);
            });

            dialogEl.appendChild(form);
            currentDocument.body.appendChild(dialogEl);
        }

        applyStyleToWindow(currentDocument);

        dialogEl.querySelectorAll('input[type="checkbox"]').forEach(cb => {
            const pref = cb.id.replace('pref-', '');
            cb.checked = getPref(pref);
        });

        dialogEl.style.display = 'block';
    }

    function cleanupSettings() {
        for (const [pref, observer] of prefObservers) {
            try { Services.prefs.removeObserver(pref, observer); } catch (e) { console.error(e); }
        }
        prefObservers.clear();
        cleanupFunctions.forEach(fn => { try { fn(); } catch (e) {} });
        cleanupFunctions.clear();
    }

    function initSettings() {
        for (const [pref, handler] of Object.entries(PREF_HANDLERS)) {
            try {
                const observer = () => {
                    prefCache.delete(pref);
                    handler();
                };
                Services.prefs.addObserver(pref, observer);
                prefObservers.set(pref, observer);
                handler();
            } catch (e) {
                console.error(`Failed to initialize pref ${pref}`, e);
            }
        }
        window.addEventListener('unload', cleanupSettings, { once: true });
    }

    initSettings();

    // ==========================================
    // 3. UI 按钮及菜单 (Toolbar Button & Menu)
    // ==========================================

    const MENU_MODEL = [
        {
            type: 'item',
            label: '我的电脑',
            icon: getChromeIconPath('apple.svg'),
            action: () => openFolder('DfltDwnld')
        },
        { type: 'separator' },
        {
            type: 'group',
            label: '截图',
            icon: getChromeIconPath('camera2.svg'),
            action: () => takeFirefoxScreenshot(),
            children: [
                {
                    label: '高级截图',
                    icon: getChromeIconPath('caputure.svg'),
                    action: () => launchApp("/System/Applications/Utilities/Screenshot.app")
                },
                {
                    label: '隐藏火狐截图',
                    icon: getChromeIconPath('moniter.svg'),
                    action: () => {
                        window.minimize();
                        launchApp("/System/Applications/Utilities/Screenshot.app");
                    }
                },
                { type: 'separator' },
                {
                    label: '颜色拾取工具',
                    icon: getChromeIconPath('picker.svg'),
                    action: () => launchApp("/System/Applications/Utilities/Digital Color Meter.app")
                },
                {
                    label: '录制动态图片',
                    icon: getChromeIconPath('video.svg'),
                    action: () => launchApp("/Applications/GIF Brewery 3.app")
                },
                {
                    label: '完整截图工具',
                    icon: getChromeIconPath('cut.svg'),
                    action: () => launchApp("/Applications/iShot.app")
                },
                { type: 'separator' },
                {
                    label: '打开系统画图',
                    icon: getChromeIconPath('paintcan.svg'),
                    action: () => launchApp("/System/Applications/Stickies.app")
                }
            ]
        },
        {
            type: 'group',
            label: '高级设置',
            icon: getChromeIconPath('setting.svg'),
            action: () => gBrowser.addTrustedTab("about:config", { triggeringPrincipal: gBrowser.contentPrincipal, inBackground: false }),
            children: [
                {
                    label: 'about:config',
                    icon: 'chrome://browser/skin/permissions.svg',
                    title: 'about:config',
                    action: () => gBrowser.addTrustedTab("about:config", { triggeringPrincipal: gBrowser.contentPrincipal, inBackground: false })
                },
                {
                    label: '排障信息',
                    icon: 'chrome://browser/skin/permissions.svg',
                    title: 'about:support',
                    action: () => gBrowser.addTrustedTab("about:support", { triggeringPrincipal: gBrowser.contentPrincipal, inBackground: false })
                },{
                    label: '所有选项',
                    icon: 'chrome://browser/skin/permissions.svg',
                    title: 'about:about',
                    action: () => gBrowser.addTrustedTab("about:about", { triggeringPrincipal: gBrowser.contentPrincipal, inBackground: false })
                },
                { type: 'separator' },
                {
                    label: '快捷键',
                    icon: getChromeIconPath('edit2.svg'),
                    title: 'keychanger.js\n左键：编辑配置\n右键：重载配置',
                    action: () => openFolder('UChrm', ['SubScript', '_keychanger.js']),
                    onRightClick: () => {
                        if (typeof KeyChanger !== 'undefined') KeyChanger.makeKeyset(true);
                    }
                },
                {
                    label: '鼠标手势',
                    icon: getChromeIconPath('edit2.svg'),
                    title: 'MouseGestures.uc.js\n左键：编辑配置',
                    action: () => openFolder('UChrm', ['SubScript', 'MouseGestures.uc.js'])
                },
                {
                    label: '新标签页',
                    icon: getChromeIconPath('edit2.svg'),
                    title: 'newtab.css\n左键：编辑配置',
                    action: () => {
                        openFolder('UChrm', ['css', 'newtab.css']);
                        openFolder('UChrm', ['newtab']);
                    }
                },
                { type: 'separator' },
                {
                    label: '使用手册',
                    icon: 'chrome://global/skin/icons/lightbulb.svg',
                    title: '查看浏览器使用手册',
                    action: () => gBrowser.addTrustedTab("https://www.runningcheese.com/firefox-usage", { triggeringPrincipal: gBrowser.contentPrincipal, inBackground: false })
                },
                {
                    label: '查看更新',
                    icon: 'chrome://global/skin/icons/highlights.svg',
                    title: '查看浏览器更新',
                    action: () => gBrowser.addTrustedTab("https://www.runningcheese.com/firefox", { triggeringPrincipal: gBrowser.contentPrincipal, inBackground: false })
                }
            ]
        },
        {
            type: 'item',
            label: '标签页设置',
            icon: getChromeIconPath('setting2.svg'),
            title: '打开标签页设置对话框',
            action: () => createAndShowDialog()
        },
        { type: 'separator' },
        {
            type: 'item',
            label: '配置文件夹',
            icon: getChromeIconPath('folder.svg'),
            title: 'Profiles',
            action: () => openFolder('ProfD')
        },
        {
            type: 'item',
            label: '火狐根目录',
            icon: getChromeIconPath('folder.svg'),
            title: 'Firefox',
            action: () => launchApp("/Applications/Firefox.app/Contents")
        },
        { type: 'separator' },
        {
            type: 'item',
            label: '重启浏览器',
            icon: getChromeIconPath('refresh.svg'),
            action: () => Services.startup.quit(Services.startup.eAttemptQuit | Services.startup.eRestart)
        }
    ];

    let panelEl = null;
    let panelAnchor = null;
    let panelOpen = false;
    let panelOnDocMouseDown = null;
    let panelOnDocKeyDown = null;
    let panelOnWinChange = null;

    function createMenuButton(doc, item, className = 'qo-item') {
        const btn = createElement(doc, 'button', { className, type: 'button', title: item.title || '' });
        if (item.icon) {
            const icon = createElement(doc, 'img', { className: 'qo-icon', src: item.icon, alt: '' });
            btn.appendChild(icon);
        }
        const label = createElement(doc, 'span', { className: 'qo-label', text: item.label });
        btn.appendChild(label);
        if (item.action) {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                hidePanel();
                item.action(e);
            });
        }
        if (item.onRightClick) {
            btn.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                hidePanel();
                item.onRightClick(e);
            });
        }
        return btn;
    }

    function createMenuGroup(doc, group) {
        const wrapper = createElement(doc, 'div', { className: 'qo-group' });
        const mainButton = createMenuButton(doc, group, 'qo-item qo-group-main');
        const arrow = createElement(doc, 'img', { className: 'qo-arrow', src: 'chrome://global/skin/icons/arrow-right.svg', alt: '' });
        mainButton.appendChild(arrow);
        const submenu = createElement(doc, 'div', { className: 'qo-submenu' });
        for (const child of group.children || []) {
            if (child.type === 'separator') {
                submenu.appendChild(createElement(doc, 'div', { className: 'qo-separator' }));
                continue;
            }
            submenu.appendChild(createMenuButton(doc, child));
        }
        wrapper.addEventListener('mouseenter', () => {
            submenu.classList.remove('left');
            wrapper.classList.remove('left');
            const rect = submenu.getBoundingClientRect();
            const win = doc.defaultView;
            const overflowRight = rect.right > win.innerWidth - 8;
            if (overflowRight) {
                submenu.classList.add('left');
                wrapper.classList.add('left');
            }
        });
        wrapper.append(mainButton, submenu);
        return wrapper;
    }

    function buildPanel(doc) {
        const panel = createElement(doc, 'div', { id: 'QuickOpen_panel', className: 'qo-panel', role: 'menu' });
        const content = createElement(doc, 'div', { className: 'qo-panel-content' });
        panel.appendChild(content);
        for (const item of MENU_MODEL) {
            if (item.type === 'separator') {
                content.appendChild(createElement(doc, 'div', { className: 'qo-separator' }));
                continue;
            }
            if (item.type === 'group') {
                content.appendChild(createMenuGroup(doc, item));
                continue;
            }
            content.appendChild(createMenuButton(doc, item));
        }
        return panel;
    }

    function ensurePanel(doc) {
        if (panelEl && panelEl.isConnected && panelEl.ownerDocument === doc) {
            return panelEl;
        }
        if (panelEl) panelEl.remove();
        panelEl = buildPanel(doc);
        doc.body.appendChild(panelEl);
        cleanupFunctions.add(() => panelEl?.remove());
        return panelEl;
    }

    function positionPanel(anchor) {
        if (!panelEl) return;
        const win = anchor.ownerGlobal;
        const rect = anchor.getBoundingClientRect();
        const panelRect = panelEl.getBoundingClientRect();

        let left = rect.left;
        if (left + panelRect.width > win.innerWidth - 8) {
            left = win.innerWidth - panelRect.width - 8;
        }
        left = Math.max(8, left);

        let top = rect.bottom - 4;
        if (top + panelRect.height > win.innerHeight - 8) {
            top = rect.top - panelRect.height - 4;
            top = Math.max(8, top);
        }

        panelEl.style.left = `${left}px`;
        panelEl.style.top = `${top}px`;
    }

    function showPanel(anchor) {
        const doc = anchor.ownerDocument;
        const win = anchor.ownerGlobal;
        panelEl = ensurePanel(doc);
        panelEl.style.display = 'block';
        panelEl.style.visibility = 'hidden';
        positionPanel(anchor);
        panelEl.style.visibility = 'visible';
        panelOpen = true;
        panelAnchor = anchor;
        if (!panelOnDocMouseDown) {
            panelOnDocMouseDown = (e) => {
                if (panelEl && !panelEl.contains(e.target) && e.target !== panelAnchor) {
                    hidePanel();
                }
            };
        }
        if (!panelOnDocKeyDown) {
            panelOnDocKeyDown = (e) => {
                if (e.key === 'Escape') hidePanel();
            };
        }
        if (!panelOnWinChange) {
            panelOnWinChange = () => {
                if (panelOpen && panelAnchor) positionPanel(panelAnchor);
            };
        }
        doc.addEventListener('mousedown', panelOnDocMouseDown, true);
        doc.addEventListener('keydown', panelOnDocKeyDown, true);
        win.addEventListener('resize', panelOnWinChange);
        win.addEventListener('scroll', panelOnWinChange, true);
    }

    function hidePanel() {
        if (!panelEl || !panelOpen) return;
        const doc = panelEl.ownerDocument;
        const win = doc.defaultView;
        panelEl.style.display = 'none';
        panelOpen = false;
        panelAnchor = null;
        if (panelOnDocMouseDown) doc.removeEventListener('mousedown', panelOnDocMouseDown, true);
        if (panelOnDocKeyDown) doc.removeEventListener('keydown', panelOnDocKeyDown, true);
        if (panelOnWinChange) {
            win.removeEventListener('resize', panelOnWinChange);
            win.removeEventListener('scroll', panelOnWinChange, true);
        }
    }

    CustomizableUI.createWidget({
        id: 'QuickOpen',
        defaultArea: CustomizableUI.AREA_NAVBAR,
        label: '快捷工具',
        tooltiptext: '快速打开指定选项',
        onCreated: function(aNode) {
            aNode.setAttribute('type', 'button');
            const clickHandler = (e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                if (panelOpen) hidePanel();
                else showPanel(aNode);
            };
            aNode.addEventListener('click', clickHandler);
            cleanupFunctions.add(() => aNode.removeEventListener('click', clickHandler));
        }
    });

    // ==========================================
    // 4. 注册额外样式 (Register Additional CSS)
    // ==========================================
    const cssStr = ` 
    @-moz-document url("chrome://browser/content/browser.xul"), url("chrome://browser/content/browser.xhtml") {
      #QuickOpen .toolbarbutton-icon{
      list-style-image:url(data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0idXRmLTgiPz4KPHN2ZyB2aWV3Qm94PSIxMDMuOTg5IDg2LjYwOSAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KICA8cGF0aCBmaWxsPSJub25lIiBkPSJNOSAxNGg2djVIOXptMi05aDJ2MmgtMnoiIHRyYW5zZm9ybT0ibWF0cml4KDEsIDAsIDAsIDEsIDI0MC43MTczODcsIDc4Ljc2MDg2OCkiLz4KICA8cGF0aCBmaWxsPSJub25lIiBkPSJNNyAxNGMwLTEuMTAzLjg5Ny0yIDItMmg2YzEuMTAzIDAgMiAuODk3IDIgMnY1aDIuMDAxTDE5IDguNDE0TDE1LjU4NiA1SDE1djRIN1Y1SDV2MTRoMnYtNXoiIHRyYW5zZm9ybT0ibWF0cml4KDEsIDAsIDAsIDEsIDI0MC43MTczODcsIDc4Ljc2MDg2OCkiLz4KICA8cGF0aCBmaWxsPSJub25lIiBkPSJNOSAxNGg2djVIOXptMi05aDJ2MmgtMnoiIHRyYW5zZm9ybT0ibWF0cml4KDEsIDAsIDAsIDEsIDE5NC4xMTQyMDgsIDgxLjU1Mzk1MSkiLz4KICA8cGF0aCBmaWxsPSJub25lIiBkPSJNNyAxNGMwLTEuMTAzLjg5Ny0yIDItMmg2YzEuMTAzIDAgMiAuODk3IDIgMnY1aDIuMDAxTDE5IDguNDE0TDE1LjU4NiA1SDE1djRIN1Y1SDV2MTRoMnYtNXoiIHRyYW5zZm9ybT0ibWF0cml4KDEsIDAsIDAsIDEsIDE5NC4xMTQyMDgsIDgxLjU1Mzk1MSkiLz4KICA8cGF0aCBkPSJNIDExOC41NjkgMTA5Ljc0NSBDIDExOC41NjkgMTEwLjIyMiAxMTguMTgyIDExMC42MDkgMTE3LjcwNSAxMTAuNjA5IEwgMTE0LjI0NyAxMTAuNjA5IEMgMTEzLjU4MiAxMTAuNjA5IDExMy4xNjYgMTA5Ljg4OSAxMTMuNDk5IDEwOS4zMTMgQyAxMTMuNjUzIDEwOS4wNDYgMTEzLjkzOCAxMDguODgxIDExNC4yNDcgMTA4Ljg4MSBMIDExNy43MDUgMTA4Ljg4MSBDIDExOC4xODIgMTA4Ljg4MSAxMTguNTY5IDEwOS4yNjggMTE4LjU2OSAxMDkuNzQ1IFogTSAxMjYuMjM0IDEwMi41NjggTCAxMjQuODk5IDEwOC41OCBDIDEyNC43NzEgMTA5LjE2MyAxMjQuMzUxIDEwOS42MzggMTIzLjc4NiAxMDkuODM1IEMgMTIzLjYgMTA5LjkwMSAxMjMuNDA1IDEwOS45MzUgMTIzLjIwOSAxMDkuOTM1IEMgMTIyLjgxNiAxMDkuOTM1IDEyMi40MzcgMTA5Ljc5OSAxMjIuMTMxIDEwOS41NTQgTCAxMTkuMTMgMTA3LjE1MiBMIDExMi44MjEgMTA3LjE1MiBMIDEwOS44MTkgMTA5LjU1NCBDIDEwOC44MiAxMTAuMzU0IDEwNy4zMyAxMDkuODI4IDEwNy4wNTIgMTA4LjU4IEwgMTA1LjcxNyAxMDIuNTY4IEMgMTA1LjYwMSAxMDIuMDQ2IDEwNS43MzUgMTAxLjQ5OSAxMDYuMDc2IDEwMS4wODcgTCAxMDkuMjc2IDk3LjI0OSBDIDEwOS4zNzIgOTUuOTI1IDEwOS42NjcgOTQuNjI0IDExMC4xNSA5My4zODkgQyAxMTEuNDE3IDkwLjEyMyAxMTMuNjY1IDg3Ljk4NyAxMTQuODkzIDg3LjAwNiBDIDExNS41MjggODYuNDk5IDExNi40MjkgODYuNTAzIDExNy4wNjEgODcuMDEzIEMgMTE4LjI3MiA4Ny45OTYgMTIwLjQ5IDkwLjEzNCAxMjEuNzQ2IDkzLjM5OCBDIDEyMi4yMTMgOTQuNjA1IDEyMi41MDQgOTUuODc1IDEyMi42MSA5Ny4xNjYgTCAxMjUuODc1IDEwMS4wODcgQyAxMjYuMjE3IDEwMS40OTkgMTI2LjM1IDEwMi4wNDYgMTI2LjIzNCAxMDIuNTY4IFogTSAxMTEuNDA4IDEwNi4wNjkgQyAxMTAuMjc3IDEwMy45NTkgMTA5LjU4OCAxMDEuODkzIDEwOS4zNDEgOTkuODY4IEwgMTA3LjQwNCAxMDIuMTkzIEwgMTA4LjczOSAxMDguMjA0IEwgMTExLjQwOCAxMDYuMDY5IFogTSAxMTcuMjcxIDk4LjcwNCBDIDExNy45ODIgOTQuMjIyIDExNS44ODQgOTMuOTUzIDExNS4wODggOTQuNzk0IEMgMTE0LjI5MiA5NS42MzUgMTE0LjM1MyA5OC41MTYgMTE1LjA1MyA5OS42MjEgQyAxMTUuNjQyIDEwMC41NSAxMTcuMDc3IDk5LjkyOSAxMTcuMjcxIDk4LjcwNCBaIE0gMTI0LjU0NyAxMDIuMTkzIEwgMTIyLjU2MyA5OS44MTIgQyAxMjIuMzMzIDEwMS44NDggMTIxLjY1NyAxMDMuOTMzIDEyMC41MzggMTA2LjA2NSBMIDEyMy4yMTEgMTA4LjIwNCBMIDEyNC41NDcgMTAyLjE5MyBaIiBzdHlsZT0iZmlsbDogcmdiKDkwLCA5MCwgOTApOyIvPgo8L3N2Zz4=);
      }
      #QuickOpen_panel {
        position: fixed;
        z-index: 999999;
        background: #ffffff;
        color: #000000;
        border: 1px solid #dcdcdc;
        border-radius: 8px;
        box-shadow: 0 1px 2px 1px rgba(0, 0, 0, .1), 0 1px 5px -3px rgba(0, 0, 0, .1),0 6px 10px 1px rgba(0, 0, 0, .1), 0 4px 12px 2px rgba(0, 0, 0, .1);
        padding: 6px 0;
        min-width: 160px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 14px;
      }
      #QuickOpen_panel .qo-panel-content {
        display: flex;
        flex-direction: column;
        gap: 0px;
      }
      #QuickOpen_panel .qo-item {
        appearance: none;
        background: transparent;
        border: none;
        color: inherit;
        padding: 6px 12px;
        border-radius: 4px;
        display: flex;
        align-items: center;
        gap: 8px;
        text-align: left;
        cursor: pointer;
        width: 100%;
        font: inherit;
      }
      #QuickOpen_panel .qo-item:hover {
        background-color: #dadada;
      }
      #QuickOpen_panel .qo-icon {
        width: 16px;
        height: 16px;
        flex: 0 0 16px;
      }
      #QuickOpen_panel .qo-separator {
        height: 1px;
        margin: 4px 0;
        background: #ebebeb;
      }
      #QuickOpen_panel .qo-group {
        position: relative;
      }
      #QuickOpen_panel .qo-arrow {
        margin-left: auto;
        width: 12px;
        height: 12px;

      }

      #QuickOpen_panel .qo-submenu {
        position: absolute;
        left: calc(100% - 2px);
        top: 0;
        background: #ffffff;
        color: #000000;
        border: 1px solid #dcdcdc;
        border-radius: 8px;
        box-shadow: 0 1px 2px 1px rgba(0, 0, 0, .1), 0 1px 5px -3px rgba(0, 0, 0, .1),0 6px 10px 1px rgba(0, 0, 0, .1), 0 4px 12px 2px rgba(0, 0, 0, .1);
        padding: 6px 0;
        min-width: 160px;
        display: none;
        flex-direction: column;
        gap: 0px;
        z-index: 999999;
      }
      #QuickOpen_panel .qo-submenu.left {
        left: auto;
        right: calc(100% - 2px);
      }
      #QuickOpen_panel .qo-group:hover > .qo-submenu {
        display: flex;
      }
    }
  `;
    try {
        const sss = Cc["@mozilla.org/content/style-sheet-service;1"].getService(Ci.nsIStyleSheetService);
        sss.loadAndRegisterSheet(
            Services.io.newURI("data:text/css;charset=utf-8," + encodeURIComponent(cssStr)),
            sss.USER_SHEET
        );
    } catch (e) {
        console.error("Failed to register QuickOpen CSS", e);
    }

})();
