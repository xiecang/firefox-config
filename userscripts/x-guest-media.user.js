// ==UserScript==
// @name         X Guest Media
// @namespace    https://github.com/xiecang/firefox-config
// @version      1.0.3
// @description  在 X 访客页查看公开大图，并用浏览器原生控件操作已加载的视频。
// @match        https://x.com/*
// @run-at       document-start
// @noframes
// @grant        none
// @license      MIT
// ==/UserScript==

// Design references (independent implementation):
// https://greasyfork.org/scripts/602323 | https://greasyfork.org/scripts/559781
// https://github.com/zimza1abim/X-Twitter-Media-Downloader-Userscript
(() => {
  "use strict";

  const guestLink = [
    'a[href^="/i/jf/onboarding/"][href*="mode=login"]',
    'a[href^="/i/flow/login"]', 'a[href="/login"]', '[data-testid="loginButton"]',
  ].join(",");
  const account = '[data-testid="SideNav_AccountSwitcher_Button"], nav a[href="/home"], a[href="/compose/post"]';
  const posts = 'article, [data-testid="tweet"]';
  const videoSelector = 'article video, [data-testid="tweet"] video';
  const zh = () => (document.documentElement.lang || navigator.language).startsWith("zh");

  function guest() {
    if (document.querySelector(account)) return false;
    return Array.from(document.querySelectorAll(guestLink)).some(link =>
      !link.closest('article, [role="dialog"], dialog') && link.getClientRects().length > 0
    );
  }

  const css = `
    [data-xgm-cover] { display: none !important; }
    video[data-xgm-native] { pointer-events: auto !important; }
    html:has(#xgm-gallery[open]) { overflow: hidden !important; }
    #xgm-gallery {
      position: fixed; inset: 0; width: 100%; height: 100%;
      max-width: none; max-height: none; margin: 0; padding: 0;
      border: none; background: transparent; color: white; overflow: hidden;
      font: 600 14px/1 system-ui,sans-serif; color-scheme: dark;
    }
    #xgm-gallery::backdrop { background: rgb(0 0 0 / 94%); }
    #xgm-gallery .stage {
      display: flex; width: 100%; height: 100%; overflow: auto;
      overscroll-behavior: contain; touch-action: pan-y pinch-zoom;
    }
    #xgm-gallery img {
      display: block; margin: auto; max-width: 100%; max-height: 100%;
      width: auto; height: auto; cursor: zoom-in; user-select: none;
    }
    #xgm-gallery .zoom { touch-action: auto; }
    #xgm-gallery .zoom img { max-width: none; max-height: none; cursor: zoom-out; }
    #xgm-gallery button, #xgm-gallery output {
      position: absolute; display: grid; place-items: center;
      background: rgb(20 24 28 / 78%); color: white; border-radius: 99px;
      border: 0; padding: 0; line-height: 1;
    }
    #xgm-gallery button { width: 44px; height: 44px; cursor: pointer; }
    #xgm-gallery button:hover { background: #39434a; }
    #xgm-gallery button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    #xgm-gallery [hidden] { display: none; }
    #xgm-gallery .close { top: 14px; left: 14px; }
    #xgm-gallery .prev, #xgm-gallery .next { top: calc(50% - 22px); }
    #xgm-gallery .prev { left: 14px; }
    #xgm-gallery .next { right: 14px; }
    #xgm-gallery output {
      bottom: 18px; left: 50%; transform: translateX(-50%); padding: 9px 14px;
      white-space: nowrap; pointer-events: none; font-variant-numeric: tabular-nums;
    }
  `;

  function photoKey(link) {
    if (link?.origin !== location.origin) return;
    return link.pathname.match(/^\/[^/]+\/status\/(\d+)\/photo\/(\d+)\/?$/);
  }

  function photos(post, id) {
    const group = new Map();
    for (const link of post.querySelectorAll('a[href*="/photo/"]')) {
      const match = photoKey(link);
      if (match?.[1] !== id) continue;
      // X sometimes positions the hit area beside the image instead of wrapping it.
      const selector = 'img[src^="https://pbs.twimg.com/media/"]';
      const img = link.querySelector(selector) || link.parentElement.querySelector(selector);
      if (!img) continue;
      const orig = new URL(img.src);
      orig.searchParams.set("name", "orig");
      const number = Number(match[2]);
      // The visible srcset candidate may already be cached at a different size.
      const current = img.currentSrc;
      const thumb = current?.startsWith("https://pbs.twimg.com/media/") ? current : img.src;
      group.set(number, { number, thumb, full: orig.href, alt: img.alt });
    }
    return [...group.values()].sort((a, b) => a.number - b.number);
  }

  let viewer;
  function show(items, index, opener) {
    const dialog = document.createElement("dialog");
    dialog.id = "xgm-gallery";
    dialog.setAttribute("aria-label", zh() ? "查看图片" : "Image viewer");
    const stage = document.createElement("div");
    stage.className = "stage";
    const count = document.createElement("output");
    count.setAttribute("aria-live", "polite");
    dialog.append(stage, count);
    function button(cls, label, path, action) {
      const btn = document.createElement("button");
      btn.className = cls;
      btn.setAttribute("aria-label", label);
      btn.title = label;
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      const line = document.createElementNS(ns, "path");
      svg.setAttribute("width", "24");
      svg.setAttribute("height", "24");
      line.setAttribute("d", path);
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", "currentColor");
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("stroke-width", "2");
      svg.append(line);
      btn.append(svg);
      btn.onclick = action;
      dialog.append(btn);
      return btn;
    }

    button("close", zh() ? "关闭" : "Close", "M6 6L18 18M6 18L18 6", () => dialog.close());
    const prev = button("prev", zh() ? "上一张" : "Previous", "M15 5L8 12L15 19", () => move(-1));
    const next = button("next", zh() ? "下一张" : "Next", "M9 5L16 12L9 19", () => move(1));

    function move(delta) {
      if (!items[index + delta]) return;
      index += delta;
      const { thumb, full, alt } = items[index];
      const img = new Image();
      img.draggable = false;
      img.alt = alt || (zh() ? "图片" : "Image");
      img.src = thumb;
      stage.classList.remove("zoom");
      stage.replaceChildren(img);
      stage.scrollTo(0, 0);
      prev.hidden = index === 0;
      next.hidden = index === items.length - 1;
      count.hidden = items.length === 1;
      count.textContent = (index + 1) + " / " + items.length;

      const large = new Image();
      large.onload = () => {
        if (img.isConnected) img.src = full;
      };
      large.onerror = () => {
        if (!img.isConnected) return;
        count.hidden = false;
        count.textContent = zh() ? "原图加载失败，显示预览图" : "Original unavailable · Preview";
      };
      large.src = full;
      img.onclick = e => {
        const rect = img.getBoundingClientRect();
        const x = (e.clientX - rect.x) / rect.width;
        const y = (e.clientY - rect.y) / rect.height;
        if (stage.classList.toggle("zoom")) {
          stage.scrollTo(img.width * x - stage.clientWidth / 2, img.height * y - stage.clientHeight / 2);
        }
      };
    }

    let start;
    stage.addEventListener("touchstart", e => {
      start = e.touches.length === 1 && !stage.classList.contains("zoom") ? e.touches[0] : null;
    }, { passive: true });
    stage.addEventListener("touchend", e => {
      if (!start) return;
      const end = e.changedTouches[0];
      const dx = end.clientX - start.clientX;
      if (Math.abs(dx) > Math.max(50, Math.abs(end.clientY - start.clientY))) {
        e.preventDefault();
        move(dx < 0 ? 1 : -1);
      }
      start = null;
    }, { passive: false });
    stage.onclick = e => { if (e.target === stage) dialog.close(); };

    function onKey(e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      if (e.key === "Escape") dialog.close();
      else if (e.key === "ArrowLeft") move(-1);
      else if (e.key === "ArrowRight") move(1);
      else return;
      e.stopImmediatePropagation();
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey, true);
    dialog.onclose = () => {
      window.removeEventListener("keydown", onKey, true);
      dialog.remove();
      viewer = null;
      const target = opener.isConnected ? opener :
        Array.from(document.querySelectorAll('a[href*="/photo/"]')).find(el => el.href === opener.href);
      target?.focus({ preventScroll: true });
    };
    document.body.append(dialog);
    // X replaces the original link when the first batch of replies arrives.
    viewer = { dialog, path: location.pathname };
    dialog.showModal();
    move(0);
  }

  window.addEventListener("click", e => {
    if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target.matches?.("video[data-xgm-native]")) {
      // Preserve the browser's own default actions, including play and seek.
      e.stopPropagation();
      return;
    }
    const link = e.target.closest?.('a[href*="/photo/"]');
    const key = photoKey(link);
    const post = link?.closest(posts);
    if (!key || !post || viewer || !guest()) return;
    const items = photos(post, key[1]);
    const index = items.findIndex(item => item.number === Number(key[2]));
    if (index < 0) return;
    e.preventDefault();
    e.stopPropagation();
    show(items, index, link);
  }, true);

  function playable(v) {
    const src = v.currentSrc || v.src;
    return !v.error && (src.startsWith("blob:https://x.com/") || src.startsWith("https://video.twimg.com/"));
  }

  const active = new Map();
  function update() {
    queued = false;
    const enabled = guest();
    if (viewer && (location.pathname !== viewer.path || document.querySelector(account))) viewer.dialog.close();
    for (const [video, state] of active) {
      // Web Video Toolbox moves the video out for page fullscreen, then appends
      // it after the overlay. Keep ownership while detached from the article.
      if (enabled && video.isConnected && state.cover.isConnected && playable(video) &&
          (video.parentElement === state.cover.parentElement || !video.closest(posts))) {
        if (!video.controls) video.controls = true;
        continue;
      }
      state.cover.removeAttribute("data-xgm-cover");
      video.removeAttribute("data-xgm-native");
      video.controls = state.controls;
      active.delete(video);
    }
    if (!enabled) return;
    for (const v of document.querySelectorAll(videoSelector)) {
      if (active.has(v) || !playable(v) || !v.closest('[role="group"], [data-testid="videoPlayer"]')) continue;
      const cover = Array.from(v.parentElement.children).find(el =>
        el !== v && el.querySelector('button, [role="button"]') && getComputedStyle(el).position === "absolute"
      );
      if (!cover) continue;
      active.set(v, { cover, controls: v.controls });
      v.setAttribute("data-xgm-native", "");
      v.controls = true;
      cover.setAttribute("data-xgm-cover", "");
    }
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  }
  function init() {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("loadstart", schedule, true);
    document.addEventListener("emptied", schedule, true);
    document.addEventListener("error", schedule, true);
    window.addEventListener("pageshow", schedule);
    window.addEventListener("resize", schedule);
    schedule();
  }
  if (document.body) init();
  else document.addEventListener("DOMContentLoaded", init, { once: true });
})();
