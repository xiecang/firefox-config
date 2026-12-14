// ==UserScript==
// @name         V2EX Lite
// @namespace    https://github.com/xiecang/firefox-config
// @version      1.4.4
// @description  安静克制的零依赖 V2EX 增强：V2Next 同款统一头像尺寸、每日自动签到、OP 徽章、V2EX 记事本云同步用户标签（兼容原 V2Next `--用户标签--` 存储格式）、Imgur 第三方反代、跨页合并与圆角树状楼中楼（与官方共存）、Base64 一键解码
// @author       xiecang
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0Ij4gPGRlZnM+IDxsaW5lYXJHcmFkaWVudCBpZD0iYmciIHgxPSIwIiB5MT0iMCIgeDI9IjAiIHkyPSIxIj4gPHN0b3Agb2Zmc2V0PSIwJSIgc3RvcC1jb2xvcj0iI2ZmZmZmZiIvPiA8c3RvcCBvZmZzZXQ9IjEwMCUiIHN0b3AtY29sb3I9IiNlYmVkZjAiLz4gPC9saW5lYXJHcmFkaWVudD4gPGxpbmVhckdyYWRpZW50IGlkPSJmZyIgeDE9IjAiIHkxPSIwIiB4Mj0iMCIgeTI9IjEiPiA8c3RvcCBvZmZzZXQ9IjAlIiBzdG9wLWNvbG9yPSIjMWQxZDFmIi8+IDxzdG9wIG9mZnNldD0iMTAwJSIgc3RvcC1jb2xvcj0iIzQ4NDg0YSIvPiA8L2xpbmVhckdyYWRpZW50PiA8L2RlZnM+IDxyZWN0IHg9IjIiIHk9IjIiIHdpZHRoPSI2MCIgaGVpZ2h0PSI2MCIgcng9IjE0IiBmaWxsPSJ1cmwoI2JnKSIvPiA8cmVjdCB4PSIyLjUiIHk9IjIuNSIgd2lkdGg9IjU5IiBoZWlnaHQ9IjU5IiByeD0iMTMuNSIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjY2ZkNGRjIi8+IDxwYXRoIGQ9Ik0xNi4yIDE2aDIxLjVjMS4xIDAgMi4xLjUgMi44IDEuM2wxMS4yIDEyLjZjMS4xIDEuMiAxLjEgMyAwIDQuMkw0MC41IDQ2LjdjLS43LjgtMS43IDEuMy0yLjggMS4zSDE2LjJjLTEgMC0xLjktLjgtMS45LTEuOVYzNmgyMC40bDMuOC00LTMuOC00SDE0LjNWMTcuOWMwLTEgLjktMS45IDEuOS0xLjl6IiBmaWxsPSJ1cmwoI2ZnKSIvPiA8L3N2Zz4=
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
    const TAG_CACHE_KEY = "xc_v2ex_notes_tags_cache";
    const TAG_PREFIX = "--用户标签--";
    const TAG_CACHE_TTL_MS = 5 * 60 * 1000;
    const MAX_MERGE_PAGES = 10;

    const DEFAULT_CFG = {
        // "auto": 仅在原生平铺模式启用轻量嵌套树，检测到 V2EX 官方楼中楼时始终让位共存；"flat": 关闭脚本嵌套
        threadMode: "auto",
        // 跨页合并回复（最多自动合并 10 页，支持跨页楼中楼）
        mergePages: true,
        // Imgur 第三方反代开关（false: 仅在原图加载失败时自动兜底；true: 主动替换）
        replaceImgur: false,
        imgurProxy: "https://images.weserv.nl/?url="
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

    function normalizeTagMap(raw) {
        const out = {};
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
        for (const [user, val] of Object.entries(raw)) {
            const name = String(user).trim();
            if (!name) continue;
            const list = Array.isArray(val)
                ? val.map(v => String(v).trim()).filter(Boolean)
                : (typeof val === "string" && val.trim() ? [val.trim()] : []);
            if (list.length) out[name] = Array.from(new Set(list));
        }
        return out;
    }

    const config = loadJson(CFG_KEY, DEFAULT_CFG);
    // 迁移旧版遗留的 "nested"（强制叠加会破坏 V2EX 官方树状楼中楼的 position:relative 与连线坐标）
    if (config.threadMode !== "auto" && config.threadMode !== "flat") {
        config.threadMode = "auto";
        saveJson(CFG_KEY, config);
    }
    const cachedTagState = loadJson(TAG_CACHE_KEY, { noteId: "", tags: {}, updatedAt: 0 });
    let tagsNoteId = String(cachedTagState.noteId || "");
    let userTags = normalizeTagMap(cachedTagState.tags);

    function persistTagCache() {
        saveJson(TAG_CACHE_KEY, {
            noteId: tagsNoteId,
            tags: userTags,
            updatedAt: Date.now()
        });
    }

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
                --xc-v2-thread-line: rgba(100, 116, 139, 0.28);
                --xc-v2-thread-line-hot: rgba(71, 85, 105, 0.55);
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
                --xc-v2-thread-line: rgba(148, 163, 184, 0.28);
                --xc-v2-thread-line-hot: rgba(203, 213, 225, 0.55);
                --xc-v2-decode-bg: rgba(45, 212, 191, 0.09);
                --xc-v2-decode-fg: #5eead4;
                --xc-v2-toast-bg: #334155;
                --xc-v2-toast-fg: #f8fafc;
            }

            /* 1. V2Next 同款统一舒适头像尺寸（列表 38px / 主楼 48px / 全部回复统一 28px，同步覆写官方树变量确保连线零偏位） */
            .cell.item img.avatar {
                width: 38px !important;
                height: 38px !important;
                max-width: 38px !important;
                max-height: 38px !important;
                border-radius: 6px;
                object-fit: cover;
                display: block;
            }
            .cell.item > table > tbody > tr > td:first-child {
                width: 44px !important;
            }
            .header .fr img.avatar {
                width: 48px !important;
                height: 48px !important;
                max-width: 48px !important;
                max-height: 48px !important;
                border-radius: 8px;
                object-fit: cover;
            }
            .reply-threads-d {
                --tree-root: 28px !important;
                --tree-avatar: 28px !important;
                --tree-reach-root: 22px !important;
                --tree-reach: 22px !important;
            }
            .cell[id^="r_"] > table > tbody > tr > td:first-child {
                width: 28px !important;
            }
            .cell[id^="r_"] img.avatar {
                width: 28px !important;
                height: 28px !important;
                max-width: 28px !important;
                max-height: 28px !important;
                border-radius: 5px;
                object-fit: cover;
                display: block;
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
            .xc-v2-user-tags {
                display: inline;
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

            /* 静默常驻轻量标签图标（位于用户名旁，默认低对比常驻，避免悬停闪现分散注意力） */
            .xc-v2-tag-action {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 18px;
                height: 18px;
                margin-left: 2px;
                padding: 0;
                border: none;
                border-radius: 4px;
                background: transparent;
                color: var(--color-fade, #94a3b8);
                cursor: pointer;
                opacity: 0.48;
                vertical-align: middle;
                transition: opacity 0.15s ease, color 0.15s ease, background-color 0.15s ease;
            }
            .xc-v2-tag-action svg {
                width: 12px;
                height: 12px;
                display: block;
            }
            .xc-v2-tag-action:hover,
            .xc-v2-tag-action:focus-visible {
                opacity: 1;
                color: var(--xc-v2-tag-fg);
                background: var(--xc-v2-tag-bg);
            }

            /* 3. 轻量楼中楼嵌套树（父头像正下方连续主干 + 圆角 L 形导引线，末节点自动收口无多余尾线） */
            .cell[id^="r_"]:has(> .xc-v2-nested:not([data-depth="4"])) > table > tbody > tr > td:first-child {
                background: linear-gradient(var(--xc-v2-thread-line), var(--xc-v2-thread-line))
                            14px 32px / 1px calc(100% - 32px) no-repeat;
            }
            .xc-v2-nested {
                --xc-nest-pad: 22px;
                --xc-nest-reach: 18px;
                position: relative;
                margin-top: 0;
                margin-left: 14px;
                padding-left: var(--xc-nest-pad);
            }
            .xc-v2-nested[data-depth="2"],
            .xc-v2-nested[data-depth="3"] {
                margin-left: 14px;
                --xc-nest-pad: 20px;
                --xc-nest-reach: 16px;
            }
            .xc-v2-nested[data-depth="4"] {
                margin-left: 0;
                --xc-nest-pad: 14px;
                --xc-nest-reach: 10px;
            }
            .xc-v2-nested > .cell[id^="r_"] {
                position: relative;
                border-bottom: none;
                padding: 8px 0 4px 0;
                background: transparent;
            }
            .xc-v2-nested > .cell[id^="r_"]:not(:last-child)::before {
                content: "";
                position: absolute;
                top: 0;
                bottom: 0;
                left: calc(-1 * var(--xc-nest-pad));
                width: 1px;
                background: var(--xc-v2-thread-line);
                pointer-events: none;
                transition: background-color 0.15s ease;
            }
            .xc-v2-nested > .cell[id^="r_"]::after {
                content: "";
                position: absolute;
                top: 0;
                left: calc(-1 * var(--xc-nest-pad));
                width: var(--xc-nest-reach);
                height: 22px;
                box-sizing: border-box;
                border-left: 1px solid var(--xc-v2-thread-line);
                border-bottom: 1px solid var(--xc-v2-thread-line);
                border-bottom-left-radius: 10px;
                pointer-events: none;
                transition: border-color 0.15s ease;
            }
            .xc-v2-nested > .cell[id^="r_"]:hover::before {
                background: var(--xc-v2-thread-line-hot);
            }
            .xc-v2-nested > .cell[id^="r_"]:hover::after {
                border-color: var(--xc-v2-thread-line-hot);
            }

            /* 4. Base64 安静解码条 */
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

            /* 5. 跨页合并提示条 */
            .xc-v2-merge-note {
                padding: 8px 12px;
                font-size: 12px;
                color: var(--color-fade, #94a3b8);
                text-align: center;
                border-top: 1px solid var(--box-border-color, rgba(148, 163, 184, 0.2));
            }

            /* 6. 轻量通知 */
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

    function parseHtml(html) {
        return new DOMParser().parseFromString(html, "text/html");
    }

    function extractNoteId(url) {
        const m = String(url || "").match(/\/notes\/(?:edit\/)?(\d+)/);
        return m ? m[1] : "";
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

    // 2. V2EX 记事本云同步用户标签（与原 V2Next `--用户标签--` 记事本格式完全兼容）
    async function fetchTagNoteId() {
        const res = await fetch("/notes", { credentials: "same-origin" });
        if (!res.ok) return "";
        const doc = parseHtml(await res.text());
        const links = Array.from(doc.querySelectorAll("#Main .box .note_item_title a"));
        const target = links.find(a => (a.textContent || "").includes(TAG_PREFIX));
        return target ? extractNoteId(target.getAttribute("href")) : "";
    }

    async function fetchTagsFromNote(noteId) {
        const res = await fetch(`/notes/edit/${noteId}`, { credentials: "same-origin" });
        if (!res.ok) return null;
        const doc = parseHtml(await res.text());
        const editor = doc.querySelector(".note_editor");
        const rawText = (editor?.value ?? editor?.textContent ?? "").trim();
        if (!rawText || rawText === TAG_PREFIX) return {};
        const idx = rawText.indexOf(TAG_PREFIX);
        const jsonPart = idx >= 0 ? rawText.slice(idx + TAG_PREFIX.length).trim() : rawText;
        if (!jsonPart) return {};
        try {
            return normalizeTagMap(JSON.parse(jsonPart));
        } catch {
            return null;
        }
    }

    async function syncTagsFromNotes(force = false) {
        if (!isLoggedIn()) return false;
        if (!force && tagsNoteId && Date.now() - Number(cachedTagState.updatedAt || 0) < TAG_CACHE_TTL_MS) {
            return true;
        }
        try {
            const noteId = tagsNoteId || await fetchTagNoteId();
            if (!noteId) return false;
            tagsNoteId = noteId;
            const remoteTags = await fetchTagsFromNote(noteId);
            if (remoteTags !== null) {
                userTags = remoteTags;
                persistTagCache();
                refreshAllUserTags();
                return true;
            }
        } catch (err) {
            console.warn("[V2EX Lite] 同步记事本用户标签失败:", err);
        }
        return false;
    }

    async function saveTagsToNotes(nextTags) {
        if (!isLoggedIn()) {
            showToast("请先登录 V2EX 以保存云端标签", true);
            return false;
        }
        const cleaned = normalizeTagMap(nextTags);
        const payload = TAG_PREFIX + JSON.stringify(cleaned);
        try {
            if (!tagsNoteId) {
                tagsNoteId = await fetchTagNoteId();
            }
            if (!tagsNoteId) {
                const form = new FormData();
                form.append("content", payload);
                form.append("parent_id", "0");
                form.append("syntax", "0");
                const created = await fetch("/notes/new", {
                    method: "POST",
                    body: form,
                    credentials: "same-origin"
                });
                const newId = extractNoteId(created.url);
                if (!created.ok || !newId) return false;
                tagsNoteId = newId;
                return true;
            }
            const form = new FormData();
            form.append("content", payload);
            form.append("syntax", "0");
            const edited = await fetch(`/notes/edit/${tagsNoteId}`, {
                method: "POST",
                body: form,
                credentials: "same-origin"
            });
            return edited.ok;
        } catch (err) {
            console.warn("[V2EX Lite] 保存记事本用户标签失败:", err);
            return false;
        }
    }

    // 3. Imgur 第三方反代（支持主动替换 + 加载失败自动兜底）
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

    // 4. 无打扰用户标签（仅对已标记用户显示标签；Alt+点击用户名或悬停楼层右侧「标签」编辑，支持多标签逗号分隔）
    async function promptEditUserTag(username) {
        if (!username) return;
        const curList = userTags[username] || [];
        const next = prompt(`为用户 @${username} 设置标签（多个标签用逗号分隔，留空删除）：`, curList.join(", "));
        if (next === null) return;

        const nextList = Array.from(new Set(
            next.split(/[,，]/).map(s => s.trim()).filter(Boolean)
        ));
        const prevTags = { ...userTags };
        const updatedTags = { ...userTags };
        if (nextList.length) updatedTags[username] = nextList;
        else delete updatedTags[username];

        userTags = updatedTags;
        refreshAllUserTags(username);

        const ok = await saveTagsToNotes(updatedTags);
        if (ok) {
            persistTagCache();
            showToast(nextList.length ? `已同步 @${username} 的标签到 V2EX 记事本` : `已删除 @${username} 的标签`);
        } else {
            userTags = prevTags;
            refreshAllUserTags(username);
            showToast("保存到 V2EX 记事本失败，已还原", true);
        }
    }

    function renderUserTag(anchorEl, username) {
        if (!anchorEl || !username) return;
        const existing = anchorEl.parentElement?.querySelector(`.xc-v2-user-tags[data-user="${CSS.escape(username)}"]`);
        const tags = userTags[username] || [];

        if (!tags.length) {
            if (existing) existing.remove();
            return;
        }

        let wrap = existing;
        if (!wrap) {
            wrap = document.createElement("span");
            wrap.className = "xc-v2-user-tags";
            wrap.dataset.user = username;
            anchorEl.after(wrap);
        }
        wrap.textContent = "";
        for (const tagText of tags) {
            const pill = document.createElement("span");
            pill.className = "xc-v2-user-tag";
            pill.textContent = tagText;
            pill.title = `点击编辑 @${username} 的标签`;
            pill.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                promptEditUserTag(username);
            });
            wrap.appendChild(pill);
        }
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

    // 5. 检测是否已存在 V2EX 官方楼中楼（2026+ .reply-threads-d / .reply-threads-b / .reply-threads-f 共存判断）
    function hasOfficialThreadedReplies() {
        return Boolean(
            document.querySelector(
                '.reply-threads:not(.reply-threads-off), .reply-threads-d, .reply-threads-b, .reply-threads-f, .cell[data-depth], .reply-tree-join, .reply-tree-line, .reply-toggle, .reply-group, .reply_thread, .nested-replies, [data-reply-thread], .cell[id^="r_"] .cell[id^="r_"]'
            )
        );
    }

    // 6. 轻量楼中楼嵌套树重构（按 #楼层号 与 @用户名 就近匹配父回复）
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
            wrap.dataset.depth = String(Math.min(depth, 4));

            for (const child of node.children) {
                wrap.appendChild(child.cell);
                nestedCount += 1;
                attachChildren(child, depth + 1);
            }
            node.cell.classList.add("xc-v2-has-children");
            node.cell.appendChild(wrap);
        };

        for (const node of nodes) {
            if (!node.parent) attachChildren(node, 1);
        }
        return nestedCount;
    }

    // `=`、`+`、`/` 属非单词字符，不能用 `\b` 界定边界；改用字符集前后断言
    const BASE64_TOKEN_RE = /(?<![A-Za-z0-9+/_@-])[A-Za-z0-9+/]{6,}={0,2}(?![A-Za-z0-9+/=_-])/g;
    const BASE64_DECODED_RE = /^[\x20-\x7e\r\n\t\u2000-\u206f\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]+$/;

    function tryDecodeBase64(raw) {
        if (!raw) return null;
        const hasPadding = raw.includes("=");
        if (raw.length < (hasPadding ? 8 : 12)) return null;

        let token = raw;
        const rem = token.length % 4;
        if (rem === 1) return null;
        if (rem > 0) {
            if (hasPadding) return null;
            token += "=".repeat(4 - rem);
        }

        if (!hasPadding && !/[+/]/.test(raw)) {
            if (/^[a-z]+$/.test(raw) || /^[A-Z]+$/.test(raw) || /^\d+$/.test(raw)) return null;
            if (/^[A-Z][a-z]+$/.test(raw) || /^[0-9a-f]+$/i.test(raw)) return null;
        }

        try {
            const bytes = Uint8Array.from(atob(token), c => c.charCodeAt(0));
            const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
            const trimmed = decoded.trim();
            if (trimmed.length >= 3 && BASE64_DECODED_RE.test(decoded)) {
                return trimmed;
            }
        } catch {}
        return null;
    }

    function collectPlainText(container) {
        if (typeof document.createTreeWalker !== "function" || typeof NodeFilter === "undefined") {
            return container.textContent || "";
        }
        const parts = [];
        const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
            const parentEl = node.parentElement;
            if (!parentEl?.closest?.("a, .xc-v2-decode")) {
                parts.push(node.nodeValue || "");
            }
            node = walker.nextNode();
        }
        return parts.join(" ");
    }

    function attachBase64Decoder(container) {
        if (!container || container.querySelector(".xc-v2-decode")) return;
        const text = collectPlainText(container).replace(/https?:\/\/\S+/gi, " ");
        const matches = text.match(BASE64_TOKEN_RE);
        if (!matches) return;

        const decodedItems = [];
        const seen = new Set();
        for (const raw of matches) {
            if (seen.has(raw)) continue;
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

    function createTagIconButton(username) {
        const action = document.createElement("button");
        action.type = "button";
        action.className = "xc-v2-tag-action";
        action.title = `为 @${username} 设置标签（也可 Alt+点击用户名）`;
        action.setAttribute("aria-label", `为 ${username} 设置标签`);
        action.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8.5V3.5a1 1 0 0 1 1-1h5l5.2 5.2a1 1 0 0 1 0 1.4l-3.6 3.6a1 1 0 0 1-1.4 0L2.5 8.5Z"/><circle cx="5.8" cy="5.8" r="0.9" fill="currentColor" stroke="none"/></svg>`;
        action.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            promptEditUserTag(username);
        });
        return action;
    }

    function enhanceReplyCell(cell, opName) {
        if (!cell || cell.dataset.xcV2Enhanced) return;
        cell.dataset.xcV2Enhanced = "1";

        const authorLink = cell.querySelector("strong a.dark");
        const author = authorLink?.textContent?.trim() || "";
        const strongEl = cell.querySelector("strong");

        // V2EX 官方已自带 .badge.op 时不重复插入 OP 徽章
        if (opName && author === opName && !cell.querySelector(".badge.op, .xc-v2-op-badge")) {
            const badge = document.createElement("span");
            badge.className = "xc-v2-op-badge";
            badge.textContent = "OP";
            strongEl?.after(badge);
        }

        if (authorLink && author) {
            renderUserTag(authorLink, author);

            const headerRow = strongEl?.parentElement;
            if (headerRow && !headerRow.querySelector(".xc-v2-tag-action")) {
                const action = createTagIconButton(author);
                const agoEl = headerRow.querySelector("span.ago");
                if (agoEl) agoEl.after(action);
                else headerRow.appendChild(action);
            }
        }

        const replyEl = cell.querySelector(".reply_content");
        if (replyEl) attachBase64Decoder(replyEl);
        rewriteImgurImages(cell);
    }

    function findReplyBox() {
        return (
            document.querySelector("#topic-replies .box") ||
            document.querySelector('#Main .box .cell[id^="r_"]')?.closest(".box") ||
            null
        );
    }

    function getPaginationCells(replyBox) {
        if (!replyBox) return [];
        return Array.from(replyBox.children).filter(
            el => el.classList.contains("cell") && !el.id && el.querySelector(".page_current, .page_normal")
        );
    }

    async function mergeOtherTopicPages(replyBox, opName) {
        if (!replyBox || !config.mergePages) return { mergedPages: 1, totalPages: 1 };

        const pagerCells = getPaginationCells(replyBox);
        if (!pagerCells.length) return { mergedPages: 1, totalPages: 1 };

        const topicMatch = location.pathname.match(/^\/t\/(\d+)/);
        if (!topicMatch) return { mergedPages: 1, totalPages: 1 };
        const topicId = topicMatch[1];

        const curPage = Number(pagerCells[0].querySelector(".page_current")?.textContent?.trim()) || 1;
        const pageNums = new Set([curPage]);
        for (const a of pagerCells[0].querySelectorAll("a.page_normal")) {
            const n = Number(a.textContent?.trim());
            if (Number.isInteger(n) && n >= 1) pageNums.add(n);
        }
        const sortedAllPages = Array.from(pageNums).sort((a, b) => a - b);
        const totalPages = sortedAllPages[sortedAllPages.length - 1] || 1;
        if (totalPages <= 1) return { mergedPages: 1, totalPages: 1 };

        // 限制最大并发拉取页数，避免千层超长贴卡顿或触发限流
        const targetPages = sortedAllPages.slice(0, MAX_MERGE_PAGES);
        const pagesToFetch = targetPages.filter(p => p !== curPage);
        if (!pagesToFetch.length) return { mergedPages: 1, totalPages };

        const results = await Promise.allSettled(
            pagesToFetch.map(async (pageNo) => {
                const res = await fetch(`/t/${topicId}?p=${pageNo}`, { credentials: "same-origin" });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const doc = parseHtml(await res.text());
                const fetchedCells = Array.from(doc.querySelectorAll('#Main .box .cell[id^="r_"]'));
                return { pageNo, cells: fetchedCells };
            })
        );

        const pageMap = new Map();
        pageMap.set(curPage, Array.from(replyBox.querySelectorAll(':scope > .cell[id^="r_"]')));
        for (const item of results) {
            if (item.status === "fulfilled" && item.value.cells.length) {
                pageMap.set(item.value.pageNo, item.value.cells);
            }
        }
        if (pageMap.size <= 1) return { mergedPages: 1, totalPages };

        // 按页序去重：保留当前页已有 DOM 节点不动，仅将前序页插入其前、后续页追加其后
        const curCells = pageMap.get(curPage) || [];
        const seenIds = new Set(curCells.map(c => c.id).filter(Boolean));
        const beforeFrag = document.createDocumentFragment();
        const afterFrag = document.createDocumentFragment();
        let addedCount = 0;

        for (const p of Array.from(pageMap.keys()).sort((a, b) => a - b)) {
            if (p === curPage) continue;
            const targetFrag = p < curPage ? beforeFrag : afterFrag;
            for (const rawCell of pageMap.get(p)) {
                const id = rawCell.id;
                if (!id || seenIds.has(id)) continue;
                seenIds.add(id);
                const cell = document.importNode(rawCell, true);
                enhanceReplyCell(cell, opName);
                targetFrag.appendChild(cell);
                addedCount += 1;
            }
        }
        if (!addedCount) return { mergedPages: 1, totalPages };

        const firstCurCell = curCells[0] || null;
        if (beforeFrag.childNodes.length && firstCurCell && firstCurCell.parentElement === replyBox) {
            replyBox.insertBefore(beforeFrag, firstCurCell);
        }

        const bottomPager = pagerCells.length > 1 ? pagerCells[pagerCells.length - 1] : null;
        const anchor = bottomPager && bottomPager.parentElement === replyBox ? bottomPager : null;
        if (afterFrag.childNodes.length) {
            if (anchor) replyBox.insertBefore(afterFrag, anchor);
            else replyBox.appendChild(afterFrag);
        }

        // 全部页已合并时移除原分页条（同时避免 AutoPager 误触发二次翻页）
        const totalReplyCount = seenIds.size;
        const allMerged = pageMap.size >= totalPages;
        if (allMerged) {
            for (const pc of pagerCells) pc.remove();
            const note = document.createElement("div");
            note.className = "xc-v2-merge-note";
            note.textContent = `已自动合并全部 ${totalPages} 页（共 ${totalReplyCount} 条回复）`;
            replyBox.appendChild(note);
        } else {
            const note = document.createElement("div");
            note.className = "xc-v2-merge-note";
            note.textContent = `已自动合并前 ${pageMap.size} 页（共 ${totalPages} 页，更多回复请点击下方分页）`;
            if (anchor) replyBox.insertBefore(note, anchor);
            else replyBox.appendChild(note);
        }

        return { mergedPages: pageMap.size, totalPages };
    }

    async function enhanceTopicPage() {
        if (!location.pathname.startsWith("/t/")) return;

        const opLink = document.querySelector(".header small.gray a[href^='/member/']");
        const opName = opLink?.textContent?.trim() || "";
        if (opLink && opName) {
            renderUserTag(opLink, opName);
            if (!opLink.parentElement?.querySelector(".xc-v2-tag-action")) {
                opLink.after(createTagIconButton(opName));
            }
        }

        const replyBox = findReplyBox();
        const initialReplies = Array.from(document.querySelectorAll('#Main .box .cell[id^="r_"]'));
        for (const cell of initialReplies) {
            enhanceReplyCell(cell, opName);
        }

        for (const topicBody of document.querySelectorAll(".topic_content")) {
            attachBase64Decoder(topicBody);
        }

        await mergeOtherTopicPages(replyBox, opName);

        const allReplies = replyBox
            ? Array.from(replyBox.querySelectorAll(':scope > .cell[id^="r_"]'))
            : Array.from(document.querySelectorAll('#Main .box .cell[id^="r_"]'));
        const officialDetected = hasOfficialThreadedReplies();
        // 只要检测到官方楼中楼就绝不二次包裹，避免破坏官方 .reply-threads-d > .cell 的定位上下文与树状连线
        if (!officialDetected && config.threadMode !== "flat") {
            buildNestedReplies(allReplies);
        }
    }

    function enhanceTopicList() {
        if (location.pathname.startsWith("/t/")) return;
        for (const a of document.querySelectorAll('.topic_info strong a[href^="/member/"]')) {
            const name = a.textContent?.trim();
            if (name && userTags[name]?.length) renderUserTag(a, name);
        }
    }

    // 7. 所有设置收纳于 Violentmonkey / Tampermonkey 扩展菜单
    function registerMenuCommands() {
        if (typeof GM_registerMenuCommand !== "function") return;

        const modeText = {
            auto: "自动（平铺嵌套 / 官方让位）",
            flat: "关闭（始终使用原生布局）"
        };

        GM_registerMenuCommand(
            `楼中楼模式：${modeText[config.threadMode] || modeText.auto}`,
            () => {
                config.threadMode = config.threadMode === "flat" ? "auto" : "flat";
                saveJson(CFG_KEY, config);
                location.reload();
            }
        );

        GM_registerMenuCommand(
            `跨页合并楼中楼：${config.mergePages ? "已开启" : "已关闭"}`,
            () => {
                config.mergePages = !config.mergePages;
                saveJson(CFG_KEY, config);
                location.reload();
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
            `同步云端用户标签（当前 ${Object.keys(userTags).length} 人 · V2EX 记事本）`,
            async () => {
                const ok = await syncTagsFromNotes(true);
                showToast(
                    ok ? `已从 V2EX 记事本同步 ${Object.keys(userTags).length} 位用户标签` : "未找到云端标签记事本或未登录",
                    !ok
                );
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
    syncTagsFromNotes(false);
})();
