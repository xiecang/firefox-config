// ==UserScript==
// @name           TextLink Lite
// @version        1.0.0
// @author         xiecang
// @homepageURL    https://github.com/xiecang/firefox-config
// @include        main
// @compatibility  Firefox 161
// @description    双击网页中的纯文本 URL 后台新标签页打开（Shift 前台打开，Ctrl/Cmd 当前页打开，Alt 另存为）
// @note           现代精简版，替代旧式 textLink_e10s.uc.js（移除 toSource/旧 XPCOM 依赖，新增安全协议校验与 unload 清理）
// ==/UserScript==

(function () {
    "use strict";

    const MSG_OPEN = "xc_textlink:open";

    const COMMON_TLDS = new Set([
        "com", "net", "org", "io", "dev", "app", "ai", "co", "me", "cc", "tv", "gg", "sh", "im",
        "cn", "jp", "uk", "de", "fr", "ca", "au", "hk", "tw", "sg", "kr", "ru", "eu", "us", "in",
        "edu", "gov", "mil", "info", "biz", "xyz", "top", "site", "online", "tech", "cloud",
        "pro", "moe", "ac", "so", "to", "ly", "be", "ch", "nl", "se", "no", "fi", "es", "it",
        "pl", "cz", "at", "br", "mx", "nz", "id", "my", "th", "vn", "ph", "la", "is", "fm", "am"
    ]);

    function normalizeFullWidth(str) {
        return String(str || "").replace(/[\uff01-\uff5e]/g, ch =>
            String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
        );
    }

    function trimWrappingPunctuation(raw) {
        let s = raw;
        while (s.length && /^[(\[{'`<":;,=（【《「『：，；]/.test(s[0])) {
            s = s.slice(1);
        }
        while (s.length) {
            const last = s[s.length - 1];
            if (/[.,;:!?'"`>\]}。，；：！？、》」』】）]/.test(last)) {
                s = s.slice(0, -1);
                continue;
            }
            if (last === ")") {
                const opens = (s.match(/\(/g) || []).length;
                const closes = (s.match(/\)/g) || []).length;
                if (closes > opens) {
                    s = s.slice(0, -1);
                    continue;
                }
            }
            break;
        }
        return s;
    }

    function normalizeCandidateUrl(raw) {
        const cleaned = trimWrappingPunctuation(normalizeFullWidth(raw).trim());
        if (!cleaned || cleaned.length < 4) return null;

        let candidate = cleaned;
        if (/^(?:h..ps?|ttps?):\/\//i.test(candidate)) {
            candidate = candidate.replace(/^(?:h..p(s?)|ttp(s?)):\/\//i, (_, s1, s2) =>
                `http${(s1 || s2 || "").toLowerCase()}://`
            );
        } else if (!/^(?:https?|ftp):\/\//i.test(candidate)) {
            // Bare domain: require valid hostname + known TLD to avoid opening code identifiers (e.g. obj.length)
            if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?:[:/?#].*)?$/i.test(candidate)) {
                return null;
            }
            const host = candidate.split(/[/:?#]/, 1)[0].toLowerCase();
            const parts = host.split(".");
            const tld = parts[parts.length - 1];
            if (!COMMON_TLDS.has(tld)) return null;
            candidate = `https://${candidate}`;
        }

        try {
            const parsed = new URL(candidate);
            if (!/^(?:https?|ftp):$/.test(parsed.protocol)) return null;
            if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
            return parsed.href;
        } catch {
            return null;
        }
    }

    function extractUrlAtOffset(text, offset) {
        const normalized = normalizeFullWidth(text);
        if (!normalized) return null;
        const pos = Math.max(0, Math.min(Number(offset) || 0, normalized.length));

        const isUrlBoundary = ch => /[\s<>"'`\u3000-\u303f\uff00-\uffef\u4e00-\u9fff]/.test(ch);
        let start = pos;
        while (start > 0 && !isUrlBoundary(normalized[start - 1])) start -= 1;
        let end = pos;
        while (end < normalized.length && !isUrlBoundary(normalized[end])) end += 1;

        const token = normalized.slice(start, end);
        return normalizeCandidateUrl(token);
    }

    // Export pure helpers for unit testing / diagnostics without polluting non-browser scopes
    window.__xcTextLink = { extractUrlAtOffset, normalizeCandidateUrl };

    const FRAME_SCRIPT = `(function () {
        if (globalThis.__xcTextLinkFrameReady) return;
        globalThis.__xcTextLinkFrameReady = true;

        const COMMON_TLDS = new Set(${JSON.stringify(Array.from(COMMON_TLDS))});
        const normalizeFullWidth = ${normalizeFullWidth.toString()};
        const trimWrappingPunctuation = ${trimWrappingPunctuation.toString()};
        const normalizeCandidateUrl = ${normalizeCandidateUrl.toString()};
        const extractUrlAtOffset = ${extractUrlAtOffset.toString()};

        const ALLOWED_TYPES = new Set(["text/html", "text/plain", "application/xml", "application/xhtml+xml"]);

        function isIgnoredTarget(el) {
            if (!el || el.nodeType !== 1) return false;
            return Boolean(el.closest("a[href], button, input, textarea, select, option, [contenteditable=''], [contenteditable='true']"));
        }

        addEventListener("dblclick", (event) => {
            if (event.button !== 0 || event.defaultPrevented) return;
            const target = event.composedTarget || event.originalTarget || event.target;
            const doc = target?.ownerDocument;
            if (!doc || !ALLOWED_TYPES.has(doc.contentType) || doc.designMode === "on") return;
            const el = target.nodeType === 1 ? target : target.parentElement;
            if (isIgnoredTarget(el)) return;

            const win = doc.defaultView;
            const sel = win?.getSelection?.();
            if (!sel || sel.rangeCount === 0) return;

            const range = sel.getRangeAt(0);
            const node = range.startContainer;
            if (!node || node.nodeType !== 3) return;

            const url = extractUrlAtOffset(node.data || "", range.startOffset);
            if (!url) return;

            event.preventDefault();
            sendAsyncMessage(${JSON.stringify(MSG_OPEN)}, {
                url,
                shiftKey: Boolean(event.shiftKey),
                ctrlKey: Boolean(event.ctrlKey),
                metaKey: Boolean(event.metaKey),
                altKey: Boolean(event.altKey)
            });
        }, false);
    })();`;

    function openTextLink(data) {
        if (!data || typeof data.url !== "string" || !/^(?:https?|ftp):\/\//i.test(data.url)) return;
        const url = data.url;
        const nullPrincipal = Services.scriptSecurityManager.createNullPrincipal({});
        const isPrivate = typeof PrivateBrowsingUtils !== "undefined"
            ? PrivateBrowsingUtils.isWindowPrivate(window)
            : false;

        if (data.altKey && typeof saveURL === "function") {
            saveURL(url, null, null, null, true, false, null, null, null, isPrivate, nullPrincipal);
            return;
        }

        const params = {
            noReferrer: true,
            relatedToCurrent: true,
            originPrincipal: nullPrincipal,
            triggeringPrincipal: nullPrincipal,
            isContentWindowPrivate: isPrivate
        };

        if (data.ctrlKey || data.metaKey) {
            openLinkIn(url, "current", params);
        } else if (data.shiftKey) {
            openLinkIn(url, "tab", { ...params, inBackground: false });
        } else {
            openLinkIn(url, "tab", { ...params, inBackground: true });
        }
    }

    const mm = window.messageManager;
    if (!mm) return;

    const onMessage = (msg) => {
        if (msg?.name === MSG_OPEN) openTextLink(msg.data);
    };

    mm.addMessageListener(MSG_OPEN, onMessage);
    mm.loadFrameScript(
        `data:application/javascript;charset=utf-8,${encodeURIComponent(FRAME_SCRIPT)}`,
        true
    );

    window.addEventListener("unload", () => {
        try {
            mm.removeMessageListener(MSG_OPEN, onMessage);
        } catch {}
    }, { once: true });
})();
