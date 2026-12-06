# Firefox-Config

**English** | [简体中文](./README.zh-CN.md)

A clean, modern Firefox customization pack for **macOS & Windows** (latest stable **Firefox 161+**), featuring a minimalist wallpaper New Tab, refined horizontal & vertical (**Sidebery**) tab layouts, rounded webpage framing, iconized menus, 12 practical `userChromeJS` scripts, and zero-dependency one-click installers.

> **Compatibility**: Maintained for the latest stable Firefox release (verified on **Firefox 161.0.1**). Works great out of the box with Firefox's built-in **Light** theme — no color-theming add-on required.

---

## Visual Preview

### 1. Minimalist New Tab (Sidebar Closed)
Pure full-bleed Bing daily wallpaper with no search box or shortcut clutter, paired with a centered bookmarks bar and modern horizontal tabs.

![Minimalist New Tab with sidebar closed](./images/overview_newtab.jpg)

### 2. Horizontal Tabs, Containers & Iconized Menus (Sidebar Closed)
Close the sidebar anytime to return to a clean horizontal tab bar with per-site color accents, Multi-Account Container badges, a softly rounded webpage frame, and crisp monochrome icons across menus and submenus.

![Sidebar closed showing horizontal tab bar, containers, and iconized App Menu](./images/overview_horizontal.png)

### 3. Sidebery Vertical Tabs (Auto-Hide ↔ Pinned)
With Sidebery open, the sidebar automatically tucks into a clean icon-only strip with tightly grouped parent and child tabs—or click the pin button (`📌`) / press `Alt+S` anytime to keep it pinned open with the classic sidebar switcher menu.

![Sidebery auto-hide icon strip and pinned expanded mode comparison](./images/overview_sidebery.png)

---

## One-Click Installation

The installers require **no Node.js or Git**. They automatically locate your default Firefox profile, back up any existing `chrome/` folder and `user.js` with a timestamp, install the `fx-autoconfig` script loader, clear startup cache, and restart Firefox cleanly.

### macOS / Linux (`install.sh`)

```bash
# One-click install
curl -fsSL https://raw.githubusercontent.com/xiecang/firefox-config/master/install.sh | bash

# Also download recommended add-ons from Mozilla Add-ons
curl -fsSL https://raw.githubusercontent.com/xiecang/firefox-config/master/install.sh | bash -s -- --with-addons
```

From a local clone:

```bash
./install.sh --dry-run      # Preview planned changes without touching any files
./install.sh                # Full install + clear startup cache + restart Firefox
./install.sh --with-addons  # Full install + download recommended add-ons
```

### Windows PowerShell (`install.ps1`)

> Run PowerShell **as Administrator** so the installer can write `program/` (`fx-autoconfig`) into `C:\Program Files\Mozilla Firefox\`, or pass `-SkipProgram` to update only your profile.

```powershell
# One-click install
irm https://raw.githubusercontent.com/xiecang/firefox-config/master/install.ps1 | iex

