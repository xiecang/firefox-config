// ==UserScript==
// @name         V2EX Lite
// @namespace    https://github.com/xiecang/firefox-config
// @version      1.2.0
// @description  安静克制的零依赖 V2EX 增强：舒适头像尺寸、每日自动签到、OP 徽章、无打扰用户标签（Alt+点击或悬停编辑）、Imgur 第三方反代、楼中楼嵌套树（与官方共存），全部开关收纳于脚本管理器菜单
// @author       xiecang
// @match        https://v2ex.com/*
// @match        https://www.v2ex.com/*
// @match        https://global.v2ex.com/*
// @match        https://edge.v2ex.com/*
// @grant        GM_registerMenuCommand
// @run-at       document-end
// ==/UserScript==

(function () {
    "use strict";

    const SIGN_KEY = "xc_v2ex_last_signin_date";
    const CFG_KEY = "xc_v2ex_lite_config";
    const TAGS_KEY = "xc_v2ex_user_tags";
    const TOP_REPLY_MIN_LIKES = 3;
    const TOP_REPLY_LIMIT = 5;

    const DEFAULT_CFG = {
        // "auto": 检测到官方楼中楼 DOM 时自动让位共存，否则启用轻量嵌套树；"nested": 强制嵌套；"flat": 关闭脚本嵌套
        threadMode: "auto",
        // Imgur 第三方反代开关（false: 仅在原图加载失败时自动兜底；true: 主动替换）
        replaceImgur: false,
        imgurProxy: "https://images.weserv.nl/?url=",
        // 舒适头像尺寸（参考 V2Next 比例：列表 38px / 主楼 48px / 回复 36px / 嵌套回复 28px）
        comfortableAvatars: true,
        // 是否在主楼下方展开高赞回复速览（默认关闭，仅在回复原位柔和标注，避免打断阅读）
        showTopRepliesSummary: false
    };

    function loadJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
        } catch {
            return { ...fallback };
        }
    }

    function saveJson(key, obj) {
        try {
            localStorage.setItem(key, JSON.stringify(obj));
        } catch {}
    }

    const config = loadJson(CFG_KEY, DEFAULT_CFG);
    let userTags = loadJson(TAGS_KEY, {});

    function injectStyles() {
        if (document.getElementById("xc-v2ex-lite-style")) return;
        const style = document.createElement("style");
        style.id = "xc-v2ex-lite-style";
        style.textContent = `
            :root {
                --xc-v2-op-bg: rgba(37, 99, 235, 0.10);
                --xc-v2-op-fg: #1d4ed8;
                --xc-v2-tag-bg: rgba(71, 85, 105, 0.11);
                --xc-v2-tag-fg: #334155;
                --xc-v2-top-bg: rgba(217, 119, 6, 0.055);
                --xc-v2-top-fg: #92400e;
                --xc-v2-thread-line: rgba(100, 116, 139, 0.22);
                --xc-v2-decode-bg: rgba(15, 118, 110, 0.06);
                --xc-v2-decode-fg: #115e59;
                --xc-v2-toast-bg: #1e293b;
                --xc-v2-toast-fg: #f8fafc;
            }
            #Wrapper.Night, body.Night {
                --xc-v2-op-bg: rgba(96, 165, 250, 0.16);
                --xc-v2-op-fg: #93c5fd;
                --xc-v2-tag-bg: rgba(148, 163, 184, 0.16);
                --xc-v2-tag-fg: #cbd5e1;
                --xc-v2-top-bg: rgba(245, 158, 11, 0.08);
                --xc-v2-top-fg: #fbbf24;
                --xc-v2-thread-line: rgba(148, 163, 184, 0.22);
                --xc-v2-decode-bg: rgba(45, 212, 191, 0.09);
                --xc-v2-decode-fg: #5eead4;
                --xc-v2-toast-bg: #334155;
                --xc-v2-toast-fg: #f8fafc;
            }

            /* 1. 舒适头像尺寸（参考 V2Next 比例，克制留白） */
            html.xc-v2-avatars .cell.item img.avatar {
                width: 38px !important;
                height: 38px !important;
                max-width: 38px !important;
                max-height: 38px !important;
                border-radius: 6px;
                object-fit: cover;
                display: block;
            }
            html.xc-v2-avatars .cell.item > table > tbody > tr > td:first-child {
                width: 44px !important;
            }
            html.xc-v2-avatars .header .fr img.avatar {
                width: 48px !important;
                height: 48px !important;
                max-width: 48px !important;
                max-height: 48px !important;
                border-radius: 8px;
                object-fit: cover;
            }
            html.xc-v2-avatars .cell[id^="r_"] img.avatar {
                width: 36px !important;
                height: 36px !important;
                max-width: 36px !important;
                max-height: 36px !important;
                border-radius: 6px;
                object-fit: cover;
                display: block;
            }
            html.xc-v2-avatars .cell[id^="r_"] > table > tbody > tr > td:first-child {
                width: 42px !important;
            }
            html.xc-v2-avatars .xc-v2-nested .cell[id^="r_"] img.avatar {
                width: 28px !important;
                height: 28px !important;
                max-width: 28px !important;
                max-height: 28px !important;
                border-radius: 5px;
            }
            html.xc-v2-avatars .xc-v2-nested .cell[id^="r_"] > table > tbody > tr > td:first-child {
                width: 34px !important;
            }

            /* 2. OP 徽章与用户标签（仅在有标签时静默呈现） */
            .xc-v2-op-badge {
                display: inline-block;
                margin-left: 6px;
                padding: 0 5px;
                border-radius: 4px;
                font-size: 11px;
                line-height: 1.5;
                font-weight: 600;
                background: var(--xc-v2-op-bg);
                color: var(--xc-v2-op-fg);
                vertical-align: baseline;
            }
            .xc-v2-user-tag {
                display: inline-block;
                margin-left: 6px;
                padding: 0 6px;
                border-radius: 4px;
                font-size: 11px;
                line-height: 1.55;
                background: var(--xc-v2-tag-bg);
                color: var(--xc-v2-tag-fg);
                cursor: pointer;
                vertical-align: baseline;
                transition: opacity 0.15s ease;
            }
            .xc-v2-user-tag:hover {
                opacity: 0.82;
            }

            /* 悬停楼层时才在右侧 .fr 浮现轻量「标签」操作，静止态完全隐身 */
            .xc-v2-tag-action {
                margin-right: 10px;
                padding: 0;
                border: none;
                background: transparent;
                color: inherit;
                font-size: 11px;
                cursor: pointer;
                opacity: 0;
                transition: opacity 0.15s ease;
            }
            .cell[id^="r_"]:hover .xc-v2-tag-action,
            .cell[id^="r_"]:focus-within .xc-v2-tag-action,
            .xc-v2-tag-action:focus-visible {
                opacity: 0.65;
            }
            .xc-v2-tag-action:hover {
                opacity: 1 !important;
                text-decoration: underline;
            }

            /* 3. 高赞回复原位柔和标注（无粗边框、无卡片套卡片） */
            .cell[id^="r_"].xc-v2-top-reply {
                background: var(--xc-v2-top-bg);
            }
            .xc-v2-top-label {
                margin-left: 6px;
                font-size: 11px;
                font-weight: 500;
                color: var(--xc-v2-top-fg);
            }

            /* 4. 轻量楼中楼嵌套树（细导引线，无嵌套卡片盒） */
            .xc-v2-nested {
                margin-top: 6px;
                padding-left: 12px;
                border-left: 1px solid var(--xc-v2-thread-line);
            }
            .xc-v2-nested .cell[id^="r_"] {
                border-bottom: none;
                padding: 6px 0 4px 4px;
                background: transparent;
            }
            .xc-v2-nested .cell[id^="r_"].xc-v2-top-reply {
                background: var(--xc-v2-top-bg);
                padding-left: 8px;
                border-radius: 4px;
            }

            /* 5. Base64 安静解码条 */
            .xc-v2-decode {
                margin-top: 6px;
                padding: 4px 8px;
                border-radius: 4px;
                background: var(--xc-v2-decode-bg);
                color: var(--xc-v2-decode-fg);
                font-size: 12px;
                line-height: 1.5;
            }
            .xc-v2-decode-line {
                cursor: pointer;
            }
            .xc-v2-decode-line:hover {
                text-decoration: underline;
            }

            /* 6. 可选高赞速览（原生 .box 风格，仅手动开启时显示） */
            .xc-v2-summary {
                margin-top: 12px;
            }
            .xc-v2-summary-row {
                font-size: 13px;
                line-height: 1.55;
            }

            /* 7. 轻量通知 */
            .xc-v2-toast {
                position: fixed;
                right: 18px;
                bottom: 18px;
                z-index: 99999;
                padding: 8px 14px;
                border-radius: 6px;
                background: var(--xc-v2-toast-bg);
                color: var(--xc-v2-toast-fg);
                font-size: 12px;
                box-shadow: 0 4px 12px rgba(15, 23, 42, 0.18);
            }
        `;
        document.head.appendChild(style);
        document.documentElement.classList.toggle("xc-v2-avatars", Boolean(config.comfortableAvatars));
    }

    function todayKey() {
        const d = new Date();
        return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    }

    function isLoggedIn() {
        return Boolean(document.querySelector('#Top a[href="/settings"], a[href="/mission/daily"]'));
    }

    function showToast(msg, isError = false) {
        const el = document.createElement("div");
        el.className = "xc-v2-toast";
        el.textContent = msg;
        if (isError) {
            el.style.background = "#991b1b";
            el.style.color = "#fef2f2";
        }
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 2600);
    }

    // 1. 每日自动签到（每天限一次请求）
    async function autoDailySignin() {
        if (!isLoggedIn()) return;
        const today = todayKey();
        if (localStorage.getItem(SIGN_KEY) === today) return;
        try {
            const res = await fetch("/mission/daily", { credentials: "same-origin" });
            const html = await res.text();
            if (html.includes("每日登录奖励已领取")) {
                localStorage.setItem(SIGN_KEY, today);
                return;
            }
            const m = html.match(/\/mission\/daily\/redeem\?once=(\d+)/);
            if (!m) return;
            const redeem = await fetch(m[0], { credentials: "same-origin" });
            if (redeem.ok) {
                localStorage.setItem(SIGN_KEY, today);
                showToast("V2EX 今日自动签到成功");
            }
        } catch (err) {
            console.warn("[V2EX Lite] 自动签到失败:", err);
        }
    }

    // 2. Imgur 第三方反代（支持主动替换 + 加载失败自动兜底）
    function rewriteImgurImages(root = document) {
        const proxyPrefix = config.imgurProxy || DEFAULT_CFG.imgurProxy;
        const isImgur = url => /^https?:\/\/(?:i\.)?imgur\.com\//i.test(url);

        for (const img of root.querySelectorAll("img")) {
            const src = img.getAttribute("src") || "";
            if (!isImgur(src) || img.dataset.xcImgurHandled) continue;
            img.dataset.xcImgurHandled = "1";
            const proxied = proxyPrefix + encodeURIComponent(src);

            if (config.replaceImgur) {
                img.dataset.xcOriginalSrc = src;
                img.src = proxied;
            } else {
                img.addEventListener("error", () => {
                    if (img.dataset.xcFallbackApplied) return;
                    img.dataset.xcFallbackApplied = "1";
                    img.src = proxied;
                }, { once: true });
            }
        }
    }

    // 3. 无打扰用户标签（仅对已标记用户显示标签；Alt+点击任意用户名或悬停楼层右侧「标签」进行编辑）
    function promptEditUserTag(username) {
        if (!username) return;
        const cur = userTags[username] || "";
        const next = prompt(`为用户 @${username} 设置标签（留空删除）：`, cur);
        if (next === null) return;
        const trimmed = next.trim();
        if (trimmed) userTags[username] = trimmed;
        else delete userTags[username];
        saveJson(TAGS_KEY, userTags);
        refreshAllUserTags(username);
    }

    function renderUserTag(anchorEl, username) {
        if (!anchorEl || !username) return;
        const existing = anchorEl.parentElement?.querySelector(`.xc-v2-user-tag[data-user="${CSS.escape(username)}"]`);
        const tagText = userTags[username] || "";

        if (!tagText) {
            if (existing) existing.remove();
            return;
        }

        let pill = existing;
        if (!pill) {
            pill = document.createElement("span");
            pill.className = "xc-v2-user-tag";
            pill.dataset.user = username;
            pill.title = `点击编辑 @${username} 的标签`;
            pill.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                promptEditUserTag(username);
            });
            anchorEl.after(pill);
        }
        pill.textContent = tagText;
    }

    function bindAltClickTagging() {
        document.addEventListener("click", (e) => {
            if (!e.altKey) return;
            const link = e.target?.closest?.('a[href^="/member/"]');
            if (!link) return;
            const username = link.textContent?.trim();
            if (!username) return;
            e.preventDefault();
            e.stopPropagation();
            promptEditUserTag(username);
        }, true);
    }

    function refreshAllUserTags(targetUser) {
        for (const a of document.querySelectorAll('a[href^="/member/"]')) {
            const name = a.textContent?.trim();
            if (!name || (targetUser && name !== targetUser)) continue;
            if (a.closest("strong") || a.closest(".topic_info") || a.closest(".header small.gray")) {
                renderUserTag(a, name);
            }
        }
    }

    // 4. 检测是否已存在 V2EX 官方楼中楼（与官方样式共存判断）
    function hasOfficialThreadedReplies() {
        return Boolean(
            document.querySelector(
                '.reply_thread, .nested-replies, [data-reply-thread], [class*="thread-style"], [class*="reply-quote"], .cell[id^="r_"] .cell[id^="r_"]'
            )
        );
    }

    // 5. 轻量楼中楼嵌套树重构（按 #楼层号 与 @用户名 就近匹配父回复）
    function buildNestedReplies(replies) {
        if (!replies.length) return 0;

        const floorMap = new Map();
        const latestByUser = new Map();
        const nodes = [];

        for (const cell of replies) {
            const author = cell.querySelector("strong a.dark")?.textContent?.trim() || "";
            const floorText = cell.querySelector("span.no")?.textContent?.trim() || "";
            const floor = Number(floorText) || 0;
            const contentEl = cell.querySelector(".reply_content");
            const text = contentEl?.textContent || "";

            let parent = null;
            const floorRef = text.match(/#(\d+)\b/);
            if (floorRef) {
                const refNum = Number(floorRef[1]);
                if (refNum > 0 && refNum < floor && floorMap.has(refNum)) {
                    parent = floorMap.get(refNum);
                }
            }
            if (!parent && contentEl) {
                const mentioned = Array.from(contentEl.querySelectorAll('a[href^="/member/"]'))
                    .map(a => a.textContent?.trim())
                    .filter(u => u && u !== author);
                for (const u of mentioned) {
                    if (latestByUser.has(u)) {
                        parent = latestByUser.get(u);
                        break;
                    }
                }
            }

            const node = { cell, author, floor, parent, children: [] };
            if (parent) parent.children.push(node);
            nodes.push(node);

            if (floor > 0) floorMap.set(floor, node);
            if (author) latestByUser.set(author, node);
        }

        let nestedCount = 0;
        const attachChildren = (node, depth) => {
            if (!node.children.length) return;
            const wrap = document.createElement("div");
            wrap.className = "xc-v2-nested";
            wrap.style.marginLeft = `${Math.min(depth, 4) * 18}px`;

            for (const child of node.children) {
                wrap.appendChild(child.cell);
                nestedCount += 1;
                attachChildren(child, depth + 1);
            }
            node.cell.appendChild(wrap);
        };

        for (const node of nodes) {
            if (!node.parent) attachChildren(node, 1);
        }
        return nestedCount;
    }

    function tryDecodeBase64(token) {
        try {
            const bytes = Uint8Array.from(atob(token), c => c.charCodeAt(0));
            const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
            if (/^[\x20-\x7e\u4e00-\u9fff\r\n\t]+$/.test(decoded) && decoded.trim().length >= 3) {
                return decoded.trim();
            }
        } catch {}
        return null;
    }

    function attachBase64Decoder(container) {
        const text = container.textContent || "";
        const matches = text.match(/\b[A-Za-z0-9+/]{12,}={0,2}\b/g);
        if (!matches) return;

        const decodedItems = [];
        const seen = new Set();
        for (const raw of matches) {
            if (seen.has(raw) || raw.length % 4 !== 0) continue;
            seen.add(raw);
            const val = tryDecodeBase64(raw);
            if (val) decodedItems.push({ raw, val });
        }
        if (!decodedItems.length) return;

        const bar = document.createElement("div");
        bar.className = "xc-v2-decode";
        for (const { val } of decodedItems) {
            const line = document.createElement("div");
            line.className = "xc-v2-decode-line";
            line.textContent = `Base64 解码：${val}`;
            line.title = "点击复制";
            line.addEventListener("click", () => {
                navigator.clipboard?.writeText(val).then(() => showToast("已复制解码内容"));
            });
            bar.appendChild(line);
        }
        container.appendChild(bar);
    }

    function enhanceTopicPage() {
        if (!location.pathname.startsWith("/t/")) return;

        const opLink = document.querySelector(".header small.gray a[href^='/member/']");
        const opName = opLink?.textContent?.trim() || "";
        if (opLink && opName) renderUserTag(opLink, opName);

        const replies = Array.from(document.querySelectorAll('#Main .box .cell[id^="r_"]'));
        const topReplies = [];

        for (const cell of replies) {
            const authorLink = cell.querySelector("strong a.dark");
            const author = authorLink?.textContent?.trim() || "";
            if (authorLink && author) {
                renderUserTag(authorLink, author);

                const fr = cell.querySelector(".fr");
                if (fr && !fr.querySelector(".xc-v2-tag-action")) {
                    const action = document.createElement("button");
                    action.type = "button";
                    action.className = "xc-v2-tag-action";
                    action.textContent = "标签";
                    action.title = `为 @${author} 设置标签（也可 Alt+点击用户名）`;
                    action.addEventListener("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        promptEditUserTag(author);
                    });
                    fr.prepend(action);
                }
            }

            if (opName && author === opName) {
                const badge = document.createElement("span");
                badge.className = "xc-v2-op-badge";
                badge.textContent = "OP";
                cell.querySelector("strong")?.after(badge);
            }

            const likeSpan = cell.querySelector("span.small.fade");
            const likeMatch = likeSpan?.textContent?.match(/(\d+)/);
            const likes = likeMatch ? Number(likeMatch[1]) : 0;
            if (likes >= TOP_REPLY_MIN_LIKES) {
                cell.classList.add("xc-v2-top-reply");
                if (likeSpan && !likeSpan.parentElement?.querySelector(".xc-v2-top-label")) {
                    const topLabel = document.createElement("span");
                    topLabel.className = "xc-v2-top-label";
                    topLabel.textContent = "高赞";
                    likeSpan.after(topLabel);
                }
                const floor = cell.querySelector("span.no")?.textContent?.trim() || "";
                const content = cell.querySelector(".reply_content")?.textContent?.trim() || "";
                topReplies.push({ id: cell.id, author, floor, likes, content });
            }

            const replyEl = cell.querySelector(".reply_content");
            if (replyEl) attachBase64Decoder(replyEl);
        }

        const topicBody = document.querySelector(".topic_content");
        if (topicBody) attachBase64Decoder(topicBody);

        const officialDetected = hasOfficialThreadedReplies();
        if (config.threadMode === "nested" || (config.threadMode === "auto" && !officialDetected)) {
            buildNestedReplies(replies);
        }

        const firstBox = document.querySelector("#Main > .box");
        if (config.showTopRepliesSummary && topReplies.length > 0 && firstBox) {
            topReplies.sort((a, b) => b.likes - a.likes);
            const box = document.createElement("div");
            box.className = "box xc-v2-summary";
            const header = document.createElement("div");
            header.className = "cell";
            header.textContent = `高赞回复速览（≥${TOP_REPLY_MIN_LIKES} ♥）`;
            header.style.fontWeight = "600";
            box.appendChild(header);

            for (const item of topReplies.slice(0, TOP_REPLY_LIMIT)) {
                const row = document.createElement("div");
                row.className = "cell xc-v2-summary-row";
                const a = document.createElement("a");
                a.href = `#${item.id}`;
                a.textContent = `#${item.floor} ${item.author} (♥${item.likes})：`;
                a.style.fontWeight = "600";
                const text = document.createElement("span");
                text.textContent = item.content.length > 140 ? `${item.content.slice(0, 140)}…` : item.content;
                row.append(a, text);
                box.appendChild(row);
            }

            firstBox.after(box);
        }
    }

    function enhanceTopicList() {
        if (location.pathname.startsWith("/t/")) return;
        for (const a of document.querySelectorAll('.topic_info strong a[href^="/member/"]')) {
            const name = a.textContent?.trim();
            if (name && userTags[name]) renderUserTag(a, name);
        }
    }

    // 6. 所有设置收纳于 Violentmonkey / Tampermonkey 扩展菜单，不在帖子内插入控制栏
    function registerMenuCommands() {
        if (typeof GM_registerMenuCommand !== "function") return;

        const modeCycle = ["auto", "nested", "flat"];
        const modeText = {
            auto: "自动（与官方共存）",
            nested: "强制开启",
            flat: "关闭（原生平铺）"
        };

        GM_registerMenuCommand(
            `楼中楼模式：${modeText[config.threadMode] || modeText.auto}`,
            () => {
                const idx = modeCycle.indexOf(config.threadMode);
                config.threadMode = modeCycle[(idx + 1) % modeCycle.length];
                saveJson(CFG_KEY, config);
                location.reload();
            }
        );

        GM_registerMenuCommand(
            `头像尺寸优化：${config.comfortableAvatars ? "已开启" : "已关闭"}`,
            () => {
                config.comfortableAvatars = !config.comfortableAvatars;
                saveJson(CFG_KEY, config);
                document.documentElement.classList.toggle("xc-v2-avatars", config.comfortableAvatars);
                showToast(`头像尺寸优化已${config.comfortableAvatars ? "开启" : "关闭"}`);
            }
        );

        GM_registerMenuCommand(
            `Imgur 反代：${config.replaceImgur ? "强制替换" : "仅失败兜底"}`,
            () => {
                config.replaceImgur = !config.replaceImgur;
                saveJson(CFG_KEY, config);
                location.reload();
            }
        );

        GM_registerMenuCommand(
            `高赞回复速览卡片：${config.showTopRepliesSummary ? "已开启" : "已关闭"}`,
            () => {
                config.showTopRepliesSummary = !config.showTopRepliesSummary;
                saveJson(CFG_KEY, config);
                location.reload();
            }
        );

        GM_registerMenuCommand(
            `管理用户标签（${Object.keys(userTags).length} 条 · JSON 导入/导出）`,
            () => {
                const current = JSON.stringify(userTags, null, 2);
                const input = prompt("当前用户标签 JSON（可复制备份，或粘贴新 JSON 覆盖保存）：", current);
                if (input === null) return;
                try {
                    const parsed = JSON.parse(input);
                    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                        userTags = parsed;
                        saveJson(TAGS_KEY, userTags);
                        refreshAllUserTags();
                        showToast(`已保存 ${Object.keys(userTags).length} 条用户标签`);
                    }
                } catch {
                    showToast("JSON 格式无效，未修改", true);
                }
            }
        );
    }

    injectStyles();
    bindAltClickTagging();
    registerMenuCommands();
    autoDailySignin();
    rewriteImgurImages();
    enhanceTopicPage();
    enhanceTopicList();
})();
