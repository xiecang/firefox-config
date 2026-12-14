// ==UserScript==
// @name           SaveAsPNG.uc.js
// @version        2026.12.14
// @author         Ryan, xiecang
// @include        main
// @compatibility  Firefox 161
// @description    图片右键菜单新增「保存为 PNG 图片」（将 WebP/AVIF/JPG 等任意网页图片直接转码为 PNG 另存）
// @note           2026-12-14 移植自 FirefoxCustomize 并适配 Firefox 161（锚定 #context-saveimage、跨平台文件名清洗、异步 IOUtils 落盘、Canvas/imgITools 双路径转码与现代通知 API）
// ==/UserScript==

(function () {
    "use strict";

    const MENU_ID = "uc-context-saveimage-png";
    const isZh = () => /^zh\b/i.test(Services.locale?.appLocaleAsBCP47 || "");

    function sanitizeFilename(imageUrl) {
        let base = "image";
        try {
            if (!/^data:/i.test(imageUrl)) {
                const parsed = new URL(imageUrl);
                const lastSeg = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() || "");
                if (lastSeg) base = lastSeg;
            }
        } catch {}
        // Strip existing image extension and Windows/macOS forbidden characters
        base = base
            .replace(/\.(?:png|jpe?g|webp|avif|gif|bmp|svg|ico|tiff?)$/i, "")
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
            .replace(/^\.+|\.+$/g, "")
            .trim()
            .slice(0, 120);
        return `${base || "image"}.png`;
    }

    function showNotice(message, onClick) {
        try {
            const alertsService = Cc["@mozilla.org/alerts-service;1"].getService(Ci.nsIAlertsService);
            const AlertNotification = Components.Constructor(
                "@mozilla.org/alert-notification;1",
                "nsIAlertNotification",
                "initWithObject"
            );
            const title = isZh() ? "保存为 PNG 图片" : "Save as PNG";
            const observer = onClick
                ? {
                    observe(_subject, topic) {
                        if (topic === "alertclickcallback") onClick();
                    }
                }
                : null;
            const alert = new AlertNotification({
                imageURL: "chrome://browser/skin/save.svg",
                title,
                text: String(message),
                textClickable: Boolean(observer)
            });
            alertsService.showAlert(alert, observer);
        } catch (err) {
            console.warn("[SaveAsPNG] notification failed:", err);
        }
    }

    function pickSavePath(defaultFilename) {
        return new Promise((resolve) => {
            const fp = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
            const title = isZh() ? "保存为 PNG 图片" : "Save Image as PNG";
            try {
                fp.init(window.browsingContext, title, Ci.nsIFilePicker.modeSave);
            } catch {
                fp.init(window, title, Ci.nsIFilePicker.modeSave);
            }
            fp.defaultString = defaultFilename;
            fp.defaultExtension = "png";
            fp.appendFilter(isZh() ? "PNG 图片" : "PNG Image", "*.png");
            fp.open((result) => {
                if (result !== Ci.nsIFilePicker.returnOK && result !== Ci.nsIFilePicker.returnReplace) {
                    resolve(null);
                    return;
                }
                resolve(fp.file?.path || null);
            });
        });
    }

    async function fetchImageBlob(imageUrl) {
        const pageReferrer = window.gBrowser?.currentURI?.spec || "";
        const attempts = [
            { credentials: "include" },
            ...(pageReferrer ? [{ credentials: "include", referrer: pageReferrer, referrerPolicy: "unsafe-url" }] : []),
            { credentials: "omit" }
        ];
        let lastErr = null;
        for (const opts of attempts) {
            try {
                const res = await fetch(imageUrl, opts);
                if (res.ok) return await res.blob();
                lastErr = new Error(`HTTP ${res.status}`);
            } catch (err) {
                lastErr = err;
            }
        }
        throw lastErr || new Error(isZh() ? "获取图片失败" : "Failed to fetch image");
    }

    async function encodeBlobToPngBytes(blob) {
        const renderToPng = (source, width, height) => {
            const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
            canvas.width = Math.max(1, width || 256);
            canvas.height = Math.max(1, height || 256);
            canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
            return new Promise((resolve, reject) =>
                canvas.toBlob(b => (b ? resolve(b) : reject(new Error("Canvas toBlob returned null"))), "image/png")
            );
        };

        // Primary path: createImageBitmap handles WebP, AVIF, PNG, JPEG, GIF fast
        try {
            const bitmap = await window.createImageBitmap(blob);
            try {
                const pngBlob = await renderToPng(bitmap, bitmap.width, bitmap.height);
                return new Uint8Array(await pngBlob.arrayBuffer());
            } finally {
                bitmap.close?.();
            }
        } catch {}

        // Fallback 1: HTMLImageElement handles SVG and edge-case raster formats cleanly
        try {
            const objectUrl = URL.createObjectURL(blob);
            try {
                const img = await new Promise((resolve, reject) => {
                    const el = new window.Image();
                    el.onload = () => resolve(el);
                    el.onerror = () => reject(new Error("Image decode failed"));
                    el.src = objectUrl;
                });
                const pngBlob = await renderToPng(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
                return new Uint8Array(await pngBlob.arrayBuffer());
            } finally {
                URL.revokeObjectURL(objectUrl);
            }
        } catch {}

        // Fallback 2: Gecko imgITools
        const ab = await blob.arrayBuffer();
        const mime = blob.type || "image/png";
        const imageTools = Cc["@mozilla.org/image/tools;1"].getService(Ci.imgITools);
        const container = imageTools.decodeImageFromArrayBuffer(ab, mime);
        const stream = imageTools.encodeImage(container, "image/png");
        const BinaryInputStream = Components.Constructor(
            "@mozilla.org/binaryinputstream;1",
            "nsIBinaryInputStream",
            "setInputStream"
        );
        const bin = new BinaryInputStream(stream);
        const chunks = [];
        let total = 0;
        while (true) {
            const avail = stream.available();
            if (avail <= 0) break;
            const part = bin.readByteArray(avail);
            chunks.push(part);
            total += part.length;
        }
        const out = new Uint8Array(total);
        let offset = 0;
        for (const part of chunks) {
            out.set(part, offset);
            offset += part.length;
        }
        return out;
    }

    window.__xcSaveAsPng = { sanitizeFilename, encodeBlobToPngBytes };

    function init() {
        window.UCSaveAsPNG?.destroy?.();

        const contextMenu = document.getElementById("contentAreaContextMenu");
        const anchor = document.getElementById("context-saveimage") || document.getElementById("context-viewimage");
        if (!contextMenu || !anchor) return;

        document.getElementById(MENU_ID)?.remove();
        const menuItem = document.createXULElement("menuitem");
        menuItem.id = MENU_ID;
        menuItem.setAttribute("label", isZh() ? "保存为 PNG 图片" : "Save as PNG");
        menuItem.hidden = true;
        anchor.after(menuItem);

        async function onCommand() {
            const imageUrl = window.gContextMenu?.imageURL || window.gContextMenu?.imageInfo?.currentSrc || "";
            if (!imageUrl) return;
            try {
                const savePath = await pickSavePath(sanitizeFilename(imageUrl));
                if (!savePath) return;

                const blob = await fetchImageBlob(imageUrl);
                const pngBytes = await encodeBlobToPngBytes(blob);
                await IOUtils.write(savePath, pngBytes);

                const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
                file.initWithPath(savePath);
                const okMsg = isZh() ? `已保存 PNG 图片：${savePath}` : `Saved PNG image: ${savePath}`;
                showNotice(okMsg, () => {
                    try { file.reveal(); } catch { try { file.launch(); } catch {} }
                });
            } catch (err) {
                const failMsg = isZh() ? `保存 PNG 失败：${err?.message || err}` : `Save as PNG failed: ${err?.message || err}`;
                showNotice(failMsg);
                console.error("[SaveAsPNG]", err);
            }
        }

        function onPopupShowing(event) {
            if (event.target !== contextMenu) return;
            menuItem.hidden = !Boolean(window.gContextMenu?.onImage);
        }

        menuItem.addEventListener("command", onCommand);
        contextMenu.addEventListener("popupshowing", onPopupShowing);

        const api = {
            destroy() {
                try { menuItem.removeEventListener("command", onCommand); } catch {}
                try { contextMenu.removeEventListener("popupshowing", onPopupShowing); } catch {}
                menuItem.remove();
                if (window.UCSaveAsPNG === api) delete window.UCSaveAsPNG;
            }
        };
        window.UCSaveAsPNG = api;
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
