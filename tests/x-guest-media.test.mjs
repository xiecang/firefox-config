import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const src = readFileSync(new URL("../userscripts/x-guest-media.user.js", import.meta.url), "utf8");

// Only exercise DOM event decisions here. Real rendering and media require Firefox.
function page({ visitor = true, account = false, srcUrl = "blob:https://x.com/clip" } = {}) {
  const events = new Map();
  const listen = (name, fn) => events.set(name, fn);
  const marker = {
    closest: () => null,
    getClientRects: () => visitor ? [{}] : [],
  };
  function element(props) {
    const attrs = new Set();
    return {
      setAttribute: name => attrs.add(name),
      removeAttribute: name => attrs.delete(name),
      matches: selector => selector.split("[").slice(1).some(part => attrs.has(part.split("]")[0])),
      ...props,
    };
  }
  const cover = element({ position: "absolute", querySelector: () => ({}), isConnected: true });
  const video = element({
    controls: false, isConnected: true, closest: () => ({}), src: srcUrl, currentSrc: "",
  });
  video.parentElement = cover.parentElement = { children: [video, cover] };
  const document = {
    body: {}, head: { append() {} }, addEventListener: listen,
    createElement(tag) {
      assert.equal(tag, "style", "unexpected viewer creation");
      return {};
    },
    querySelector: () => account ? {} : null,
    querySelectorAll: selector => selector.includes("video") ? [video] : [marker],
  };
  vm.runInNewContext(src, {
    document, location: new URL("https://x.com/test/status/123"),
    window: { addEventListener: listen },
    MutationObserver: class { observe() {} },
    requestAnimationFrame: fn => fn(),
    getComputedStyle: el => el,
    URL,
  });
  return {
    video, cover, marker,
    dispatch: (type, event = {}) => events.get(type)(event),
  };
}

test("only the FxTwitter API is declared and no remote code is loaded", () => {
  const directives = name => [...src.matchAll(new RegExp("^//\\s+@" + name + "\\s+(.+)$", "gm"))].map(m => m[1].trim());
  assert.deepEqual(directives("match"), ["https://x.com/*"]);
  assert.deepEqual(directives("grant"), ["GM_xmlhttpRequest"]);
  assert.deepEqual(directives("connect"), ["api.fxtwitter.com"]);
  for (const tag of ["require", "resource"]) assert.deepEqual(directives(tag), []);
});

test("only a visible guest marker and a recognized clip enable native controls", () => {
  for (const input of [{ visitor: false }, { account: true }, { srcUrl: "" },
    { srcUrl: "https://video.twimg.com.example.org/test.mp4" }]) {
    assert.equal(page(input).video.controls, false);
  }
  const { video, marker, dispatch } = page();
  assert.equal(video.controls, true);
  marker.getClientRects = () => [];
  dispatch("pageshow");
  assert.equal(video.controls, false);
});

test("a late-loaded source is handled, an error or emptied source restores the controls", () => {
  const { video, dispatch } = page({ srcUrl: "" });
  video.currentSrc = "https://video.twimg.com/example.mp4";
  dispatch("loadstart");
  assert.equal(video.controls, true);
  video.error = { code: 4 };
  dispatch("error");
  assert.equal(video.controls, false);
  video.error = null;
  dispatch("loadstart");
  assert.equal(video.controls, true);
  video.currentSrc = "";
  dispatch("emptied");
  assert.equal(video.controls, false);
});

test("a video click keeps its browser default action and modified clicks pass through", () => {
  const { video, dispatch } = page();
  let stops = 0;
  const event = { button: 0, target: video, preventDefault: assert.fail, stopPropagation: () => stops++ };
  dispatch("click", event);
  assert.equal(stops, 1);
  for (const extra of [{ button: 1 }, { ctrlKey: true }, { shiftKey: true }, { metaKey: true }]) {
    dispatch("click", { ...event, ...extra });
  }
  assert.equal(stops, 1);
});

test("page fullscreen can move the clip and restore it after the controls", () => {
  const { video, cover, dispatch } = page();
  const mount = video.parentElement;
  const closest = video.closest;
  video.parentElement = { children: [video] };
  video.closest = () => null;
  dispatch("resize");
  assert(video.controls);
  video.parentElement = mount;
  video.closest = closest;
  mount.children = [cover, video];
  dispatch("resize");
  assert(video.controls);
  video.currentSrc = "https://example.org/other.mp4";
  dispatch("emptied");
  assert(!video.controls);
  video.currentSrc = "https://video.twimg.com/other.mp4";
  dispatch("loadstart");
  assert(video.controls);
});

test("no interception of external links or unresolved photo links", () => {
  const { dispatch } = page();
  for (const href of ["https://x.com/i/flow/login", "https://x.com/user/status/100/photo/1",
    "https://example.org/user/status/100/photo/1"]) {
    const target = new URL(href);
    target.closest = s => s.includes("/photo/") ? target : { querySelectorAll: () => [] };
    dispatch("click", { target, button: 0, preventDefault: assert.fail, stopPropagation: assert.fail });
  }
});

