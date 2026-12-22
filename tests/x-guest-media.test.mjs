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

test("userscript needs no cross-origin privileges or external dependencies", () => {
  const directives = name => [...src.matchAll(new RegExp("^//\\s+@" + name + "\\s+(.+)$", "gm"))].map(m => m[1].trim());
  assert.deepEqual(directives("match"), ["https://x.com/*"]);
  assert.deepEqual(directives("grant"), ["none"]);
  for (const tag of ["connect", "require", "resource"]) assert.deepEqual(directives(tag), []);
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
