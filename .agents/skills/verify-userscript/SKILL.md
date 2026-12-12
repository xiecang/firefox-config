---
name: verify-userscript
description: Local WYSIWYG verification workflow for userscripts/*.user.js and page-level JS changes. Use whenever modifying a userscript to visually inspect real rendered pages (before/after screenshots + DOM assertions) without pushing to GitHub or waiting on CDN caches.
---

# Userscript WYSIWYG Verification

Follow this loop whenever creating, fixing, or tuning any script under `userscripts/*.user.js`. Never declare a layout/DOM fix done from static inspection alone, and never rely on pushing to GitHub Raw (5-minute cache) just to preview a change.

## Mode 1: Automated Headless Firefox 161 Verification (Default)

Run `scripts/verify-userscript.mjs run` to inject the **local** script into a real isolated Firefox 161 tab, capture `before.png` and `after.png` at the target selector, and verify zero runtime errors plus DOM assertions:

```bash
node scripts/verify-userscript.mjs run \
  --url "https://www.v2ex.com/t/1263831" \
  --script userscripts/v2ex-lite.user.js \
  --scroll "#topic-replies" \
  --wait 2500 \
  --out /tmp/v2ex-verify
```

### Optional flags
- `--script <path>` (repeatable): inject multiple scripts in order (for example, test `v2ex-lite.user.js` alongside a downloaded copy of `AutoPager` to verify zero conflict).
- `--setup <js-file>`: run JS in page context **before** injecting the userscript (e.g., seed `localStorage` or simulate logged-in V2EX `.reply-threads-d` DOM).
- `--assert <js-file>`: return `{ ok: true/false, ...metrics }` after the script settles; non-`ok` or any uncaught page error exits with code `1`.
- `--profile <dir>`: reuse an existing isolated dev profile created by `scripts/dev-profile.mjs create` for faster repeat runs.

### Mandatory visual check
1. Open both `before.png` and `after.png` with `read_file` and inspect the actual pixels (avatars, alignment, rails, badges, pagination).
2. Read `report.json` to confirm `ok: true`, `errors: []`, and expected DOM metrics.
3. Clean up temporary `/tmp/*` output directories before finishing.

## Mode 2: Zero-Cache Live Preview in Daily Logged-In Firefox (Violentmonkey)

When a feature depends on authenticated cookies or account settings (such as V2EX `/notes` cloud tags, official logged-in `.reply-threads-d`, or Bilibili logged-in state):

1. Start the loopback-only zero-cache server (`Cache-Control: no-store`):
   ```bash
   node scripts/verify-userscript.mjs serve --port 18888
   ```
2. In Violentmonkey, temporarily install or point `@updateURL` to `http://127.0.0.1:18888/<name>.user.js` (or copy-edit directly in Violentmonkey's editor).
3. Click **Check for updates** after each local edit to verify immediately with zero GitHub push and zero CDN caching.
4. Once verified visually, stop the local server (`Ctrl+C`), run `node --check userscripts/*.user.js`, `node scripts/check.mjs --strict`, and `node --test tests/*.test.mjs`, then commit/push when authorized.

## Mode 3: Interactive Debugging via Firefox DevTools MCP / RDP

When you need live DOM/CSS inspection, computed styles, or breakpoint stepping on a real browser tab, combine `scripts/dev-profile.mjs` (see `debugging-firefox` skill) or the `firefox-devtools` MCP server (`navigate_page`, `evaluate_script`, `screenshot_page`) instead of guessing selectors from static HTML.