function guestTimeline(path = "/author/status/123", banner) {
  const events = new Map();
  const requests = [];
  const location = new URL("https://x.com" + path);
  let box;
  const marker = { closest: () => null, getClientRects: () => [{}] };
  const list = {
    ...createElement("ul"),
    after: el => { box = el; },
    querySelectorAll: () => ["123", "124"].map(id => ({
      querySelector: () => ({ pathname: "/author/status/" + id }),
    })),
  };
  function createElement(tag) {
    const attrs = new Set();
    return {
      tag, children: [], isConnected: true,
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      get childElementCount() { return this.children.length; },
      setAttribute(name) { attrs.add(name); },
      toggleAttribute(name, on) { if (on) attrs.add(name); else attrs.delete(name); },
      hasAttribute: name => attrs.has(name),
      getBoundingClientRect: () => ({ top: 1 }),
      addEventListener(name, listener) { this[name] = listener; },
      remove() { this.isConnected = false; },
    };
  }
  const posts = createElement("button");
  const media = { ...createElement("a"), pathname: "/Author/media" };
  const tabs = { ...createElement("nav"), querySelector: () => posts, querySelectorAll: () => [media] };
  const document = {
    documentElement: { lang: "en" }, body: {}, head: createElement("head"), addEventListener() {},
    createElement, createElementNS: (_, tag) => createElement(tag),
    querySelector(selector) {
      if (selector.includes("tablist")) return tabs;
      if (selector.includes("header_photo")) return banner;
      if (selector.includes("ul")) return list;
      return null;
    },
    querySelectorAll: selector => selector.includes("video") ? [] : [marker],
  };
  vm.runInNewContext(src, {
    document, location, URL, window: { addEventListener: (name, fn) => events.set(name, fn) },
    MutationObserver: class { observe() {} }, requestAnimationFrame: fn => fn(),
    GM_xmlhttpRequest(req) {
      requests.push(req);
      return { abort: () => { req.aborted = true; } };
    },
  });
  const [rows, button] = box.children;
  return {
    requests, button, rows,
    tab: (name, isTrusted = true) => events.get("click")({
      target: { closest: selector => selector.includes('role="tab"') ? (name === "media" ? media : posts) : null },
      button: 0, isTrusted, preventDefault() {}, stopPropagation() {},
    }),
    click: (isTrusted = true) => button.click({ isTrusted, button: 0 }),
    navigate() { location.pathname = "/home"; events.get("popstate")(); },
  };
}

function reply(id) {
  return { id, type: "status", author: { name: "Reader", screen_name: "reader", protected: false }, text: "hi" };
}

function respond(req, replies, cursor, id = "123") {
  req.onload({ status: 200, response: { code: 200, status: { id }, replies, cursor: { bottom: cursor } } });
}

test("reply pagination needs explicit clicks, skips duplicates and stops on repeated cursors", () => {
  const { requests, click, button, rows } = guestTimeline();
  click(false);
  assert.equal(requests.length, 0);
  click();
  click();
  assert.equal(requests.length, 1);
  const [first] = requests;
  assert.equal(first.url, "https://api.fxtwitter.com/2/conversation/123");
  assert.equal(first.method, "GET");
  assert.equal(first.anonymous, true);
  assert.equal(first.redirect, "error");
  respond(first, [reply("124"), reply("125"), reply("125")], "+/&x=1");
  assert.equal(rows.childElementCount, 1);
  assert.equal(requests.length, 1);
  click();
  assert.equal(requests[1].url, first.url + "?cursor=%2B%2F%26x%3D1");
  respond(requests[1], [reply("125"), reply("126")], "+/&x=1");
  assert.equal(rows.childElementCount, 2);
  assert(button.disabled);
  click();
  assert.equal(requests.length, 2);
});

test("errors and unrelated responses wait for retry, navigation cancels late replies", () => {
  const { requests, button, click, rows, navigate } = guestTimeline();
  click();
  requests[0].onerror();
  assert.match(button.textContent, /Try again/);
  click();
  respond(requests[1], [reply("125")], "", "999");
  assert.match(button.textContent, /Try again/);
  assert.equal(requests.length, 2);
  click();
  navigate();
  assert(requests[2].aborted);
  respond(requests[2], [reply("125")]);
  assert.equal(rows.childElementCount, 0);
});

test("untrusted replies cannot supply markup, off-site media or unsafe profile links", () => {
  const { requests, click, rows } = guestTimeline();
  click();
  const malicious = { ...reply("125"), text: "<img src=x>", created_timestamp: { toString: null },
    media: { all: [
      { type: "photo", url: "https://pbs.twimg.com.example.org/media/abc.jpg" },
      { type: "video", url: "https://video.twimg.com@evil.example/v.mp4" },
    ] } };
  respond(requests[0], [malicious, { ...reply("126"), author: { name: "Bad", screen_name: "/bad", protected: false } },
    { ...reply("127"), author: { name: "Private", screen_name: "hidden", protected: true } }]);
  assert.equal(rows.childElementCount, 1);
  function walk(el) { return [el, ...el.children.flatMap(walk)]; }
  const elements = walk(rows);
  assert(elements.some(el => el.textContent === malicious.text && el.href === "/reader/status/125"));
  assert(!elements.some(el => el.src));
});

test("profile tabs use the public banner ID or fall back to the handle and reuse loaded pages", () => {
  for (const [banner, key] of [
    [{ src: "https://pbs.twimg.com/profile_banners/12345/6789/1500x500" }, "id:12345"],
    [{ src: "https://example.org/profile_banners/12345/6789/1500x500" }, "author"],
    [null, "author"],
  ]) {
    const { requests, click, tab } = guestTimeline("/author", banner);
    tab("media", false);
    assert.equal(requests.length, 0);
    click();
    assert.equal(requests[0].url, "https://api.fxtwitter.com/2/profile/" + key + "/statuses");
    requests[0].onload({ status: 200, response: { code: 200, results: [reply("125")] } });
    tab("media");
    assert.equal(requests[1].url, "https://api.fxtwitter.com/2/profile/" + key + "/media");
    requests[1].onload({ status: 200, response: { code: 200, results: [] } });
    tab("posts");
    tab("media");
    assert.equal(requests.length, 2);
  }
});
