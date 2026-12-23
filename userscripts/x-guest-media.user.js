// ==UserScript==
// @name         X Guest Media
// @namespace    https://github.com/xiecang/firefox-config
// @version      1.1.0
// @description  在 X 访客页查看原图、播放视频，点击后通过 FxTwitter 加载公开回复和个人主页内容。
// @match        https://x.com/*
// @run-at       document-start
// @noframes
// @grant        GM_xmlhttpRequest
// @connect      api.fxtwitter.com
// @license      MIT
// ==/UserScript==

// Design references (independent implementation):
// https://greasyfork.org/scripts/602323 | https://greasyfork.org/scripts/559781
// https://github.com/zimza1abim/X-Twitter-Media-Downloader-Userscript
// Public conversation and profile timelines: https://docs.fxembed.com/api/twitter/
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
    /* The guest timeline ends in skeleton rows and a fixed sign-in prompt. */
    main:has(#xgm-feed) > aside:has(h2):has(a[href*="mode=login"]) { visibility: hidden; pointer-events: none; }
    #xgm-feed + [aria-hidden=true], ul:has(+ #xgm-feed[data-tab]) { display: none; }
    [data-xgm-tab]::after {
      content: "FxTwitter"; position: absolute; bottom: 3px; font-size: 10px;
      color: #1d9bf0; line-height: 12px;
    }
    [data-xgm-tabs] [data-tab-underline] { visibility: hidden; }
    [data-xgm-tabs] [aria-selected=true] [data-tab-underline] { visibility: visible; }
    #xgm-feed {
      --line: color-mix(in srgb, currentColor 13%, transparent);
      --muted: color-mix(in srgb, currentColor 65%, transparent);
      scroll-margin-top: 106px; overflow-anchor: none;
    }
    #xgm-feed button {
      display: block; width: 100%; padding: 16px 8px; border: 0; background: transparent;
      color: #1d9bf0; cursor: pointer; font-size: 15px; line-height: 20px;
    }
    #xgm-feed button:disabled { color: var(--muted); cursor: default; }
    #xgm-feed article, #xgm-feed button { border-top: 1px solid var(--line); }
    #xgm-feed article { display: flex; gap: 8px; padding: 12px 16px; font-size: 15px; line-height: 20px; }
    #xgm-feed article:hover, #xgm-feed button:enabled:hover {
      background: color-mix(in srgb, currentColor 4%, transparent);
    }
    #xgm-feed a { color: inherit; text-decoration: none; }
    #xgm-feed a:hover b, #xgm-feed time:hover { text-decoration: underline; }
    #xgm-feed .avatar { width: 40px; height: 40px; flex: none; border-radius: 50%; background: var(--line); }
    #xgm-feed .avatar img { border-radius: inherit; width: 100%; height: 100%; }
    #xgm-feed .body { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    #xgm-feed header, #xgm-feed footer { display: flex; align-items: center; gap: 5px; }
    #xgm-feed header a:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #xgm-feed header a:last-child { white-space: nowrap; }
    #xgm-feed header span, #xgm-feed header a:last-child, #xgm-feed footer { color: var(--muted); }
    #xgm-feed footer { margin-top: 10px; font-size: 13px; justify-content: space-between; }
    #xgm-feed footer span { display: flex; align-items: center; gap: 5px; }
    #xgm-feed .parent { color: #1d9bf0; font-size: 14px; }
    #xgm-feed .text { display: block; white-space: pre-wrap; }
    #xgm-feed .media {
      display: grid; gap: 2px; border-radius: 16px; overflow: hidden; margin-top: 10px;
      border: 1px solid var(--line);
    }
    #xgm-feed .media:has(> :nth-child(2)) { grid-template-columns: repeat(2, minmax(0,1fr)); }
    #xgm-feed .media img, #xgm-feed video { width: 100%; height: 100%; max-height: 510px; object-fit: cover; }
    #xgm-feed .media a:only-child img { object-fit: contain; }
    #xgm-feed video { background: black; object-fit: contain; }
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

  function icon(path, size) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const line = document.createElementNS(ns, "path");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    line.setAttribute("d", path);
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "currentColor");
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("stroke-width", "2");
    svg.append(line);
    return svg;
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
      btn.append(icon(path, 24));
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
    if (feed?.onTab(e)) return;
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

  const handle = s => typeof s === "string" && /^\w{1,15}$/.test(s);
  const statusID = s => typeof s === "string" && /^\d{1,20}$/.test(s);
  const label = (cn, en) => zh() ? cn : en;

  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  }

  // Never send the browser to arbitrary links, embeds or media hosts from the API.
  function imageURL(src, path) {
    if (typeof src !== "string" || !src.startsWith("https://pbs.twimg.com/")) return;
    const url = new URL(src);
    if (url.pathname.startsWith("/" + path + "/")) return url;
  }

  function appendMedia(body, items, path) {
    if (!Array.isArray(items)) return;
    const grid = node("div", "media");
    for (const [i, item] of items.slice(0, 4).entries()) {
      if (item?.type === "photo") {
        const url = imageURL(item.url, "media");
        if (!url) continue;
        url.searchParams.set("name", "medium");
        const a = node("a");
        a.href = path + "/photo/" + (i + 1);
        const img = node("img");
        img.loading = "lazy";
        img.alt = typeof item.altText === "string" && item.altText || label("图片", "Image");
        if (Number.isInteger(item.width) && item.width > 0 && Number.isInteger(item.height) && item.height > 0) {
          img.style.aspectRatio = item.width + " / " + item.height;
        }
        img.src = url.href;
        a.append(img);
        grid.append(a);
      } else if (["video", "gif"].includes(item?.type) && typeof item.url === "string" &&
          /^https:\/\/video\.twimg\.com\/[\w./-]+\.mp4(?:\?|$)/.test(item.url)) {
        const video = node("video");
        video.controls = video.playsInline = true;
        video.loop = item.type === "gif";
        video.preload = "none";
        const poster = imageURL(item.thumbnail_url, new URL(item.url).pathname.split("/")[1] + "_thumb");
        if (poster) video.poster = poster.href;
        video.src = item.url;
        grid.append(video);
      }
    }
    if (grid.childElementCount) body.append(grid);
  }

  function renderPost(post, conversation) {
    const author = post.author;
    const profile = "/" + author.screen_name;
    const path = profile + "/status/" + post.id;
    const row = node("article");
    const avatar = node("a", "avatar");
    avatar.href = profile;
    avatar.tabIndex = -1;
    avatar.setAttribute("aria-hidden", "true");
    const src = imageURL(author.avatar_url, "profile_images");
    if (src) {
      const img = node("img");
      img.alt = "";
      img.loading = "lazy";
      img.src = src.href;
      avatar.append(img);
    }
    const body = node("div", "body");
    const header = node("header");
    const name = node("a");
    name.href = profile;
    name.append(node("b", "", author.name || author.screen_name), node("span", "", " @" + author.screen_name));
    const permalink = node("a");
    permalink.href = path;
    const date = new Date(Number.isFinite(post.created_timestamp) ? post.created_timestamp * 1000 : NaN);
    const time = Number.isFinite(date.getTime()) ? date.toLocaleDateString(zh() ? "zh-CN" : "en-US",
      { month: "short", day: "numeric", year: "numeric" }) : label("查看帖子", "View post");
    permalink.append(node("span", "", "· "), node("time", "", time));
    header.append(name, permalink);
    body.append(header);
    const parent = post.replying_to;
    if (handle(parent?.screen_name) && statusID(parent.status) && parent.status !== conversation) {
      const link = node("a", "parent", label("回复 @", "Replying to @") + parent.screen_name);
      link.href = "/" + parent.screen_name + "/status/" + parent.status;
      body.append(link);
    }
    if (post.text) {
      const text = node("a", "text", post.text);
      text.dir = "auto";
      text.href = path;
      body.append(text);
    }
    appendMedia(body, post.media?.all, path);
    const stats = node("footer");
    const compact = new Intl.NumberFormat(zh() ? "zh-CN" : "en", { notation: "compact" });
    for (const [value, title, d] of [
      [post.replies, label("回复", "Replies"), "M12 3C0 3 0 16 8 18L8 22C25 15 25 3 12 3Z"],
      [post.reposts, label("转帖", "Reposts"), "M2 9L6 5L10 9M6 5V16Q6 19 9 19H13M22 15L18 19L14 15M18 19V8Q18 5 15 5H11"],
      [post.likes, label("喜欢", "Likes"), "M12 7C2-4-5 11 12 21C29 11 22-4 12 7Z"],
      [post.views, label("浏览", "Views"), "M4 20V12M9 20V4M14 20V10M19 20V7"],
    ]) {
      if (!Number.isSafeInteger(value) || value < 0) continue;
      const stat = node("span");
      stat.title = title;
      stat.setAttribute("aria-label", title + " " + value);
      stat.append(icon(d, 17), compact.format(value));
      stats.append(stat);
    }
    if (stats.childElementCount) body.append(stats);
    row.append(avatar, body);
    return row;
  }

  function nativeIDs(list) {
    const ids = new Set();
    for (const article of list.querySelectorAll("article")) {
      const href = article.querySelector('a[href*="/status/"]')?.pathname;
      const key = href?.match(/^\/\w+\/status\/(\d+)/)?.[1];
      if (key) ids.add(key);
    }
    return ids;
  }

  function timeline(list) {
    const match = location.pathname.match(/^\/(\w{1,15})(?:\/status\/(\d{1,20}))?\/?$/);
    if (!match) return;
    const [, user, id] = match;
    if (id && !nativeIDs(list).has(id)) return;
    const tabs = !id && document.querySelector('main [role="tablist"]');
    const choices = new Map();
    if (!id) {
      for (const tab of tabs?.querySelectorAll('a[role="tab"]') || []) {
        const mode = ["with_replies", "media"].find(key => tab.pathname.toLowerCase() === "/" + user.toLowerCase() + "/" + key);
        if (mode) choices.set(tab, mode);
      }
      if (!choices.size) return;
    }
    return { user, id, choices, tabs };
  }

  // Use the public banner's owner ID to avoid a second handle lookup at FxTwitter.
  function profileKey(user) {
    const banner = document.querySelector('main a[href="/' + user + '/header_photo" i] img');
    const key = banner?.src.match(/^https:\/\/pbs\.twimg\.com\/profile_banners\/(\d{1,20})\//)?.[1];
    return key ? "id:" + key : user;
  }

  function readPage(data, id) {
    const rows = id ? data?.replies : data?.results;
    const next = data?.cursor?.bottom;
    if (data?.code !== 200 || (id && data.status?.id !== id) || !Array.isArray(rows) ||
        (next != null && (typeof next !== "string" || next.length > 4096))) return;
    const posts = rows.filter(p => p?.type === "status" && statusID(p.id) &&
      handle(p.author?.screen_name) && p.author.protected === false &&
      typeof p.author.name === "string" && typeof p.text === "string");
    if (rows.length && !posts.length) return;
    return { posts, next };
  }

  let feed;
  function mount(list, { user, id, choices, tabs }) {
    const path = location.pathname;
    const profile = !id && profileKey(user);
    const box = node("div");
    box.id = "xgm-feed";
    const pages = new Map();
    const postsTab = tabs && tabs.querySelector('[role="tab"][aria-selected="true"]');
    for (const tab of choices.keys()) tab.setAttribute("data-xgm-tab", "");
    list.after(box);

    function current() {
      return feed?.box === box && box.isConnected && location.pathname === path && guest();
    }

    function page(mode) {
      const seen = new Set();
      const cursors = new Set();
      const rows = node("div");
      const button = node("button");
      button.type = "button";
      button.setAttribute("aria-live", "polite");
      let cursor, request;
      const more = id || mode === "with_replies" ? label("显示更多回复", "Show more replies") :
        mode === "media" ? label("显示更多媒体", "Show more media") : label("显示更多帖子", "Show more posts");
      function status(message, disabled = false) {
        button.textContent = message + " · FxTwitter";
        button.disabled = disabled;
      }
      status(more);
      function fail(res) {
        request = null;
        const code = res?.status >= 400 ? " (" + res.status + ")" : "";
        status(label("暂时无法加载", "Couldn’t load") + code + label("，点击重试", " · Try again"));
      }
      function load(event) {
        if (!event.isTrusted || event.button !== 0 || button.disabled || !current() || !button.isConnected) return;
        const endpoint = id ? "conversation/" + id : "profile/" + profile + (mode === "media" ? "/media" : "/statuses");
        const url = new URL("https://api.fxtwitter.com/2/" + endpoint);
        if (mode === "with_replies") url.searchParams.set("with_replies", "1");
        if (cursor) url.searchParams.set("cursor", cursor);
        status(label("正在加载…", "Loading…"), true);
        try {
          request = GM_xmlhttpRequest({
            method: "GET", url: url.href, anonymous: true, redirect: "error", timeout: 20000,
            responseType: "json", onerror: fail, ontimeout: fail,
            onload(res) {
              request = null;
              if (!current()) return;
              const result = res.status === 200 && readPage(res.response, id);
              if (!result) return fail(res);
              // X can finish inserting the initial replies while this page is in flight.
              if (!mode) for (const key of nativeIDs(list)) seen.add(key);
              let added = 0;
              for (const post of result.posts) {
                if (seen.has(post.id)) continue;
                if (mode === "with_replies" && (!post.replying_to?.status ||
                    post.author.screen_name.toLowerCase() !== user.toLowerCase())) continue;
                rows.append(renderPost(post, id));
                seen.add(post.id);
                added++;
              }
              cursor = result.next;
              if (!cursor || cursors.has(cursor)) {
                status(label("没有更多公开内容", "No more public posts"), true);
              } else {
                cursors.add(cursor);
                status(added ? more : label("本页没有新内容，查看下一页", "No new posts here. Show next page"));
              }
            },
          });
        } catch {
          fail();
        }
      }
      button.addEventListener("click", load);
      return { rows, button, load, cancel: () => request?.abort() };
    }

    function select(mode, event) {
      const first = !pages.has(mode);
      if (first) pages.set(mode, page(mode));
      const selected = pages.get(mode);
      box.toggleAttribute("data-tab", !!mode);
      if (tabs) {
        tabs.toggleAttribute("data-xgm-tabs", !!mode);
        postsTab?.setAttribute("aria-selected", String(!mode));
        for (const [tab, key] of choices) tab.setAttribute("aria-selected", String(key === mode));
      }
      box.replaceChildren(selected.rows, selected.button);
      if (event) {
        if (list.getBoundingClientRect().top < 0 || box.getBoundingClientRect().top < 0) {
          (mode ? box : list).scrollIntoView();
        }
        if (first) selected.load(event);
      }
    }
    select("");
    return {
      box, list, path,
      onTab(e) {
        if (!e.isTrusted || !tabs) return;
        const tab = e.target.closest?.('[role="tab"]');
        if (!tab) return;
        const mode = tab === postsTab && box.hasAttribute("data-tab") ? "" : choices.get(tab);
        if (mode === undefined || !current()) return;
        e.preventDefault();
        e.stopPropagation();
        select(mode, e);
        return true;
      },
      remove() {
        for (const entry of pages.values()) entry.cancel();
        if (tabs) {
          tabs.removeAttribute("data-xgm-tabs");
          postsTab?.setAttribute("aria-selected", "true");
          for (const tab of choices.keys()) {
            tab.setAttribute("aria-selected", "false");
            tab.removeAttribute("data-xgm-tab");
          }
        }
        box.remove();
      },
    };
  }

  function syncTimeline(enabled) {
    if (feed && (!enabled || feed.path !== location.pathname || !feed.box.isConnected || !feed.list.isConnected)) {
      feed.remove();
      feed = null;
    }
    if (!enabled || feed) return;
    const list = document.querySelector("main section ul:has(article)");
    if (!list) return;
    const route = timeline(list);
    if (route) feed = mount(list, route);
  }

  function playable(v) {
    const src = v.currentSrc || v.src;
    return !v.error && (src.startsWith("blob:https://x.com/") || src.startsWith("https://video.twimg.com/"));
  }

  const active = new Map();
  function update() {
    queued = false;
    const enabled = guest();
    syncTimeline(enabled);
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
    window.addEventListener("popstate", schedule);
    window.addEventListener("resize", schedule);
    schedule();
  }
  if (document.body) init();
  else document.addEventListener("DOMContentLoaded", init, { once: true });
})();
