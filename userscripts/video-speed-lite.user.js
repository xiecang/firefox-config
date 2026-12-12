// ==UserScript==
// @name         Video Speed Lite
// @namespace    https://github.com/xiecang/firefox-config
// @version      1.0.1
// @description  极简零卡顿 HTML5 视频快捷键（C/X/Z 调速、P 画中画、F 全屏、S 截图；零轮询、零 attachShadow、零跨标签存储广播，替代 549KB h5player）
// @author       xiecang
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0Ij4gPGRlZnM+IDxsaW5lYXJHcmFkaWVudCBpZD0iYmciIHgxPSIwIiB5MT0iMCIgeDI9IjEiIHkyPSIxIj4gPHN0b3Agb2Zmc2V0PSIwJSIgc3RvcC1jb2xvcj0iIzYzNjZmMSIvPiA8c3RvcCBvZmZzZXQ9IjEwMCUiIHN0b3AtY29sb3I9IiMyNTYzZWIiLz4gPC9saW5lYXJHcmFkaWVudD4gPC9kZWZzPiA8cmVjdCB4PSIyIiB5PSIyIiB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHJ4PSIxNCIgZmlsbD0idXJsKCNiZykiLz4gPHJlY3QgeD0iMi41IiB5PSIyLjUiIHdpZHRoPSI1OSIgaGVpZ2h0PSI1OSIgcng9IjEzLjUiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZmZmZiIgc3Ryb2tlLW9wYWNpdHk9IjAuMTgiLz4gPHBhdGggZD0iTTE2IDIxLjJjMC0xLjcgMS45LTIuNyAzLjMtMS44bDE0LjIgOS40YzEuMy44IDEuMyAyLjggMCAzLjZsLTE0LjIgOS40Yy0xLjQuOS0zLjMtLjEtMy4zLTEuOFYyMS4yeiIgZmlsbD0iI2ZmZmZmZiIgZmlsbC1vcGFjaXR5PSIwLjkyIi8+IDxwYXRoIGQ9Ik0zMy41IDIxLjJjMC0xLjcgMS45LTIuNyAzLjMtMS44TDUxIDI4LjhjMS4zLjggMS4zIDIuOCAwIDMuNmwtMTQuMiA5LjRjLTEuNC45LTMuMy0uMS0zLjMtMS44VjIxLjJ6IiBmaWxsPSIjZmZmZmZmIi8+IDwvc3ZnPg==
// @match        https://www.youtube.com/*
// @match        https://m.youtube.com/*
// @match        https://*.bilibili.com/*
// @match        https://www.douyin.com/*
// @match        https://v.qq.com/*
// @match        https://www.iqiyi.com/*
// @match        https://v.youku.com/*
// @match        https://www.zhihu.com/*
// @match        https://weibo.com/*
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://www.twitch.tv/*
// @match        https://www.ted.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    "use strict";

    const STEP = 0.25;
    const MIN_RATE = 0.25;
    const MAX_RATE = 8.0;
    const SEEK_SECONDS = 5;

    let hudEl = null;
    let hudTimer = null;

    function isEditable(el) {
        if (!el) return false;
        const tag = el.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
        if (el.isContentEditable) return true;
        return Boolean(el.closest?.('[contenteditable="true"], [role="textbox"]'));
    }

    function pickActiveVideo() {
        const videos = Array.from(document.querySelectorAll("video")).filter(v => {
            const rect = v.getBoundingClientRect();
            return rect.width > 80 && rect.height > 60 && v.readyState > 0;
        });
        if (!videos.length) return null;
        // Prefer playing video, else largest visible video
        const playing = videos.find(v => !v.paused && !v.ended);
        if (playing) return playing;
        return videos.sort((a, b) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            return rb.width * rb.height - ra.width * ra.height;
        })[0];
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
                padding: "6px 14px",
                borderRadius: "999px",
                background: "rgba(18, 18, 22, 0.84)",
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
        }, 1100);
    }

    function setRate(video, rate) {
        const clamped = Math.round(Math.min(MAX_RATE, Math.max(MIN_RATE, rate)) * 100) / 100;
        video.playbackRate = clamped;
        showHud(`倍速 ${clamped}x`);
    }

    function screenshot(video) {
        try {
            const canvas = document.createElement("canvas");
            canvas.width = video.videoWidth || video.clientWidth;
            canvas.height = video.videoHeight || video.clientHeight;
            canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(blob => {
                if (!blob) return showHud("截图失败（跨域受限）");
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `video-${Date.now()}.png`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 3000);
                showHud("已保存视频截图");
            }, "image/png");
        } catch (err) {
            showHud("截图失败（跨域受限）");
        }
    }

    window.addEventListener("keydown", (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
        if (isEditable(e.target)) return;

        const key = e.key.toLowerCase();
        if (!["c", "x", "z", "p", "s"].includes(key) && !(e.shiftKey && (key === "arrowleft" || key === "arrowright"))) {
            return;
        }

        const video = pickActiveVideo();
        if (!video) return;

        if (key === "c") {
            e.preventDefault();
            e.stopPropagation();
            setRate(video, video.playbackRate + STEP);
        } else if (key === "x") {
            e.preventDefault();
            e.stopPropagation();
            setRate(video, video.playbackRate - STEP);
        } else if (key === "z") {
            e.preventDefault();
            e.stopPropagation();
            setRate(video, video.playbackRate === 1 ? 2 : 1);
        } else if (key === "p" && e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            if (document.pictureInPictureElement) {
                document.exitPictureInPicture?.().catch(() => {});
            } else if (typeof video.requestPictureInPicture === "function") {
                video.requestPictureInPicture().catch(() => showHud("当前页面不支持画中画"));
            }
        } else if (key === "s" && e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            screenshot(video);
        } else if (e.shiftKey && key === "arrowright") {
            e.preventDefault();
            e.stopPropagation();
            video.currentTime = Math.min(video.duration || Infinity, video.currentTime + SEEK_SECONDS);
            showHud(`+${SEEK_SECONDS}s`);
        } else if (e.shiftKey && key === "arrowleft") {
            e.preventDefault();
            e.stopPropagation();
            video.currentTime = Math.max(0, video.currentTime - SEEK_SECONDS);
            showHud(`-${SEEK_SECONDS}s`);
        }
    }, true);
})();
