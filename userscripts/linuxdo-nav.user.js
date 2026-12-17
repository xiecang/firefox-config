// ==UserScript==
// @name         Linux.do Nav
// @namespace    https://github.com/xiecang/firefox-config
// @version      1.0.0
// @description  Linux.do 键盘快捷浏览导航
// @author       xiecang
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0Ij48ZGVmcz48bGluZWFyR3JhZGllbnQgaWQ9ImJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agb2Zmc2V0PSIwJSIgc3RvcC1jb2xvcj0iIzM4YmRmOCIvPjxzdG9wIG9mZnNldD0iMTAwJSIgc3RvcC1jb2xvcj0iIzAyODRjNyIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHg9IjIiIHk9IjIiIHdpZHRoPSI2MCIgaGVpZ2h0PSI2MCIgcng9IjE0IiBmaWxsPSJ1cmwoI2JnKSIvPjxyZWN0IHg9IjIuNSIgeT0iMi41IiB3aWR0aD0iNTkiIGhlaWdodD0iNTkiIHJ4PSIxMy41IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS1vcGFjaXR5PSIwLjE4Ii8+PHBhdGggZD0iTTE4IDMyaDI2TTM1IDIxbDExIDExLTExIDExIiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iNSIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+PC9zdmc+
// @match        https://linux.do/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    "use strict";

    const LIST_STORAGE_KEY = "xc_ld_last_list";
    const SEEN_STORAGE_KEY = "xc_ld_seen_ids";
    const MAX_SEEN = 80;
    const COOLDOWN_MS = 600;
    const SCROLL_RATIO = 0.8;

    let hudEl = null;
    let hudTimer = null;
    let busy = false;
    let lastTriggerAt = 0;

    function isTopicPath(pathname = location.pathname) {
        return /^\/t\/(?:[^/]+\/)?\d+/.test(pathname);
    }

    function extractTopicId(href) {
        if (!href) return null;
        try {
            const url = new URL(href, location.origin);
            const match = url.pathname.match(/^\/t\/(?:[^/]+\/)?(\d+)/);
            return match ? Number(match[1]) : null;
        } catch {
            return null;
        }
    }

    function isEditable(el) {
        if (!el) return false;
        const tag = el.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
        if (el.isContentEditable) return true;
        return Boolean(el.closest?.('[contenteditable="true"], [role="textbox"]'));
    }

    function showHud(text) {
        if (!hudEl || !hudEl.isConnected) {
            hudEl = document.createElement("div");
            Object.assign(hudEl.style, {
                position: "fixed",
                top: "18px",
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: "2147483647",
                maxWidth: "70vw",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                padding: "6px 14px",
                borderRadius: "999px",
                background: "rgba(18, 18, 22, 0.86)",
                color: "#fff",
                fontSize: "13px",
                fontWeight: "600",
                fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
                pointerEvents: "none",
                opacity: "0",
                transition: "opacity 0.16s ease"
            });
            document.documentElement.appendChild(hudEl);
        }
        hudEl.textContent = text;
        hudEl.style.opacity = "1";
        clearTimeout(hudTimer);
        hudTimer = setTimeout(() => {
            if (hudEl) hudEl.style.opacity = "0";
        }, 1400);
    }

    function loadSeenIds() {
        try {
            const raw = sessionStorage.getItem(SEEN_STORAGE_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr.filter(n => Number.isInteger(n)) : [];
        } catch {
            return [];
        }
    }

    function rememberSeenId(id) {
        if (!Number.isInteger(id)) return;
        const next = loadSeenIds().filter(item => item !== id);
        next.push(id);
        while (next.length > MAX_SEEN) next.shift();
        try {
            sessionStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(next));
        } catch {}
    }

    function rememberListPath() {
        if (isTopicPath()) return;
        try {
            sessionStorage.setItem(LIST_STORAGE_KEY, location.pathname + location.search);
        } catch {}
    }

    function getLastListPath() {
        try {
            const saved = sessionStorage.getItem(LIST_STORAGE_KEY);
            if (saved && saved.startsWith("/") && !isTopicPath(saved)) {
                return saved;
            }
        } catch {}
        return "/unread";
    }

    function pickRandom(items) {
        if (!items.length) return null;
        return items[Math.floor(Math.random() * items.length)];
    }

    function findUnreadDomCandidates(excludeIds) {
        const rows = Array.from(document.querySelectorAll("tr.topic-list-item, .topic-list-item"));
        const fresh = [];
        const fallback = [];
        for (const row of rows) {
            const link = row.querySelector("a.title.raw-topic-link, a.raw-topic-link");
            if (!link || !link.getAttribute("href")) continue;
            const id = extractTopicId(link.href);
            if (!id) continue;

            const hasUnreadBadge = Boolean(
                row.querySelector(".badge-notification.unread-posts, .badge-notification.new-topic")
            );
            const isUnseen = row.classList.contains("unseen-topic") || !row.classList.contains("visited");
            if (!hasUnreadBadge && !isUnseen) continue;

            const item = { id, link, title: (link.textContent || "").trim() };
            if (!excludeIds.has(id)) {
                fresh.push(item);
            } else {
                fallback.push(item);
            }
        }
        return fresh.length ? fresh : fallback;
    }

    function isUnreadTopicJson(topic, strictUnread) {
        if (!topic || !Number.isInteger(topic.id) || topic.archived) return false;
        if (strictUnread) {
            return (
                topic.unseen === true ||
                (typeof topic.unread_posts === "number" && topic.unread_posts > 0) ||
                topic.last_read_post_number == null
            );
        }
        return true;
    }

    function buildTopicPath(topic) {
        const slug = topic.slug || "topic";
        const lastRead = topic.last_read_post_number;
        const highest = topic.highest_post_number || 0;
        if (Number.isInteger(lastRead) && lastRead > 0 && lastRead < highest) {
            return `/t/${slug}/${topic.id}/${lastRead + 1}`;
        }
        return `/t/${slug}/${topic.id}`;
    }

    async function fetchUnreadCandidate(excludeIds, currentId) {
        const sources = [
            { url: "/unread.json", strict: false },
            { url: "/new.json", strict: false },
            { url: "/latest.json", strict: true }
        ];

        let fallbackTopic = null;
        for (const source of sources) {
            const res = await fetch(source.url, {
                credentials: "same-origin",
                headers: { Accept: "application/json" }
            });
            if (res.status === 429) {
                throw new Error("RATE_LIMIT");
            }
            if (!res.ok) continue;

            const data = await res.json();
            const topics = data?.topic_list?.topics;
            if (!Array.isArray(topics)) continue;

            const unread = topics.filter(
                topic => topic.id !== currentId && isUnreadTopicJson(topic, source.strict)
            );
            const fresh = unread.filter(topic => !excludeIds.has(topic.id));
            if (fresh.length) {
                return pickRandom(fresh);
            }
            if (!fallbackTopic && unread.length) {
                fallbackTopic = pickRandom(unread);
            }
        }
        return fallbackTopic;
    }

    async function openRandomUnreadTopic() {
        const now = Date.now();
        if (busy || now - lastTriggerAt < COOLDOWN_MS) return;
        busy = true;
        lastTriggerAt = now;

        try {
            rememberListPath();
            const currentId = extractTopicId(location.href);
            const excludeIds = new Set(loadSeenIds());
            if (currentId) excludeIds.add(currentId);

            if (!isTopicPath()) {
                const domCandidates = findUnreadDomCandidates(excludeIds);
                const picked = pickRandom(domCandidates);
                if (picked) {
                    rememberSeenId(picked.id);
                    showHud(picked.title ? `打开：${picked.title}` : `打开主题 #${picked.id}`);
                    picked.link.click();
                    return;
                }
            }

            showHud("正在获取未读帖子…");
            const topic = await fetchUnreadCandidate(excludeIds, currentId);
            if (!topic) {
                showHud("暂无未读帖子");
                return;
            }

            rememberSeenId(topic.id);
            showHud(topic.title ? `打开：${topic.title}` : `打开主题 #${topic.id}`);
            location.assign(buildTopicPath(topic));
        } catch (err) {
            if (err && err.message === "RATE_LIMIT") {
                showHud("请求受限，请稍后再试");
            } else {
                showHud("获取未读列表失败");
            }
        } finally {
            busy = false;
        }
    }

    function scrollViewport(direction) {
        const step = Math.max(200, Math.round(window.innerHeight * SCROLL_RATIO));
        if (direction > 0) {
            const doc = document.documentElement;
            const remaining = doc.scrollHeight - (window.scrollY + window.innerHeight);
            if (remaining <= 24) {
                showHud("已到底部 · Alt+N 下一篇 / Alt+B 返回");
                return;
            }
            window.scrollBy({ top: step, behavior: "smooth" });
        } else {
            if (window.scrollY <= 8) {
                showHud("已到顶部");
                return;
            }
            window.scrollBy({ top: -step, behavior: "smooth" });
        }
    }

    function findSpaLink(targetPath) {
        for (const a of document.querySelectorAll("a[href]")) {
            if (a.getAttribute("href") === targetPath) return a;
        }
        return null;
    }

    function navigateToPath(targetPath) {
        const spaLink = findSpaLink(targetPath);
        if (spaLink) {
            spaLink.click();
            return;
        }
        location.assign(targetPath);
    }

    function returnToList() {
        if (!isTopicPath()) {
            showHud("已在列表页");
            return;
        }
        const target = getLastListPath();
        showHud(`返回 ${target}`);
        const spaLink = findSpaLink(target);
        if (spaLink) {
            spaLink.click();
            return;
        }
        if (window.history.length > 1 && document.referrer.startsWith(location.origin)) {
            try {
                const refUrl = new URL(document.referrer);
                if (!isTopicPath(refUrl.pathname)) {
                    window.history.back();
                    return;
                }
            } catch {}
        }
        location.assign(target);
    }

    function onKeydown(event) {
        if (!event || event.isTrusted === false || event.repeat) return;
        if (event.isComposing || event.keyCode === 229) return;
        if (event.getModifierState?.("AltGraph")) return;
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (isEditable(event.target)) return;

        switch (event.code) {
            case "KeyN":
                event.preventDefault();
                event.stopImmediatePropagation();
                openRandomUnreadTopic();
                break;
            case "KeyJ":
                event.preventDefault();
                event.stopImmediatePropagation();
                scrollViewport(1);
                break;
            case "KeyK":
                event.preventDefault();
                event.stopImmediatePropagation();
                scrollViewport(-1);
                break;
            case "KeyB":
                event.preventDefault();
                event.stopImmediatePropagation();
                returnToList();
                break;
            case "KeyU":
                event.preventDefault();
                event.stopImmediatePropagation();
                showHud("前往 /unread");
                navigateToPath("/unread");
                break;
            default:
                break;
        }
    }

    rememberListPath();
    window.addEventListener("popstate", rememberListPath);
    window.addEventListener("keydown", onKeydown, true);
})();
