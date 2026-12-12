// ==UserScript==
// @name         Site Tweaks Lite
// @namespace    https://github.com/xiecang/firefox-config
// @version      1.0.1
// @description  自维护轻量单站小工具合集：Telegraph 反图片防盗链、百度百科无水印原图、常见图床原图直跳、Google 图片搜索显示尺寸
// @author       xiecang
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0Ij4gPGRlZnM+IDxsaW5lYXJHcmFkaWVudCBpZD0iYmciIHgxPSIwIiB5MT0iMCIgeDI9IjEiIHkyPSIxIj4gPHN0b3Agb2Zmc2V0PSIwJSIgc3RvcC1jb2xvcj0iIzE0YjhhNiIvPiA8c3RvcCBvZmZzZXQ9IjEwMCUiIHN0b3AtY29sb3I9IiMwZjc2NmUiLz4gPC9saW5lYXJHcmFkaWVudD4gPC9kZWZzPiA8cmVjdCB4PSIyIiB5PSIyIiB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHJ4PSIxNCIgZmlsbD0idXJsKCNiZykiLz4gPHJlY3QgeD0iMi41IiB5PSIyLjUiIHdpZHRoPSI1OSIgaGVpZ2h0PSI1OSIgcng9IjEzLjUiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZmZmZiIgc3Ryb2tlLW9wYWNpdHk9IjAuMTgiLz4gPHJlY3QgeD0iMTQiIHk9IjE4IiB3aWR0aD0iMzIiIGhlaWdodD0iMjgiIHJ4PSI1IiBmaWxsPSJub25lIiBzdHJva2U9IiNmZmZmZmYiIHN0cm9rZS13aWR0aD0iMy40Ii8+IDxjaXJjbGUgY3g9IjIzLjUiIGN5PSIyNi41IiByPSIyLjgiIGZpbGw9IiNmZmZmZmYiLz4gPHBhdGggZD0iTTE2LjUgNDIuNWw4LjUtOC41IDUuNSA1LjUgNi41LTcgNi41IDEwSDE2LjV6IiBmaWxsPSIjZmZmZmZmIiBmaWxsLW9wYWNpdHk9IjAuOTIiLz4gPHBhdGggZD0iTTQ5IDExbDEuOCA0LjJMNTUgMTdsLTQuMiAxLjhMNDkgMjNsLTEuOC00LjJMNDMgMTdsNC4yLTEuOEw0OSAxMXoiIGZpbGw9IiNmZWYwOGEiLz4gPC9zdmc+
// @match        https://telegra.ph/*
// @match        https://*.telegra.ph/*
// @match        https://baike.baidu.com/pic/*
// @match        https://baike.baidu.com/picture/*
// @match        https://baike.baidu.com/historypic/*
// @match        https://baike.baidu.com/picview/history/*
// @match        https://bkimg.cdn.bcebos.com/pic/*
// @match        http://bkimg.cdn.bcebos.com/pic/*
// @match        https://*.imagetwist.com/*
// @match        https://*.imgspice.com/*
// @match        https://*.turboimagehost.com/*.html
// @match        https://*.acidimg.cc/*
// @match        https://*.imx.to/*
// @match        https://*.pixhost.to/*
// @match        https://*.imagebam.com/view/*
// @match        https://*.imgbox.com/*
// @match        https://*.kropic.com/*
// @match        https://*.vipr.im/*
// @match        https://*.imagevenue.com/*
// @match        https://www.google.com/search*udm=2*
// @match        https://www.google.com.hk/search*udm=2*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    "use strict";

    const host = location.hostname;

    // 1. Telegraph 反防盗链
    if (host === "telegra.ph" || host.endsWith(".telegra.ph")) {
        const meta = document.createElement("meta");
        meta.name = "referrer";
        meta.content = "no-referrer";
        document.head?.appendChild(meta);
        for (const img of document.querySelectorAll("img")) {
            img.referrerPolicy = "no-referrer";
        }
        return;
    }

    // 2. 百度百科图片去水印 + 格式切换链接
    if (host === "baike.baidu.com") {
        const img = document.querySelector('div[class^="imgWraper"]:only-child > img');
        if (!img) return;
        const clean = () => {
            try {
                const u = new URL(img.src);
                if (u.hostname === "bkimg.cdn.bcebos.com" && u.searchParams.has("x-bce-process")) {
                    img.src = u.origin + u.pathname;
                }
            } catch {}
        };
        clean();
        new MutationObserver(clean).observe(img, { attributes: true, attributeFilter: ["src"] });
        return;
    }

    if (host === "bkimg.cdn.bcebos.com" && document.contentType.startsWith("image/")) {
        const original = location.origin + location.pathname;
        const allowed = new Set(["jpg", "png", "bmp", "webp", "heic", "gif", "avif", "auto"]);
        const match = location.search.match(/^\?x-bce-process=image\/format,f_([a-z]{3,4})$/);
        if (location.search !== "" && (!match || !allowed.has(match[1]))) {
            location.replace(original);
            return;
        }
        const cur = match ? match[1] : null;
        const nav = document.createElement("nav");
        Object.assign(nav.style, {
            position: "fixed",
            top: "8px",
            left: "8px",
            padding: "4px 8px",
            borderRadius: "6px",
            background: "rgba(255,255,255,0.85)",
            fontSize: "12px",
            display: "flex",
            gap: "8px"
        });
        const addLink = (href, label) => {
            const a = document.createElement("a");
            a.href = href;
            a.textContent = label;
            nav.appendChild(a);
        };
        addLink(original, cur === null ? "原图 [当前]" : "原图");
        for (const fmt of allowed) {
            addLink(`?x-bce-process=image/format,f_${fmt}`, cur === fmt ? `${fmt.toUpperCase()} [当前]` : fmt.toUpperCase());
        }
        document.body.appendChild(nav);
        return;
    }

    // 3. 常见图床高清原图直跳
    const IMAGE_HOST_RULES = [
        { match: "imagetwist.com", img: ".pic", clickText: "Continue to your image" },
        { match: "imgspice.com", img: "#imgpreview" },
        { match: "turboimagehost.com", img: ".uImage" },
        { match: "acidimg.cc", img: ".centred", clickSel: "input[type=submit]", delay: 2000 },
        { match: "imx.to", img: ".centred", clickSel: ".button, #continuebutton", delay: 500 },
        { match: "pixhost.to", img: "img#image" },
        { match: "imagebam.com", img: "img.main-image", clickSel: "#continue > a" },
        { match: "imgbox.com", img: "img.image-content" },
        { match: "kropic.com", img: "img.pic", clickSel: 'input[type="submit"][value="Continue to image..."]' },
        { match: "vipr.im", img: ".img-responsive" },
        { match: "imagevenue.com", img: "#main-image" }
    ];

    const hostRule = IMAGE_HOST_RULES.find(r => host.includes(r.match));
    if (hostRule) {
        const go = () => {
            const el = document.querySelector(hostRule.img);
            if (el?.src) location.href = el.src;
        };
        const existing = document.querySelector(hostRule.img);
        if (existing?.src) {
            location.href = existing.src;
            return;
        }
        if (hostRule.clickText) {
            const link = Array.from(document.querySelectorAll("a")).find(a => a.textContent.trim() === hostRule.clickText);
            link?.click();
        } else if (hostRule.clickSel) {
            const btn = document.querySelector(hostRule.clickSel);
            if (btn) {
                btn.click();
                if (hostRule.delay) setTimeout(go, hostRule.delay);
            }
        }
        return;
    }

    // 4. Google 图片搜索显示缩略图原始尺寸
    if (host.includes("google.")) {
        const style = document.createElement("style");
        style.textContent = `
          .xc-img-dim {
            position: absolute;
            right: 4px;
            bottom: 4px;
            padding: 1px 5px;
            border-radius: 4px;
            background: rgba(0,0,0,0.72);
            color: #fff;
            font-size: 11px;
            line-height: 1.4;
            pointer-events: none;
            z-index: 5;
          }
        `;
        document.head.appendChild(style);

        const annotate = () => {
            for (const item of document.querySelectorAll("div[data-ow][data-oh]:not([data-xc-dim])")) {
                const w = item.getAttribute("data-ow");
                const h = item.getAttribute("data-oh");
                if (!w || !h) continue;
                item.setAttribute("data-xc-dim", "1");
                const holder = item.querySelector("a, div");
                if (!holder) continue;
                if (getComputedStyle(holder).position === "static") {
                    holder.style.position = "relative";
                }
                const badge = document.createElement("span");
                badge.className = "xc-img-dim";
                badge.textContent = `${w} × ${h}`;
                holder.appendChild(badge);
            }
        };
        annotate();
        let timer = null;
        new MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(annotate, 250);
        }).observe(document.body, { childList: true, subtree: true });
    }
})();