# One-click install with recommended add-ons
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/xiecang/firefox-config/master/install.ps1))) -WithAddons
```

From a local clone:

```powershell
.\install.ps1 -DryRun       # Preview planned changes without touching any files
.\install.ps1               # Full install + clear startup cache + restart Firefox
.\install.ps1 -WithAddons   # Full install + download recommended add-ons
```

<details>
<summary><b>Installer Flags, Node.js Deploy & Manual Installation</b></summary>

#### Common Options
- **macOS / Linux (`install.sh`)**: `--profile <dir>`, `--profile-name <name>`, `--program-dir <dir>`, `--skip-program`, `--with-addons`, `--no-restart`, `--branch <ref>`, `--dry-run`.
- **Windows (`install.ps1`)**: `-Profile <dir>`, `-ProfileName <name>`, `-ProgramDir <dir>`, `-SkipProgram`, `-WithAddons`, `-NoRestart`, `-Branch <ref>`, `-DryRun`.

#### Developer Deployment via Node.js (`scripts/deploy.mjs`)
```bash
node scripts/deploy.mjs --clear-cache --restart --dry-run
node scripts/deploy.mjs --program --clear-cache --restart
```

#### Manual Installation
1. **Install `fx-autoconfig` (`program/`)**: Copy `program/config.js` and `program/defaults/` into your Firefox install directory:
   - **macOS**: `/Applications/Firefox.app/Contents/Resources/`
   - **Windows**: `C:\Program Files\Mozilla Firefox\` (next to `firefox.exe`)
2. **Install profile config**: Open `about:profiles`, open your default profile's **Root Directory**, and copy `chrome/` and `user.js` into it (on macOS, always copy rather than symlink).
3. **Clear Startup Cache**: Open `about:support` → click **Clear startup cache…** → restart Firefox.

![Locating Firefox profile root directory in about:profiles](./images/about_profiles.png)

</details>

---

## Companion Extensions & Presets

Ready-to-import presets are included in [`extensions/`](./extensions/) (detailed walkthrough in [`extensions/README.md`](./extensions/README.md)):

| Extension | Recommended | Role | Preset |
| :--- | :---: | :--- | :--- |
| **[Sidebery](https://addons.mozilla.org/firefox/addon/sidebery/)** | Recommended | Vertical tree tabs, workspaces, auto-hide icon mode & Tab Flip | [`extensions/sidebery/sidebery-config.json`](./extensions/sidebery/sidebery-config.json) |
| **[Multi-Account Containers](https://addons.mozilla.org/firefox/addon/multi-account-containers/)** | Recommended | Separate accounts cleanly with distinct color indicators & URL badges | Built-in styling (no import needed) |
| **[Adaptive Tab Bar Colour (ATBC)](https://addons.mozilla.org/firefox/addon/adaptive-tab-bar-colour/)** | Optional | Dynamically tints the toolbar to match each website's colors (completely optional — looks great without it) | [`extensions/atbc/atbc_pref.json`](./extensions/atbc/atbc_pref.json) |

**Quick Sidebery import**:
1. Open **Sidebery Settings** → **Help** → **Import data** → choose `extensions/sidebery/sidebery-config.json`.
2. Even before importing, the icon-only auto-hide layout applies automatically via `chrome/css/sidebery-content.css`.
3. Included quality-of-life actions: click the active tab again to jump back to your previous tab (**Tab Flip**), long-press left click to unload a tab and free memory, double-click to reload, and press **`Alt+S`** (or click `📌` in the sidebar header) anytime to pin or unpin the sidebar.

<details>
<summary><b>Optional Preview: With Adaptive Tab Bar Colour (ATBC) Installed</b></summary>

If you also install **ATBC** and import `extensions/atbc/atbc_pref.json`, the toolbar, capsule address bar, and Sidebery smoothly adapt to each website's colors while keeping menus and popups clean and readable:

![Optional Adaptive Tab Bar Colour preview](./images/overview_atbc.png)

</details>

---

## Feature Switches (`about:config` / `user.js`)

You can turn individual features on or off in `about:config` without editing any CSS:

| Preference | Default | What it does |
| :--- | :---: | :--- |
| `uc.tweak.hide-tabs-bar` | `true` | Automatically hides the top horizontal tab bar while Sidebery is open (restores it when Sidebery is closed) |
| `uc.tweak.sidebery-autohide` | `true` | Auto-hides Sidebery into a compact icon-only strip and expands on hover (`Alt+S` or `📌` toggles anytime) |
| `uc.tweak.rounded-corners` | `true` | Gives webpages a subtle rounded frame; turns off automatically in fullscreen |
| `uc.tweak.autohide-bookmarks` | `false` | Hides the centered bookmarks bar until you hover the address bar |
| `sidebar.revamp` | `false` | Keeps the classic sidebar header dropdown (switch panels or move the sidebar to the right) |

> **Customizing the New Tab**: By default, the New Tab shows only the clean daily wallpaper without a search box or shortcut icons. You can re-enable them anytime via the gear icon in the bottom-right corner of the New Tab page.

---

## Included Scripts & Shortcuts

### Built-in `userChromeJS` Scripts (`chrome/JS/`)

| Script | What it adds |
| :--- | :--- |
| `chrome/JS/buttonEvents.uc.js` | Live sidebar pin (`📌`) toggle; aligns Search/All Tabs next to Private Tab; middle-click address bar copies URL; right-click Reload bypasses cache; double-click sidebar header switches left/right side |
| `chrome/JS/KeyChanger.uc.js` + `chrome/JS/_keychanger.js` | Custom keyboard shortcuts (see table below) |
| `chrome/JS/MouseGestures.uc.js` | Right-drag mouse gestures & right-click + scroll wheel tab switching |
| `chrome/JS/tabTool.uc.js` | Double-click tab to close, scroll on tab bar to switch tabs, open images in a new tab |
| `chrome/JS/privateTab.uc.js` | Open a single private tab inside a normal window |
| `chrome/JS/addMenuPlus.uc.js` + `chrome/JS/_addmenu.js` | Customizable context & toolbar menus |
| `chrome/JS/BMMultiColumn.uc.js` | Multi-column bookmark menus |
| `chrome/JS/BookmarkOpt.uc.js` | Faster bookmark adding/updating/copying & bookmarks bar toggle |
| `chrome/JS/OpenBookModoki.uc.js` | Expanded folder tree and resizable height when editing bookmarks |
| `chrome/JS/QuickOpen.uc.js` | Quick panel for searching open tabs & history |
| `chrome/JS/AutoPopup.uc.js` | Automatically opens toolbar menus on hover |
| `chrome/JS/textLink_e10s.uc.js` | Double-click plain-text URLs on any page to open them |

### Handy Shortcuts (`chrome/JS/_keychanger.js`)

| Shortcut | Action |
| :--- | :--- |
| `Alt+S` | Pin Sidebery open / return to auto-hide mode |
| `Alt+F` | Show or hide the Bookmarks Toolbar |
| `Alt+Z` | Reopen last closed tab |
| `Alt+V` | Open URL from clipboard (or search Google if plain text) |
| `Alt+C` / `Ctrl+Shift+Alt+C` | Copy current page / all open tabs as Markdown links |
| `Alt+P` | View Page Info |
| `Alt+`` ` `` | Open Extensions menu |
| `F1` / `F2` / `F3` / `F4` | New tab / Previous tab / Next tab (or Find Next) / Duplicate tab |
| `Alt+F1` / `Alt+F2` / `Alt+F3` | Close current tab / Close tabs to the right / Close other tabs |

---

## Development & Verification

Requires **Node.js 22+** (no third-party npm packages):

```bash
# Static checks (user.js, JS syntax & Firefox 135–161 compat, CSS/icon links, README paths)
node scripts/check.mjs --strict

# Offline unit tests
node --test tests/*.test.mjs

# Create an isolated test profile without touching your daily Firefox
node scripts/dev-profile.mjs create
```

See [`AGENTS.md`](./AGENTS.md) and [`docs/agent-guides/README.md`](./docs/agent-guides/README.md) for engineering conventions and compatibility guides.
