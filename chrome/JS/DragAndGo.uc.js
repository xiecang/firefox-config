// ==UserScript==
// @name           DragAndGo.uc.js
// @version        2026.12.18.3
// @author         Dumby, Ryan, xiecang
// @include        main
// @compatibility  Firefox 162
// @description    轻量跨平台超级拖拽（父进程通用监听，起点→终点向量方向，支持上下左右与斜向扩展、站点 Favicon 正向拖拽预览与无效动作说明；兼容 macOS + Windows）
// @note           2026-12-18 修复 macOS 松手时 draggingExited 触发的视口内 dragleave(relatedTarget=null) 误清 lastInsideViewport 导致 EndAsStale 兜底失效，并关闭 mozShowFailAnimation 消除回弹竞争
// @note           2026-12-18 兼容 macOS Firefox 162 nsDragSession::EndAsStale() 误标 mozUserCancelled 且坐标归零到窗口原点 (mozInnerScreenX/Y) 导致松手不执行的问题
// @note           2026-12-18 升级为父进程 gBrowser.tabpanels 通用拖拽架构（原生覆盖所有网页、跨源 OOP iframe、Shadow DOM、PDF 与内部页，移除内容侧 dragover/drop 劫持；正向拖拽预览完全解耦为可选视觉增强）
// @note           2026-12-17 修复快速轻拖与跨源 iframe 静默失效（补齐 dragenter 与 system-group 监听、统一屏幕坐标系避免 Bug 505521 坐标混用、修正页面残留选区误劫持链接、补全 URI 回退与容器 principal）
// @note           2026-12-14 参照 GlitterDrag 极简向量模型重构：移除折线状态机与重复分类代码，保留核心能力 + 链接↙历史快照，新增无效动作提示
// ==/UserScript==

