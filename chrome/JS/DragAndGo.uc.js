// ==UserScript==
// @name           DragAndGo.uc.js
// @version        2026.12.17.1
// @author         Dumby, Ryan, xiecang
// @include        main
// @compatibility  Firefox 162
// @description    轻量跨平台超级拖拽（起点→终点向量方向，支持上下左右与斜向扩展、站点 Favicon 正向拖拽预览与无效动作说明；兼容 macOS + Windows）
// @note           2026-12-17 修复快速轻拖与跨源 iframe 静默失效（补齐 dragenter 与 system-group 监听、统一屏幕坐标系避免 Bug 505521 坐标混用、修正页面残留选区误劫持链接、补全 URI 回退与容器 principal）
// @note           2026-12-14 参照 GlitterDrag 极简向量模型重构：移除折线状态机与重复分类代码，保留核心能力 + 链接↙历史快照，新增无效动作提示
// ==/UserScript==

(function () {
    "use strict";

    const STYLE_ID = "uc-drag-go-style";
    const TOOLTIP_ID = "uc-drag-go-tooltip";
    const TOOLTIP_HIDE_MS = 1600;
    const MIN_DISTANCE = 20;
    const DIAGONAL_DISTANCE = 36;
    const MSG_STATE = "xc_draggo:state";
    const MSG_EXEC = "xc_draggo:exec";
    const MSG_CANCEL = "xc_draggo:cancel";

    const isZh = () => /^zh\b/i.test(Services.locale?.appLocaleAsBCP47 || "");
    const isMac = () => Services.appinfo?.OS === "Darwin";

    const IMAGE_LINK_RE = /^(?:https?:)?\/\/[^\s"'<>]+\.(?:png|jpe?g|gif|svg|avif|webp)(?:[?#][^\s"'<>]*)?$/i;
    const TEXT_LINK_RE = /^(?:(?:https?|ftp):\/\/[^\s]+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|io|dev|app|ai|co|me|cc|cn|jp|uk|de|fr|hk|tw|sg|edu|gov|xyz|top|site|cloud|moe|pro)(?:[:/?#][^\s]*)?)$/i;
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

    window.__xcDragAndGo = {
        calcDirection,
        matchRule,
        getRules,
        formatDir,
        formatMarkdownLink,
        describeInvalidState
    };

    // Content-process frame script: handles remote/Fission drag events + HiDPI upright favicon preview
    const FRAME_SCRIPT = `(function () {
        if (globalThis.__xcDragGoFrameReady) return;
        globalThis.__xcDragGoFrameReady = true;

        const MIN_DISTANCE = ${MIN_DISTANCE};
        const DIAGONAL_DISTANCE = ${DIAGONAL_DISTANCE};
        const IMAGE_LINK_RE = ${IMAGE_LINK_RE.toString()};
        const TEXT_LINK_RE = ${TEXT_LINK_RE.toString()};
        const MSG_STATE = ${JSON.stringify(MSG_STATE)};
        const MSG_EXEC = ${JSON.stringify(MSG_EXEC)};
        const MSG_CANCEL = ${JSON.stringify(MSG_CANCEL)};

        let dragState = null;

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

        function isSelectionInside(sel, node) {
            if (!sel || sel.isCollapsed || !sel.rangeCount || !node) return false;
            try {
                const range = sel.getRangeAt(0);
                return Boolean(node.contains?.(range.commonAncestorContainer));
            } catch {
                return false;
            }
        }

        function resolveDragPayload(event) {
            const target = event.composedTarget || event.originalTarget || event.target;
            const el = target && target.nodeType === 1 ? target : target?.parentElement;
            if (isEditable(target) || isCustomDraggableWidget(el)) return null;

            const accel = Boolean(event.ctrlKey || event.metaKey);
            const imgEl = el?.closest?.("img[src]") || null;
            const linkEl = el?.closest?.("a[href]") || null;
            const win = el?.ownerDocument?.defaultView || content;
            const sel = win?.getSelection?.() || null;
            const selected = (sel?.toString?.() || "").trim();

            if (linkEl && linkEl.href && !/^javascript:/i.test(linkEl.href)) {
                const linkText = extractCleanLinkTitle(linkEl);
                const fullText = (linkEl.innerText || linkEl.textContent || "").trim();
                if (selected && fullText && selected.length < fullText.length && isSelectionInside(sel, linkEl)) {
                    return { type: "text", value: selected, linkText: "" };
                }
                if (imgEl && accel) {
                    const src = imgEl.currentSrc || imgEl.src;
                    if (src) return { type: "image", value: src, linkText: "" };
                }
                return { type: "link", value: linkEl.href, linkText: linkText || linkEl.href };
            }

            if (imgEl) {
                const src = imgEl.currentSrc || imgEl.src;
                if (src) return { type: "image", value: src, linkText: "" };
            }

            if (!selected) {
                const dt = event.dataTransfer;
                const mozUrl = (dt?.getData("text/x-moz-url") || "").trim();
                if (mozUrl) {
                    const [rawUrl, rawTitle] = mozUrl.split(/\\r?\\n/);
                    const cleanUrl = (rawUrl || "").trim();
                    if (/^(?:https?|ftp):\\/\\//i.test(cleanUrl)) {
                        if (IMAGE_LINK_RE.test(cleanUrl)) {
                            return { type: "image", value: cleanUrl, linkText: "" };
                        }
                        return { type: "link", value: cleanUrl, linkText: (rawTitle || "").trim() || cleanUrl };
                    }
                }
                const uriList = (dt?.getData("text/uri-list") || "")
                    .split(/\\r?\\n/)
                    .map(s => s.trim())
                    .find(s => s && !s.startsWith("#"));
                if (uriList && /^(?:https?|ftp):\\/\\//i.test(uriList)) {
                    if (IMAGE_LINK_RE.test(uriList)) {
                        return { type: "image", value: uriList, linkText: "" };
                    }
                    return { type: "link", value: uriList, linkText: uriList };
                }
            }

            const text = selected || (event.dataTransfer?.getData("text/plain") || "").trim();
            if (!text) return null;
            if (IMAGE_LINK_RE.test(text)) {
                return { type: "image", value: text.startsWith("//") ? "https:" + text : text, linkText: "" };
            }
            if (TEXT_LINK_RE.test(text)) {
                const normalized = /^(?:https?|ftp):\\/\\//i.test(text) ? text : "https://" + text;
                return { type: "link", value: normalized, linkText: text };
            }
            return { type: "text", value: text, linkText: "" };
        }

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

        // Keep start/move/drop/end in one consistent coordinate space so Firefox dragend clientX=0 (Bug 505521) never mixes screen and client coords
        function pickCoordSpace(event) {
            return (event.screenX || event.screenY) ? "screen" : "client";
        }

        function readCoords(event, space) {
            if (space === "screen") {
                return (event.screenX || event.screenY) ? { x: event.screenX, y: event.screenY } : null;
            }
            return (event.clientX || event.clientY) ? { x: event.clientX, y: event.clientY } : null;
        }

        function isInsideContentViewport(event, state) {
            const w = Number(content?.innerWidth) || 0;
            const h = Number(content?.innerHeight) || 0;
            if ((event.screenX || event.screenY) && w > 0 && h > 0) {
                const wx = Number(content?.mozInnerScreenX);
                const wy = Number(content?.mozInnerScreenY);
                if (Number.isFinite(wx) && Number.isFinite(wy)) {
                    return event.screenX >= wx && event.screenY >= wy &&
                        event.screenX <= wx + w && event.screenY <= wy + h;
                }
            }
            if (state.leftDocument) return false;
            const cx = (event.clientX || event.clientY) ? event.clientX : state.lastClientX;
            const cy = (event.clientX || event.clientY) ? event.clientY : state.lastClientY;
            if (cx === null || cy === null) return true;
            return cx >= 0 && cy >= 0 && (!w || cx <= w) && (!h || cy <= h);
        }

        function pickAllowedDropEffect(dt) {
            const allowed = String(dt?.effectAllowed || "all").toLowerCase();
            if (allowed === "all" || allowed === "uninitialized" || allowed.includes("copy")) return "copy";
            if (allowed.includes("link")) return "link";
            if (allowed.includes("move")) return "move";
            return "copy";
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

        // Draw a crisp HiDPI upright card (with site favicon when present) to bypass Firefox Bug 1999505
        function setUprightDragImage(event, payload) {
            const dt = event?.dataTransfer;
            if (!dt || typeof dt.setDragImage !== "function" || !payload || payload.type === "image") return;
            try {
                const target = event.composedTarget || event.originalTarget || event.target;
                const el = target && target.nodeType === 1 ? target : target?.parentElement;
                const doc = (target && target.nodeType === 9 ? target : target?.ownerDocument) || content?.document;
                const win = doc?.defaultView || content;
                if (!doc) return;
                const dark = Boolean(win?.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
                // Gecko Bug 1907668: DrawDragForImage treats canvas pixel dimensions as device pixels
                const dpr = Math.max(1, Math.min(3, Number(win?.devicePixelRatio) || 1));
                const fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
                const linkEl = payload.type === "link" ? (el?.closest?.("a[href]") || null) : null;
                const iconEl = findLinkIconElement(linkEl);
                const maxW = iconEl ? 324 : 300;
                const padX = 12;
                const iconOuter = 26;
                const iconGap = 10;
                const textX = iconEl ? (padX + iconOuter + iconGap) : padX;

                const primary = (payload.type === "link" ? (payload.linkText || payload.value) : payload.value)
                    .replace(/\\s+/g, " ")
                    .trim();
                let secondary = "";
                if (payload.type === "link") {
                    try {
                        const u = new URL(payload.value);
                        secondary = u.hostname.replace(/^www\\./i, "") + (u.pathname !== "/" ? u.pathname : "");
                    } catch {
                        secondary = payload.value;
                    }
                }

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
            } catch (err) {
                try { console.warn("[DragAndGo] setUprightDragImage failed:", err); } catch {}
            }
        }

        function clearDrag(notify) {
            dragState = null;
            if (notify) sendAsyncMessage(MSG_CANCEL, {});
        }

        function dispatchExec(state, vec, mods) {
            state.handled = true;
            sendAsyncMessage(MSG_EXEC, {
                type: state.type,
                value: state.value,
                linkText: state.linkText,
                pageHost: state.pageHost,
                dir: vec.dir,
                cardinal: vec.cardinal,
                tooShort: vec.tooShort,
                hadActiveDir: state.hadActiveDir,
                shiftKey: Boolean(mods.shiftKey),
                ctrlKey: Boolean(mods.ctrlKey),
                metaKey: Boolean(mods.metaKey)
            });
        }

        // System-group bubble dragstart: respects page preventDefault, immune to page stopPropagation/setDragImage override
        addEventListener("dragstart", (event) => {
            if (event.defaultPrevented) return;
            const payload = resolveDragPayload(event);
            if (!payload) return;

            setUprightDragImage(event, payload);

            let pageHost = "";
            try { pageHost = content.location?.host || ""; } catch {}
            const coordSpace = pickCoordSpace(event);
            const pos = readCoords(event, coordSpace) || { x: 0, y: 0 };
            const hasClient = Boolean(event.clientX || event.clientY);
            dragState = {
                ...payload,
                pageHost,
                coordSpace,
                startX: pos.x,
                startY: pos.y,
                lastX: pos.x,
                lastY: pos.y,
                lastClientX: hasClient ? event.clientX : null,
                lastClientY: hasClient ? event.clientY : null,
                lastShift: Boolean(event.shiftKey),
                lastCtrl: Boolean(event.ctrlKey),
                lastMeta: Boolean(event.metaKey),
                hadActiveDir: false,
                handled: false,
                leftDocument: false,
                overEditable: false
            };
        }, { mozSystemGroup: true });

        const SYS_CAPTURE = { capture: true, mozSystemGroup: true };

        function handleDragTarget(event, emitState) {
            if (!dragState) return;
            dragState.leftDocument = false;
            const target = event.composedTarget || event.originalTarget || event.target;
            if (isEditable(target)) {
                if (!dragState.overEditable) {
                    dragState.overEditable = true;
                    sendAsyncMessage(MSG_CANCEL, {});
                }
                return;
            }
            dragState.overEditable = false;
            event.preventDefault();
            event.stopPropagation();
            try { event.dataTransfer.dropEffect = pickAllowedDropEffect(event.dataTransfer); } catch {}

            const pos = readCoords(event, dragState.coordSpace);
            if (pos) {
                dragState.lastX = pos.x;
                dragState.lastY = pos.y;
            }
            if (event.clientX || event.clientY) {
                dragState.lastClientX = event.clientX;
                dragState.lastClientY = event.clientY;
            }
            dragState.lastShift = Boolean(event.shiftKey);
            dragState.lastCtrl = Boolean(event.ctrlKey);
            dragState.lastMeta = Boolean(event.metaKey);

            if (!emitState || !pos) return;
            const vec = calcDirection(pos.x - dragState.startX, pos.y - dragState.startY);
            if (!vec.tooShort) dragState.hadActiveDir = true;
            if (!vec.tooShort || dragState.hadActiveDir) {
                sendAsyncMessage(MSG_STATE, {
                    type: dragState.type,
                    dir: vec.dir,
                    cardinal: vec.cardinal,
                    tooShort: vec.tooShort,
                    shiftKey: dragState.lastShift,
                    ctrlKey: dragState.lastCtrl,
                    metaKey: dragState.lastMeta
                });
            }
        }

        addEventListener("dragenter", (event) => handleDragTarget(event, false), SYS_CAPTURE);
        addEventListener("dragover", (event) => handleDragTarget(event, true), SYS_CAPTURE);

        addEventListener("dragleave", (event) => {
            if (!dragState || event.relatedTarget) return;
            const cx = event.clientX;
            const cy = event.clientY;
            const w = Number(content?.innerWidth) || 0;
            const h = Number(content?.innerHeight) || 0;
            // Crossing into an OOP ad iframe fires dragleave with relatedTarget=null while still well inside the viewport
            const leftViewport = (cx === 0 && cy === 0)
                ? !isInsideContentViewport(event, { ...dragState, leftDocument: false })
                : (cx <= 0 || cy <= 0 || (w > 0 && cx >= w) || (h > 0 && cy >= h));
            if (leftViewport) {
                dragState.leftDocument = true;
                sendAsyncMessage(MSG_CANCEL, {});
            }
        }, SYS_CAPTURE);

        addEventListener("drop", (event) => {
            if (!dragState) return;
            const state = dragState;
            const target = event.composedTarget || event.originalTarget || event.target;
            if (state.overEditable || isEditable(target)) {
                clearDrag(true);
                return;
            }
            const pos = readCoords(event, state.coordSpace) || { x: state.lastX, y: state.lastY };
            const vec = calcDirection(pos.x - state.startX, pos.y - state.startY);
            event.preventDefault();
            event.stopImmediatePropagation();
            dispatchExec(state, vec, event);
            dragState = null;
        }, SYS_CAPTURE);

        addEventListener("dragend", (event) => {
            const state = dragState;
            if (!state) return;
            const cancelled = Boolean(event.dataTransfer?.mozUserCancelled);
            const pos = readCoords(event, state.coordSpace) || { x: state.lastX, y: state.lastY };
            const insideViewport = isInsideContentViewport(event, state);

            if (!state.handled && !state.overEditable && !cancelled && insideViewport) {
                const vec = calcDirection(pos.x - state.startX, pos.y - state.startY);
                if (!vec.tooShort) {
                    dispatchExec(state, vec, {
                        shiftKey: event.shiftKey || state.lastShift,
                        ctrlKey: event.ctrlKey || state.lastCtrl,
                        metaKey: event.metaKey || state.lastMeta
                    });
                    dragState = null;
                    return;
                }
            }
            clearDrag(!state.handled);
        }, SYS_CAPTURE);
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
        if (!url || !/^(?:https?|ftp):\/\//i.test(url)) return null;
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

        const mm = window.messageManager;
        if (!mm || !window.gBrowser) return;

        const rules = getRules(isZh());
        let styleEl = null;
        let tooltipEl = null;
        let hideTimer = null;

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
                        try { host = (sourceBrowser?.currentURI || window.gBrowser.currentURI)?.host || ""; } catch {}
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

        const onState = (msg) => {
            const data = msg?.data;
            if (!data?.type) return;
            const zh = isZh();
            if (data.tooShort || !data.dir) {
                showTooltip(describeInvalidState(data.type, "", data, "short", zh, false), { muted: true });
                return;
            }
            const rule = matchRule(rules, data.type, data.dir, data);
            if (rule) {
                showTooltip(`${formatDir(rule.dir, data)} ${rule.label}`);
            } else {
                showTooltip(describeInvalidState(data.type, data.dir, data, "unbound", zh, false), { muted: true });
            }
        };

        const onCancel = () => hideTooltip();

        const onExec = async (msg) => {
            try {
                await executePayload(msg?.data, msg?.target || null);
            } catch (err) {
                console.error("[DragAndGo] action failed:", err);
                showTooltip(isZh() ? "拖拽动作执行失败" : "Drag action failed", { error: true, autoHide: true });
            }
        };

        const frameScriptUrl = `data:application/javascript;charset=utf-8,${encodeURIComponent(FRAME_SCRIPT)}`;
        mm.addMessageListener(MSG_STATE, onState);
        mm.addMessageListener(MSG_CANCEL, onCancel);
        mm.addMessageListener(MSG_EXEC, onExec);
        mm.loadFrameScript(frameScriptUrl, true);

        const api = {
            executePayload,
            destroy() {
                try { mm.removeMessageListener(MSG_STATE, onState); } catch {}
                try { mm.removeMessageListener(MSG_CANCEL, onCancel); } catch {}
                try { mm.removeMessageListener(MSG_EXEC, onExec); } catch {}
                try { mm.removeDelayedFrameScript?.(frameScriptUrl); } catch {}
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
