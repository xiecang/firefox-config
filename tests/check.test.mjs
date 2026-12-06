import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  checkCssAndIcons,
  checkRepoHygiene,
  checkScripts,
  checkUserJs,
  runAllChecks
} from "../scripts/check.mjs";

function withTempRepo(setupFn, assertFn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ff-cfg-check-test-"));
  try {
    fs.mkdirSync(path.join(dir, "chrome", "JS"), { recursive: true });
    fs.mkdirSync(path.join(dir, "chrome", "utils"), { recursive: true });
    fs.mkdirSync(path.join(dir, "chrome", "css"), { recursive: true });
    fs.mkdirSync(path.join(dir, "chrome", "icons"), { recursive: true });
    setupFn(dir);
    assertFn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("checkUserJs rejects bare pref(), sandbox disabling, typos, and conflicting duplicates", () => {
  withTempRepo(
    dir => {
      fs.writeFileSync(
        path.join(dir, "user.js"),
        [
          'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);',
          'user_pref("toolkit.legacyUserProfileCustomizations.stylesheet", true);',
          'pref("browser.tabs.warnOnClose", false);',
          'user_pref("security.sandbox.content.level", 0);',
          'user_pref("demo.key", 1);',
          'user_pref("demo.key", 2);'
        ].join("\n"),
        "utf8"
      );
    },
    dir => {
      const issues = checkUserJs(dir);
      assert.ok(issues.some(i => i.message.includes("Forbidden non-user_pref")));
      assert.ok(issues.some(i => i.message.includes("missing trailing 's'")));
      assert.ok(issues.some(i => i.message.includes("content sandbox")));
      assert.ok(issues.some(i => i.message.includes('Conflicting pref "demo.key"')));
    }
  );
});

test("checkScripts flags Firefox 135-161 breaking APIs and missing UserScript header", () => {
  withTempRepo(
    dir => {
      fs.writeFileSync(
        path.join(dir, "chrome", "JS", "bad.uc.js"),
        [
          "// @name Bad",
          "// ==/UserScript==",
          'const x = Cu.import("resource://gre/modules/Foo.jsm");',
          'el.setAttribute("oncommand", "run()");',
          "alertsService.showAlertNotification();",
          "const fn = new Function('return 1');",
          "const w = el.ownerGlobal;",
          "SidebarUI.toggle('viewBookmarksSidebar');"
        ].join("\n"),
        "utf8"
      );
      fs.writeFileSync(
        path.join(dir, "chrome", "JS", "good.uc.js"),
        [
          "// ==UserScript==",
          "// @name Good",
          "// @compatibility Firefox 152",
          "// ==/UserScript==",
          "const w = el.relevantGlobal || el.ownerGlobal;",
          "const s = window.SidebarController || window.SidebarUI;"
        ].join("\n"),
        "utf8"
      );
    },
    dir => {
      const issues = checkScripts(dir);
      const bad = issues.filter(i => i.file === "chrome/JS/bad.uc.js");
      const good = issues.filter(i => i.file === "chrome/JS/good.uc.js");
      assert.equal(good.length, 0);
      assert.ok(bad.some(i => i.message.includes("Missing standard // ==UserScript==")));
      assert.ok(bad.some(i => i.message.includes("[cu-import]")));
      assert.ok(bad.some(i => i.message.includes("[inline-event-attr]")));
      assert.ok(bad.some(i => i.message.includes("[show-alert-notification]")));
      assert.ok(bad.some(i => i.message.includes("[csp-new-function]")));
      assert.ok(bad.some(i => i.message.includes("[owner-global]")));
      assert.ok(bad.some(i => i.message.includes("[sidebar-ui-legacy]")));
    }
  );
});

test("checkCssAndIcons catches broken @import, double-slash urls, legacy selectors, and orphans", () => {
  withTempRepo(
    dir => {
      fs.writeFileSync(path.join(dir, "chrome", "icons", "used.svg"), "<svg/>", "utf8");
      fs.writeFileSync(path.join(dir, "chrome", "icons", "unused.svg"), "<svg/>", "utf8");
      fs.writeFileSync(
        path.join(dir, "chrome", "userChrome.css"),
        '@import url("./css/active.css");\n@import url("./css/missing.css");\n',
        "utf8"
      );
      fs.writeFileSync(path.join(dir, "chrome", "userContent.css"), "", "utf8");
      fs.writeFileSync(
        path.join(dir, "chrome", "css", "active.css"),
        [
          '@supports -moz-bool-pref("foo") {}',
          "#sidebar-main { color: red; }",
          'a { background-image: url("../icons//used.svg"); }'
        ].join("\n"),
        "utf8"
      );
      fs.writeFileSync(path.join(dir, "chrome", "css", "orphan.css"), "body {}", "utf8");
    },
    dir => {
      const issues = checkCssAndIcons(dir);
      assert.ok(issues.some(i => i.message.includes("Broken @import target")));
      assert.ok(issues.some(i => i.message.includes("Double slash")));
      assert.ok(issues.some(i => i.message.includes("[moz-bool-pref]")));
      assert.ok(issues.some(i => i.message.includes("[sidebar-main-rename]")));
      assert.ok(issues.some(i => i.message.includes("Unreferenced CSS file")));
      assert.ok(issues.some(i => i.message.includes("1 unreferenced icon")));
    }
  );
});

test("clean minimal repository passes runAllChecks with zero errors and warnings", () => {
  withTempRepo(
    dir => {
      fs.writeFileSync(
        path.join(dir, "user.js"),
        'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);\n',
        "utf8"
      );
      fs.writeFileSync(path.join(dir, "chrome", "icons", "ok.svg"), "<svg/>", "utf8");
      fs.writeFileSync(path.join(dir, "chrome", "userChrome.css"), '@import url("./css/a.css");\n', "utf8");
      fs.writeFileSync(path.join(dir, "chrome", "userContent.css"), "", "utf8");
      fs.writeFileSync(
        path.join(dir, "chrome", "css", "a.css"),
        'a { background-image: url("../icons/ok.svg"); }\n',
        "utf8"
      );
      fs.writeFileSync(path.join(dir, "README.md"), "See `chrome/userChrome.css`.\n", "utf8");
    },
    dir => {
      assert.deepEqual(runAllChecks(dir), []);
      assert.deepEqual(checkRepoHygiene(dir), []);
    }
  );
});