(function () {
    "use strict";

    const VERSION = "2026.12.18.3";
    const STYLE_ID = "uc-drag-go-style";
    const TOOLTIP_ID = "uc-drag-go-tooltip";
    const TOOLTIP_HIDE_MS = 1600;
    const MIN_DISTANCE = 20;
    const DIAGONAL_DISTANCE = 36;

    const isZh = () => /^zh\b/i.test(Services.locale?.appLocaleAsBCP47 || "");
    const isMac = () => Services.appinfo?.OS === "Darwin";

    const IMAGE_LINK_RE = /^(?:https?:)?\/\/[^\s"'<>]+\.(?:png|jpe?g|gif|svg|avif|webp)(?:[?#][^\s"'<>]*)?$/i;
    const TEXT_LINK_RE = /^(?:(?:https?|ftp):\/\/[^\s]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|io|dev|app|ai|co|me|cc|cn|jp|uk|de|fr|hk|tw|sg|edu|gov|xyz|top|site|cloud|moe|pro)(?:[:/?#][^\s]*)?)$/i;
    const HTTP_FTP_RE = /^(?:https?|ftp):\/\//i;
    const DIR_ARROWS = { U: "↑", D: "↓", L: "←", R: "→", UR: "↗", UL: "↖", DR: "↘", DL: "↙" };

    // Pure start->end vector direction: generous 60deg cardinal cones + deliberate 30deg diagonal cones
    function calcDirection(dx, dy) {
        const dist = Math.hypot(dx, dy);
        if (dist < MIN_DISTANCE) {
            return { dir: "", cardinal: "", dist, tooShort: true };
        }
        const angle = (Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360;
        let cardinal = "R";
        if (angle >= 45 && angle < 135) cardinal = "U";
        else if (angle >= 135 && angle < 225) cardinal = "L";
        else if (angle >= 225 && angle < 315) cardinal = "D";

        let diagonal = "";
        if (dist >= DIAGONAL_DISTANCE) {
            if (angle >= 30 && angle < 60) diagonal = "UR";
            else if (angle >= 120 && angle < 150) diagonal = "UL";
            else if (angle >= 210 && angle < 240) diagonal = "DL";
            else if (angle >= 300 && angle < 330) diagonal = "DR";
        }
        return { dir: diagonal || cardinal, cardinal, dist, tooShort: false };
    }

    function formatDir(dir, mods = {}) {
        const prefix = [];
        if (mods.shiftKey) prefix.push("⇧");
        if (mods.ctrlKey || mods.metaKey) prefix.push(isMac() ? "⌘" : "Ctrl+");
        return prefix.join("") + (DIR_ARROWS[dir] || String(dir || ""));
    }

    function formatMarkdownLink(title, url) {
        const cleanUrl = String(url || "").trim();
        const rawTitle = String(title || "").replace(/\s+/g, " ").trim();
        const safeTitle = (rawTitle || cleanUrl).replace(/([\[\]])/g, "\\$1");
        return `[${safeTitle}](${cleanUrl})`;
    }

    function getRules(zh) {
        return {
            link: [
                { dir: "U", label: zh ? "前台新标签打开链接" : "Open Link (Foreground)", action: "open", where: "tab" },
                { dir: "R", label: zh ? "后台新标签打开链接" : "Open Link (Background)", action: "open", where: "tabshifted" },
                { dir: "D", label: zh ? "当前标签打开链接" : "Open Link (Current)", action: "open", where: "current" },
                { dir: "L", label: zh ? "复制 Markdown 链接" : "Copy Markdown Link", action: "copyMarkdown" },
                { dir: "L", shift: true, label: zh ? "复制链接地址" : "Copy Link URL", action: "copy" },
                { dir: "DL", label: zh ? "查看网页历史快照" : "Open Web Archive Snapshot", action: "archive" }
            ],
            text: [
                { dir: "U", label: zh ? "前台搜索文本" : "Search Text (Foreground)", action: "search", where: "tab" },
                { dir: "R", label: zh ? "后台搜索文本" : "Search Text (Background)", action: "search", where: "tabshifted" },
                { dir: "U", shift: true, label: zh ? "后台搜索文本" : "Search Text (Background)", action: "search", where: "tabshifted" },
                { dir: "D", label: zh ? "站内搜索（新标签）" : "Site Search (New Tab)", action: "siteSearch", where: "tab" },
                { dir: "D", accel: true, label: zh ? "站内搜索（当前页）" : "Site Search (Current)", action: "siteSearch", where: "current" },
                { dir: "L", label: zh ? "复制选中文本" : "Copy Text", action: "copy" }
            ],
            image: [
                { dir: "U", label: zh ? "前台新标签打开图片" : "Open Image (Foreground)", action: "open", where: "tab" },
                { dir: "R", label: zh ? "后台新标签打开图片" : "Open Image (Background)", action: "open", where: "tabshifted" },
                { dir: "D", label: zh ? "另存图片" : "Save Image", action: "saveUrl" },
                { dir: "L", label: zh ? "复制图片链接" : "Copy Image URL", action: "copy" }
            ]
        };
    }

    function matchRule(rules, type, dir, { shiftKey = false, ctrlKey = false, metaKey = false, cardinal = "" } = {}) {
        const list = rules[type] || [];
        const accel = Boolean(ctrlKey || metaKey);
        const findFor = (d) => list.find(r =>
            r.dir === d &&
            Boolean(r.shift) === Boolean(shiftKey) &&
            Boolean(r.accel) === accel
        ) || null;
        return findFor(dir) || (cardinal && cardinal !== dir ? findFor(cardinal) : null);
    }

    function describeInvalidState(type, dir, mods, reason, zh, dropped = false) {
        const typeNames = zh
            ? { link: "链接", text: "文本", image: "图片" }
            : { link: "Link", text: "Text", image: "Image" };
        if (reason === "short") {
            return dropped
                ? (zh ? "拖拽距离过短 · 已取消" : "Drag too short · Cancelled")
                : (zh ? "距离过短 · 继续拖动或松手取消" : "Drag farther · Release to cancel");
        }
        const gesture = formatDir(dir, mods);
        const target = typeNames[type] || (zh ? "该对象" : "Item");
        const hasMod = Boolean(mods?.shiftKey || mods?.ctrlKey || mods?.metaKey);
        if (dropped) {
            return zh
                ? `${gesture} ${target}未绑定操作 · 已取消`
                : `${gesture} No action for ${target.toLowerCase()} · Cancelled`;
        }
        return zh
            ? `${gesture} ${target}未绑定该${hasMod ? "组合" : "方向"} · 松手取消`
            : `${gesture} Unbound for ${target.toLowerCase()} · Release to cancel`;
    }

    function safeGetData(dt, type) {
        if (!dt || typeof dt.getData !== "function") return "";
        try {
            return String(dt.getData(type) || "");
        } catch {
            return "";
        }
    }

    function normalizeHttpUrl(raw, base = "") {
        const s = String(raw || "").trim();
        if (!s) return "";
        if (s.startsWith("//")) return "https:" + s;
        if (HTTP_FTP_RE.test(s)) return s;
        if (base && HTTP_FTP_RE.test(base)) {
            try {
                const resolved = new URL(s, base).href;
                return HTTP_FTP_RE.test(resolved) ? resolved : "";
            } catch {}
        }
        return "";
    }

    function extractAnchorTitle(anchorEl) {
        if (!anchorEl) return "";
        const heading = anchorEl.querySelector?.("h1, h2, h3, h4");
        const headingText = (heading?.textContent || "").replace(/\s+/g, " ").trim();
        if (headingText) return headingText;
        const lines = String(anchorEl.textContent || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        if (lines.length) return lines[0];
        return String(anchorEl.getAttribute?.("title") || anchorEl.getAttribute?.("aria-label") || "")
            .replace(/\s+/g, " ")
            .trim();
    }

    function parseDragHtml(html, DOMParserCtor) {
        if (!html || typeof DOMParserCtor !== "function") return { anchorEl: null, imgEl: null };
        try {
            const doc = new DOMParserCtor().parseFromString(html, "text/html");
            return {
                anchorEl: doc?.querySelector?.("a[href]") || null,
                imgEl: doc?.querySelector?.("img[src]") || null
            };
        } catch {
            return { anchorEl: null, imgEl: null };
        }
    }

    function resolveDataTransferPayload(dt, { accel = false, DOMParserCtor = globalThis.DOMParser } = {}) {
        if (!dt) return null;
        if (typeof dt.mozItemCount === "number" && dt.mozItemCount === 0) return null;
        if (dt.files?.length > 0) return null;

        const mozUrlData = safeGetData(dt, "text/x-moz-url-data").trim();
        const mozUrl = safeGetData(dt, "text/x-moz-url").trim();
        const mozUrlDesc = safeGetData(dt, "text/x-moz-url-desc").trim();
        const uriList = safeGetData(dt, "text/uri-list")
            .split(/\r?\n/)
            .map(s => s.trim())
            .find(s => s && !s.startsWith("#")) || "";
        const promiseUrl = safeGetData(dt, "application/x-moz-file-promise-url").trim();
        const dragHtml = safeGetData(dt, "text/html").trim();
        const plainText = safeGetData(dt, "text/plain").trim();

        let mozRawUrl = "";
        let mozRawTitle = "";
        if (mozUrl) {
            const parts = mozUrl.split(/\r?\n/);
            mozRawUrl = (parts[0] || "").trim();
            mozRawTitle = (parts[1] || "").trim();
        }

        const primaryUrl = mozUrlData || mozRawUrl || uriList;
        if (primaryUrl) {
            if (/^javascript:/i.test(primaryUrl)) return null;
            const { anchorEl, imgEl } = parseDragHtml(dragHtml, DOMParserCtor);
            const imgSrc = imgEl?.getAttribute?.("src") || "";

            // Standalone image (including extensionless CDN URLs)
            if (!anchorEl && (imgEl || promiseUrl || IMAGE_LINK_RE.test(primaryUrl))) {
                const resolvedImg = normalizeHttpUrl(promiseUrl || primaryUrl || imgSrc);
                if (resolvedImg) return { type: "image", value: resolvedImg, linkText: "" };
            }

            // Image wrapped in a link: Ctrl/Cmd switches target from link to image
            if (anchorEl && imgEl && accel) {
                const resolvedImg = normalizeHttpUrl(promiseUrl || imgSrc || primaryUrl, primaryUrl);
                if (resolvedImg) return { type: "image", value: resolvedImg, linkText: "" };
            }

            const resolvedUrl = normalizeHttpUrl(primaryUrl);
            if (resolvedUrl) {
                const linkText = extractAnchorTitle(anchorEl) || mozUrlDesc || mozRawTitle || resolvedUrl;
                return { type: "link", value: resolvedUrl, linkText };
            }
        }

        if (!plainText) return null;
        if (IMAGE_LINK_RE.test(plainText)) {
            return { type: "image", value: normalizeHttpUrl(plainText), linkText: "" };
        }
        if (TEXT_LINK_RE.test(plainText)) {
            const normalized = HTTP_FTP_RE.test(plainText) ? plainText : "https://" + plainText;
            return { type: "link", value: normalized, linkText: plainText };
        }
        return { type: "text", value: plainText, linkText: "" };
    }

    function pickCoordSpace(event) {
        return (event.screenX || event.screenY) ? "screen" : "client";
    }

    function readCoords(event, space) {
        if (space === "screen") {
            return (event.screenX || event.screenY) ? { x: event.screenX, y: event.screenY } : null;
        }
        return (event.clientX || event.clientY) ? { x: event.clientX, y: event.clientY } : null;
    }

    function isInsideBrowserViewport(pos, coordSpace, sourceBrowser, win = window) {
        if (!pos) return true;
        const rect = typeof sourceBrowser?.getBoundingClientRect === "function"
            ? sourceBrowser.getBoundingClientRect()
            : null;
        const hasRect = Boolean(rect && rect.width > 0 && rect.height > 0);

        if (coordSpace === "screen") {
            const wx = Number(win?.mozInnerScreenX);
            const wy = Number(win?.mozInnerScreenY);
            if (Number.isFinite(wx) && Number.isFinite(wy)) {
                if (hasRect) {
                    const left = wx + rect.left;
                    const top = wy + rect.top;
                    return pos.x >= left && pos.y >= top &&
                        pos.x <= left + rect.width && pos.y <= top + rect.height;
                }
                const w = Number(win?.innerWidth) || 0;
                const h = Number(win?.innerHeight) || 0;
                if (w > 0 && h > 0) {
                    return pos.x >= wx && pos.y >= wy && pos.x <= wx + w && pos.y <= wy + h;
                }
            }
            return true;
        }

        if (hasRect) {
            return pos.x >= rect.left && pos.y >= rect.top &&
                pos.x <= rect.left + rect.width && pos.y <= rect.top + rect.height;
        }
        const w = Number(win?.innerWidth) || 0;
        const h = Number(win?.innerHeight) || 0;
        return pos.x >= 0 && pos.y >= 0 && (!w || pos.x <= w) && (!h || pos.y <= h);
    }

    function isEditableElement(node) {
        const el = node && node.nodeType === 1 ? node : node?.parentElement;
        return Boolean(el?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true']"));
    }

    function isWindowOriginPoint(event, coordSpace, win = window) {
        if (!event || coordSpace !== "screen") return false;
        const wx = Number(win?.mozInnerScreenX);
        const wy = Number(win?.mozInnerScreenY);
        if (!Number.isFinite(wx) || !Number.isFinite(wy)) return false;
        return Math.abs(event.screenX - wx) <= 1 && Math.abs(event.screenY - wy) <= 1;
    }

    // Gecko macOS nsDragSession::EndAsStale() (widget/cocoa/nsDragService.mm) leaves mEndDragPoint at (0,0)
    // -> screen=(mozInnerScreenX, mozInnerScreenY) and forces mozUserCancelled=true even on a normal release.
    function isStaleMacDragEnd(event, state, win = window) {
        if (!event || !state) return false;
        if (!event.dataTransfer?.mozUserCancelled || state.escapedByUser) return false;
        if (!state.hadDragOver || !state.lastInsideViewport) return false;
        return isWindowOriginPoint(event, state.coordSpace, win);
    }

    window.__xcDragAndGo = {
        version: VERSION,
        calcDirection,
        matchRule,
        getRules,
        formatDir,
        formatMarkdownLink,
        describeInvalidState,
        resolveDataTransferPayload,
        isInsideBrowserViewport,
        isStaleMacDragEnd
    };

    // Optional visual-only content hook: draws a crisp HiDPI upright favicon card on dragstart (bypasses Bug 1999505).
    // Completely decoupled from drag tracking/execution so OOP iframes, PDFs, and internal pages still work via parent listeners.
    const PREVIEW_FRAME_SCRIPT = `(function () {
        if (globalThis.__xcDragGoPreviewReady) return;
        globalThis.__xcDragGoPreviewReady = true;

        function isEditable(node) {
            const el = node && node.nodeType === 1 ? node : node?.parentElement;
            return Boolean(el?.closest?.("input, textarea, select, [contenteditable=''], [contenteditable='true']"));
        }

        function isCustomDraggableWidget(el) {
            if (!el || el.nodeType !== 1) return false;
            const nearest = el.closest("a[href], img[src], [draggable='true']");
            if (!nearest) return false;
            return nearest.tagName !== "A" && nearest.tagName !== "IMG";
        }

        function extractCleanLinkTitle(linkEl) {
            const heading = linkEl.querySelector?.("h1, h2, h3, h4");
            const headingText = (heading?.innerText || heading?.textContent || "").replace(/\\s+/g, " ").trim();
            if (headingText) return headingText;
            const lines = String(linkEl.innerText || "").split(/\\r?\\n/).map(s => s.trim()).filter(Boolean);
            if (lines.length) return lines[0];
            return (linkEl.getAttribute("title") || linkEl.getAttribute("aria-label") || linkEl.textContent || "")
                .replace(/\\s+/g, " ")
                .trim();
        }

        function findLinkIconElement(linkEl) {
            if (!linkEl || linkEl.nodeType !== 1) return null;
            const isLoadedIcon = (img, maxVisual) => {
                if (!img || !img.complete || !(img.naturalWidth > 0) || !(img.naturalHeight > 0)) return false;
                const nw = img.naturalWidth;
                const nh = img.naturalHeight;
                if (Math.max(nw / nh, nh / nw) > 1.6) return false;
                const rect = img.getBoundingClientRect?.();
                const w = rect?.width || nw;
                const h = rect?.height || nh;
                return w > 0 && h > 0 && Math.max(w, h) <= maxVisual;
            };
            const innerIcon = Array.from(linkEl.querySelectorAll?.("img") || []).find(img => isLoadedIcon(img, 48));
            if (innerIcon) return innerIcon;
            const parent = linkEl.parentElement;
            if (parent && parent.querySelectorAll?.("a[href]")?.length <= 2) {
                const siblingIcon = Array.from(parent.querySelectorAll?.("img") || [])
                    .find(img => isLoadedIcon(img, 36));
                if (siblingIcon) return siblingIcon;
            }
            return null;
        }

        function setUprightDragImage(event) {
            const dt = event?.dataTransfer;
            if (!dt || typeof dt.setDragImage !== "function") return;
            const target = event.composedTarget || event.originalTarget || event.target;
            const el = target && target.nodeType === 1 ? target : target?.parentElement;
            if (isEditable(target) || isCustomDraggableWidget(el)) return;

            const imgEl = el?.closest?.("img[src]") || null;
            const linkEl = el?.closest?.("a[href]") || null;
            if (imgEl && (!linkEl || event.ctrlKey || event.metaKey)) return;

            const doc = (target && target.nodeType === 9 ? target : target?.ownerDocument) || content?.document;
            const win = doc?.defaultView || content;
            if (!doc) return;

            const selected = (win?.getSelection?.()?.toString?.() || "").trim();
            let primary = "";
            let secondary = "";
            let iconEl = null;

            if (linkEl && linkEl.href && !/^javascript:/i.test(linkEl.href)) {
                primary = (extractCleanLinkTitle(linkEl) || linkEl.href).replace(/\\s+/g, " ").trim();
                try {
                    const u = new URL(linkEl.href);
                    secondary = u.hostname.replace(/^www\\./i, "") + (u.pathname !== "/" ? u.pathname : "");
                } catch {
                    secondary = linkEl.href;
                }
                iconEl = findLinkIconElement(linkEl);
            } else if (selected) {
                primary = selected.replace(/\\s+/g, " ").trim();
            } else {
                return;
            }
            if (!primary) return;

            try {
                const dark = Boolean(win?.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
                // Gecko Bug 1907668: DrawDragForImage treats canvas pixel dimensions as device pixels
                const dpr = Math.max(1, Math.min(3, Number(win?.devicePixelRatio) || 1));
                const fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
                const maxW = iconEl ? 324 : 300;
                const padX = 12;
                const iconOuter = 26;
                const iconGap = 10;
                const textX = iconEl ? (padX + iconOuter + iconGap) : padX;

                const canvas = doc.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
                const ctx = canvas.getContext("2d");
                if (!ctx) return;

                const truncate = (str, font, limitW) => {
                    ctx.font = font;
                    if (ctx.measureText(str).width <= limitW) return str;
                    let s = str;
                    while (s.length > 1 && ctx.measureText(s + "…").width > limitW) s = s.slice(0, -1);
                    return s + "…";
                };

                const titleFont = "600 13px " + fontFamily;
                const subFont = "400 11px " + fontFamily;
                const availW = maxW - textX - padX;
                const line1 = truncate(primary, titleFont, availW);
                const line2 = secondary ? truncate(secondary, subFont, availW) : "";

                ctx.font = titleFont;
                const w1 = ctx.measureText(line1).width;
                ctx.font = subFont;
                const w2 = line2 ? ctx.measureText(line2).width : 0;
                const boxW = Math.min(maxW, Math.max(iconEl ? 132 : 96, Math.ceil(textX + Math.max(w1, w2) + padX)));
                const boxH = line2 ? (iconEl ? 48 : 46) : (iconEl ? 38 : 32);

                canvas.width = Math.round(boxW * dpr);
                canvas.height = Math.round(boxH * dpr);
                ctx.scale(dpr, dpr);

                const r = 10;
                ctx.beginPath();
                ctx.moveTo(r + 0.5, 0.5);
                ctx.arcTo(boxW - 0.5, 0.5, boxW - 0.5, boxH - 0.5, r);
                ctx.arcTo(boxW - 0.5, boxH - 0.5, 0.5, boxH - 0.5, r);
                ctx.arcTo(0.5, boxH - 0.5, 0.5, 0.5, r);
                ctx.arcTo(0.5, 0.5, boxW - 0.5, 0.5, r);
                ctx.closePath();
                ctx.fillStyle = dark ? "rgba(30, 32, 38, 0.94)" : "rgba(255, 255, 255, 0.96)";
                ctx.fill();
                ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.14)";
                ctx.lineWidth = 1;
                ctx.stroke();

                if (iconEl) {
                    const cx = padX + iconOuter / 2;
                    const cy = boxH / 2;
                    const outerR = iconOuter / 2;
                    ctx.save();
                    ctx.beginPath();
                    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
                    ctx.fillStyle = dark ? "rgba(255, 255, 255, 0.08)" : "rgba(15, 23, 42, 0.05)";
                    ctx.fill();
                    ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.10)";
                    ctx.lineWidth = 1;
                    ctx.stroke();

                    ctx.beginPath();
                    ctx.arc(cx, cy, outerR - 2, 0, Math.PI * 2);
                    ctx.clip();
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = "high";
                    try {
                        const nw = iconEl.naturalWidth || 16;
                        const nh = iconEl.naturalHeight || 16;
                        const scale = Math.min(18 / nw, 18 / nh);
                        ctx.drawImage(iconEl, cx - nw * scale / 2, cy - nh * scale / 2, nw * scale, nh * scale);
                    } catch {}
                    ctx.restore();
                }

                ctx.textBaseline = "middle";
                ctx.font = titleFont;
                ctx.fillStyle = dark ? "#f3f4f6" : "#111827";
                ctx.fillText(line1, textX, line2 ? (iconEl ? 17 : 16) : boxH / 2);

                if (line2) {
                    ctx.font = subFont;
                    ctx.fillStyle = dark ? "#9ca3af" : "#64748b";
                    ctx.fillText(line2, textX, iconEl ? 34 : 33);
                }

                dt.setDragImage(canvas, 14, Math.round(boxH / 2));
            } catch {}
        }

        addEventListener("dragstart", (event) => {
            if (event.defaultPrevented) return;
            setUprightDragImage(event);
        }, { mozSystemGroup: true });
    })();`;

    const TOOLTIP_CSS = `
        #${TOOLTIP_ID} {
            position: fixed;
            left: 50%;
            bottom: 26px;
            transform: translateX(-50%);
            z-index: 2147483647;
            pointer-events: none;
            padding: 6px 14px;
            border-radius: 999px;
            font: 500 12.5px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            background: light-dark(rgba(24, 26, 31, 0.88), rgba(242, 244, 248, 0.92));
            color: light-dark(#f8fafc, #111317);
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.22);
            opacity: 0;
            transition: opacity 110ms ease;
            white-space: nowrap;
        }
        #${TOOLTIP_ID}[data-visible="true"] {
            opacity: 1;
        }
        #${TOOLTIP_ID}[data-muted="true"] {
            background: light-dark(rgba(71, 85, 105, 0.88), rgba(203, 213, 225, 0.90));
            color: light-dark(#f8fafc, #0f172a);
        }
        #${TOOLTIP_ID}[data-error="true"] {
            background: #991b1b;
            color: #fef2f2;
        }
    `;

    function getSearchService() {
        try {
            const mod = ChromeUtils.importESModule("moz-src:///toolkit/components/search/SearchService.sys.mjs");
            if (mod?.SearchService) return mod.SearchService;
        } catch {}
        return Services.search;
    }

    async function searchText(term, where, extra = {}) {
        const query = String(term || "").trim();
        if (!query) return;
        let url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
        let postData = null;
        try {
            const searchSvc = getSearchService();
            if (typeof searchSvc?.init === "function" && !searchSvc.isInitialized) {
                await searchSvc.init();
            }
            const engine = typeof searchSvc?.getDefault === "function"
                ? await searchSvc.getDefault()
                : searchSvc?.defaultEngine;
            const submission = engine?.getSubmission?.(query);
            if (submission?.uri?.spec) {
                url = submission.uri.spec;
                postData = submission.postData || null;
            }
        } catch {}
        openTargetUrl(url, where, { ...extra, postData });
    }

    function openTargetUrl(url, where = "tab", extra = {}) {
        if (!url || !HTTP_FTP_RE.test(url)) return null;
        const { postData = null, sourceBrowser = null } = extra;
        const browser = sourceBrowser || window.gBrowser?.selectedBrowser;
        const isPrivate = typeof PrivateBrowsingUtils !== "undefined"
            ? PrivateBrowsingUtils.isWindowPrivate(window)
            : false;
        const userContextAttr = browser?.getAttribute?.("usercontextid");
        const parsedUci = Number(userContextAttr);
        const userContextId = Number.isInteger(parsedUci) && parsedUci > 0 ? parsedUci : 0;
        const nullPrincipal = Services.scriptSecurityManager.createNullPrincipal(
            userContextId ? { userContextId } : {}
        );

        if (where === "current") {
            window.openLinkIn(url, "current", {
                noReferrer: true,
                originPrincipal: nullPrincipal,
                triggeringPrincipal: nullPrincipal,
                isContentWindowPrivate: isPrivate,
                postData
            });
            return window.gBrowser?.selectedTab || null;
        }

        const inBackground = where === "tabshifted";
        const tab = window.gBrowser.addTab(url, {
            inBackground,
            relatedToCurrent: true,
            originPrincipal: nullPrincipal,
            triggeringPrincipal: nullPrincipal,
            userContextId,
            postData
        });
        if (!inBackground && tab) window.gBrowser.selectedTab = tab;
        return tab;
    }

    function copyToClipboard(text) {
        Cc["@mozilla.org/widget/clipboardhelper;1"]
            .getService(Ci.nsIClipboardHelper)
            .copyString(String(text || ""));
    }

    function saveUrlTarget(url) {
        if (!url || typeof window.saveURL !== "function") return;
        const nullPrincipal = Services.scriptSecurityManager.createNullPrincipal({});
        const isPrivate = typeof PrivateBrowsingUtils !== "undefined"
            ? PrivateBrowsingUtils.isWindowPrivate(window)
            : false;
        window.saveURL(url, null, null, null, true, false, null, null, null, isPrivate, nullPrincipal);
    }

    function init() {
        window.UCDragAndGo?.destroy?.();

        const gBrowser = window.gBrowser;
        const tabpanels = gBrowser?.tabpanels;
        if (!gBrowser || !tabpanels) return;

        const rules = getRules(isZh());
        let styleEl = null;
        let tooltipEl = null;
        let hideTimer = null;
        let dragState = null;
        let activeListenersBound = false;

        function ensureTooltip() {
            if (!styleEl || !styleEl.isConnected) {
                document.getElementById(STYLE_ID)?.remove();
                styleEl = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
                styleEl.id = STYLE_ID;
                styleEl.textContent = TOOLTIP_CSS;
                document.documentElement.appendChild(styleEl);
            }
            if (!tooltipEl || !tooltipEl.isConnected) {
                document.getElementById(TOOLTIP_ID)?.remove();
                tooltipEl = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
                tooltipEl.id = TOOLTIP_ID;
                document.documentElement.appendChild(tooltipEl);
            }
            return tooltipEl;
        }

        function showTooltip(text, { muted = false, error = false, autoHide = false } = {}) {
            const el = ensureTooltip();
            el.textContent = text;
            el.dataset.visible = "true";
            if (muted) el.dataset.muted = "true";
            else delete el.dataset.muted;
            if (error) el.dataset.error = "true";
            else delete el.dataset.error;
            window.clearTimeout(hideTimer);
            if (autoHide) hideTimer = window.setTimeout(hideTooltip, TOOLTIP_HIDE_MS);
        }

        function hideTooltip() {
            window.clearTimeout(hideTimer);
            if (tooltipEl) tooltipEl.dataset.visible = "false";
        }

        function resolveSourceBrowser(event) {
            const rawTarget = event.originalTarget || event.target;
            const el = rawTarget && rawTarget.nodeType === 1 ? rawTarget : rawTarget?.parentElement;
            if (!el) return null;
            if (el.localName === "browser") return el;
            // Non-remote content inside <browser> (e.g. about:preferences) belongs to a child document, not browser.xhtml;
            // chrome controls inside tabpanels (such as FindBar inputs) share browser.xhtml's document and are ignored.
            if (el.ownerDocument && el.ownerDocument !== document) {
                if (isEditableElement(el)) return null;
                return gBrowser.selectedBrowser || null;
            }
            return null;
        }

        async function executePayload(data, sourceBrowser = null) {
            if (!data || !data.type) return false;
            const zh = isZh();
            if (data.tooShort || !data.dir) {
                if (data.hadActiveDir) {
                    showTooltip(describeInvalidState(data.type, "", data, "short", zh, true), { muted: true, autoHide: true });
                } else {
                    hideTooltip();
                }
                return false;
            }

            const rule = matchRule(rules, data.type, data.dir, data);
            if (!rule) {
                showTooltip(describeInvalidState(data.type, data.dir, data, "unbound", zh, true), { muted: true, autoHide: true });
                return false;
            }

            hideTooltip();
            const openExtra = sourceBrowser ? { sourceBrowser } : {};
            switch (rule.action) {
                case "open":
                    openTargetUrl(data.value, rule.where, openExtra);
                    break;
                case "copy":
                    copyToClipboard(data.value);
                    showTooltip(zh ? "已复制到剪贴板" : "Copied to clipboard", { autoHide: true });
                    break;
                case "copyMarkdown":
                    copyToClipboard(formatMarkdownLink(data.linkText, data.value));
                    showTooltip(zh ? "已复制 Markdown 链接" : "Copied Markdown link", { autoHide: true });
                    break;
                case "search":
                    await searchText(data.value, rule.where, openExtra);
                    break;
                case "siteSearch": {
                    let host = data.pageHost || "";
                    if (!host) {
                        try { host = (sourceBrowser?.currentURI || gBrowser.currentURI)?.host || ""; } catch {}
                    }
                    await searchText(host ? `site:${host} ${data.value}` : data.value, rule.where, openExtra);
                    break;
                }
                case "saveUrl":
                    saveUrlTarget(data.value);
                    break;
                case "archive":
                    if (/^https?:\/\//i.test(data.value)) {
                        openTargetUrl(`https://web.archive.org/web/*/${data.value}`, "tab", openExtra);
                    }
                    break;
            }
            return true;
        }

        function setActiveDragListeners(enable) {
            if (enable === activeListenersBound) return;
            const method = enable ? "addEventListener" : "removeEventListener";
            window[method]("dragover", onDragOver, true);
            window[method]("dragleave", onDragLeave, true);
            window[method]("drop", onDrop, true);
            window[method]("dragend", onDragEnd, true);
            window[method]("keydown", onKeyDown, true);
            activeListenersBound = enable;
        }

        function clearDrag(shouldHideTooltip = true) {
            dragState = null;
            setActiveDragListeners(false);
            if (shouldHideTooltip) hideTooltip();
        }

        function onKeyDown(event) {
            if (!dragState) return;
            if (event.key === "Escape") {
                dragState.escapedByUser = true;
                hideTooltip();
            }
        }

        function onDragLeave(event) {
            if (!dragState || event.relatedTarget) return;
            // On macOS, Cocoa's draggingExited: fires eDragExit -> dragleave(relatedTarget=null) at the
            // interior release coordinates right before dragend; only treat it as leaving the viewport
            // when the event reports a real non-origin coordinate outside the browser viewport.
            const pos = readCoords(event, dragState.coordSpace);
            if (!pos || isWindowOriginPoint(event, dragState.coordSpace, window)) return;
            if (isInsideBrowserViewport(pos, dragState.coordSpace, dragState.sourceBrowser, window)) return;
            dragState.lastInsideViewport = false;
            hideTooltip();
        }

        function onDragStart(event) {
            const sourceBrowser = resolveSourceBrowser(event);
            if (!sourceBrowser) return;

            const payload = resolveDataTransferPayload(event.dataTransfer, {
                accel: Boolean(event.ctrlKey || event.metaKey),
                DOMParserCtor: window.DOMParser || globalThis.DOMParser
            });
            if (!payload) return;

            // Disable macOS slide-back fail animation (nsDragService.mm) so releasing an unaccepted
            // super-drag ends immediately instead of racing with handleMouseMoved -> EndAsStale().
            try { event.dataTransfer.mozShowFailAnimation = false; } catch {}

            let pageHost = "";
            try { pageHost = (sourceBrowser.currentURI || gBrowser.currentURI)?.host || ""; } catch {}
            const coordSpace = pickCoordSpace(event);
            const pos = readCoords(event, coordSpace) || { x: 0, y: 0 };

            dragState = {
                ...payload,
                sourceBrowser,
                pageHost,
                coordSpace,
                startX: pos.x,
                startY: pos.y,
                lastX: pos.x,
                lastY: pos.y,
                lastShift: Boolean(event.shiftKey),
                lastCtrl: Boolean(event.ctrlKey),
                lastMeta: Boolean(event.metaKey),
                hadActiveDir: false,
                hadDragOver: false,
                lastInsideViewport: true,
                escapedByUser: false
            };
            setActiveDragListeners(true);
        }

        function onDragOver(event) {
            if (!dragState) return;
            dragState.lastShift = Boolean(event.shiftKey);
            dragState.lastCtrl = Boolean(event.ctrlKey);
            dragState.lastMeta = Boolean(event.metaKey);

            const pos = readCoords(event, dragState.coordSpace);
            if (!pos) return;
            dragState.hadDragOver = true;

            if (!isInsideBrowserViewport(pos, dragState.coordSpace, dragState.sourceBrowser, window)) {
                dragState.lastInsideViewport = false;
                hideTooltip();
                return;
            }

            dragState.lastInsideViewport = true;
            dragState.lastX = pos.x;
            dragState.lastY = pos.y;

            const vec = calcDirection(pos.x - dragState.startX, pos.y - dragState.startY);
            if (!vec.tooShort) dragState.hadActiveDir = true;
            if (!vec.tooShort || dragState.hadActiveDir) {
                const zh = isZh();
                const mods = {
                    shiftKey: dragState.lastShift,
                    ctrlKey: dragState.lastCtrl,
                    metaKey: dragState.lastMeta
                };
                if (vec.tooShort || !vec.dir) {
                    showTooltip(describeInvalidState(dragState.type, "", mods, "short", zh, false), { muted: true });
                    return;
                }
                const rule = matchRule(rules, dragState.type, vec.dir, { ...mods, cardinal: vec.cardinal });
                if (rule) {
                    showTooltip(`${formatDir(rule.dir, mods)} ${rule.label}`);
                } else {
                    showTooltip(describeInvalidState(dragState.type, vec.dir, mods, "unbound", zh, false), { muted: true });
                }
            }
        }

        function onDrop(event) {
            if (!dragState) return;
            const rawTarget = event.originalTarget || event.target;
            const targetEl = rawTarget && rawTarget.nodeType === 1 ? rawTarget : rawTarget?.parentElement;
            const dropEffect = String(event.dataTransfer?.dropEffect || "none").toLowerCase();
            // Always yield when dropped onto browser chrome UI (URL bar, bookmarks, Sidebery, findbar)
            // or when an in-page drop target (<input>, textarea, dropzone) explicitly accepted the drop.
            if (targetEl?.localName !== "browser" || dropEffect !== "none") {
                clearDrag(true);
            }
        }

        async function onDragEnd(event) {
            const state = dragState;
            if (!state) return;
            clearDrag(false);

            const staleMacEnd = isStaleMacDragEnd(event, state, window);
            const cancelled = state.escapedByUser || (Boolean(event.dataTransfer?.mozUserCancelled) && !staleMacEnd);
            const dropEffect = String(event.dataTransfer?.dropEffect || "none").toLowerCase();
            if (cancelled || dropEffect !== "none") {
                hideTooltip();
                return;
            }

            const useLastOver = staleMacEnd || (state.hadDragOver && isWindowOriginPoint(event, state.coordSpace, window));
            const pos = useLastOver
                ? { x: state.lastX, y: state.lastY }
                : (readCoords(event, state.coordSpace) || { x: state.lastX, y: state.lastY });
            if (!isInsideBrowserViewport(pos, state.coordSpace, state.sourceBrowser, window)) {
                hideTooltip();
                return;
            }

            const vec = calcDirection(pos.x - state.startX, pos.y - state.startY);
            try {
                await executePayload({
                    type: state.type,
                    value: state.value,
                    linkText: state.linkText,
                    pageHost: state.pageHost,
                    dir: vec.dir,
                    cardinal: vec.cardinal,
                    tooShort: vec.tooShort,
                    hadActiveDir: state.hadActiveDir,
                    shiftKey: Boolean(event.shiftKey || state.lastShift),
                    ctrlKey: Boolean(event.ctrlKey || state.lastCtrl),
                    metaKey: Boolean(event.metaKey || state.lastMeta)
                }, state.sourceBrowser);
            } catch (err) {
                console.error("[DragAndGo] action failed:", err);
                showTooltip(isZh() ? "拖拽动作执行失败" : "Drag action failed", { error: true, autoHide: true });
            }
        }

        tabpanels.addEventListener("dragstart", onDragStart, true);

        const mm = window.messageManager;
        const previewScriptUrl = `data:application/javascript;charset=utf-8,${encodeURIComponent(PREVIEW_FRAME_SCRIPT)}`;
        try {
            mm?.loadFrameScript?.(previewScriptUrl, true);
        } catch {}

        const api = {
            version: VERSION,
            executePayload,
            destroy() {
                clearDrag(true);
                try { tabpanels.removeEventListener("dragstart", onDragStart, true); } catch {}
                try { mm?.removeDelayedFrameScript?.(previewScriptUrl); } catch {}
                window.clearTimeout(hideTimer);
                tooltipEl?.remove();
                styleEl?.remove();
                if (window.UCDragAndGo === api) delete window.UCDragAndGo;
            }
        };
        window.UCDragAndGo = api;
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
