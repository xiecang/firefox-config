# Firefox-Config

面向 **macOS + Windows 最新稳定版 Firefox** 的个人定制发行包，集成 `fx-autoconfig` Loader、`userChromeJS` 增强脚本、界面/新标签页样式、精简可控 `user.js` 以及自动化质检与部署工具。

> **兼容性说明**：仅针对最新稳定版 Firefox 维护，当前已在 **Firefox 161.0.1（macOS）** 完成隔离真机 RDP 验证。
>
> **彩虹标签样式提示**：在 Firefox 主题设置中启用浅色主题（Light）即可显示彩色标签效果。

## 效果预览

![Overview1](https://raw.githubusercontent.com/xiecang/firefox-config/master/images/overview_1.png)
![Overview2](https://raw.githubusercontent.com/xiecang/firefox-config/master/images/overview_2.png)

## 核心特性与目录结构

- **`program/`**：AutoConfig 引导文件（`config.js`、`defaults/pref/config-prefs.js`）。
- **`chrome/utils/`**：[MrOtherGuy/fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig)（v0.10.16，已补齐 Firefox 152+ `relevantGlobal` 回退）。
- **`chrome/JS/`**：12 个活跃 UC 脚本及配套配置（`_addmenu.js`、`_keychanger.js`）。
- **`chrome/css/` & `chrome/userChrome.css` & `chrome/userContent.css`**：菜单图标、弹出面板、侧边栏、标签栏、书签、新标签页与 Sidebery 隐藏原生标签栏样式（`chrome/css/tweaks/hide-tabs-bar.css`）。
- **`user.js`**：精简可控版配置（零非法 `pref()`、保留内容沙盒安全边界、去除陈旧冗余项）。
- **`scripts/` & `tests/`**：零依赖（Node.js 22+）静态质检、隔离测试 Profile、部署同步脚本与离线单测。

### 已集成 UC 脚本一览

| 脚本 | 说明 |
|---|---|
| `chrome/JS/addMenuPlus.uc.js` + `chrome/JS/_addmenu.js` | 自定义右键/工具栏菜单（Firefox 135–161 兼容） |
| `chrome/JS/KeyChanger.uc.js` + `chrome/JS/_keychanger.js` | 自定义快捷键（含 `F1–F4`、`Alt+P/V/C/Z` 等） |
| `chrome/JS/MouseGestures.uc.js` | 自定义鼠标手势与右键滚轮切标签 |
| `chrome/JS/buttonEvents.uc.js` | 工具栏/地址栏按钮增强（中键复制 URL、右键刷新去缓存、侧栏切换等） |
| `chrome/JS/tabTool.uc.js` | 双击关标签、新标签查看图片、标签栏滚轮切标签 |
| `chrome/JS/privateTab.uc.js` | 单标签隐私容器（基于 `UC_API`，支持 Firefox 152–161） |
| `chrome/JS/BMMultiColumn.uc.js` | 多列书签菜单 |
| `chrome/JS/BookmarkOpt.uc.js` | 书签添加/更新/复制增强与书签栏切换按钮 |
| `chrome/JS/OpenBookModoki.uc.js` | 书签编辑面板展开目录树与可调高度 |
| `chrome/JS/QuickOpen.uc.js` | 快速打开与标签/历史增强面板 |
| `chrome/JS/AutoPopup.uc.js` | 悬停自动弹出菜单 |
| `chrome/JS/textLink_e10s.uc.js` | 双击纯文本链接直接打开 |

## 安装与部署

### 1. 安装垂直标签扩展（Sidebery）

安装 [Sidebery](https://addons.mozilla.org/en-US/firefox/addon/sidebery/)（也兼容 Tree Style Tab / Tab Center Reborn）。默认配置通过 `user.js` 中的 `uc.tweak.hide-tabs-bar` 配合 `chrome/css/tweaks/hide-tabs-bar.css` 在 Sidebery 打开时隐藏原生水平标签栏；如需保留原生标签栏，将 `user.js` 中 `uc.tweak.hide-tabs-bar` 设为 `false` 即可。

### 2. 一键部署（推荐，自动备份旧配置）

在 Firefox 地址栏打开 `about:profiles`，找到默认配置的 **根目录（Root Directory）** 路径，执行：

```bash
# 先预览变更（不写入任何文件）
node scripts/deploy.mjs --profile "<你的Profile根目录>" --dry-run

# 正式部署 chrome/ 与 user.js（默认 copy 模式，自动时间戳备份旧文件）
node scripts/deploy.mjs --profile "<你的Profile根目录>"

# 如需同时部署 program/ 到 Firefox 安装目录：
# macOS:
node scripts/deploy.mjs --profile "<你的Profile根目录>" --program "/Applications/Firefox.app/Contents/Resources"
# Windows:
node scripts/deploy.mjs --profile "<你的Profile根目录>" --program "C:\Program Files\Mozilla Firefox"
```

> **macOS 提示**：请保持默认 `--mode copy`。Firefox 内容进程沙盒会阻止跨软链读取 Profile 目录外的 `chrome/userContent.css`（报错 `0x80520015`）。

### 3. 手动部署

1. **安装 `program/` 内容**：将 `program/config.js` 与 `program/defaults/` 复制到 Firefox 资源目录：
   - **macOS**：`/Applications/Firefox.app/Contents/Resources/`
   - **Windows**：`C:\Program Files\Mozilla Firefox\`（与 `firefox.exe` 同级）
2. **安装 Profile 配置**：打开 `about:profiles` 进入默认 Profile 根目录，复制 `chrome/` 与 `user.js` 进去。

![about:profiles](https://raw.githubusercontent.com/xiecang/firefox-config/master/images/about_profiles.png)

### 4. 清除启动缓存（Startup Cache）

修改 `chrome/utils/` 或首次部署后，打开 `about:support`，点击右上角 **“清除启动缓存…”（Clear startup cache）** 并重启 Firefox。

## 开发、质检与真机验证

需要 Node.js 22+（无第三方 npm 依赖）：

```bash
# 1. 全仓静态质检（user.js / JS 语法与 Fx 135-161 废弃 API / CSS 断链与图标 / 仓库卫生）
node scripts/check.mjs --strict

# 2. 离线单元测试
node --test tests/*.test.mjs
node .agents/skills/debugging-firefox/scripts/firefox-rdp.test.mjs

# 3. 创建隔离测试 Profile（不触碰日常 Profile），并通过 RDP 真机检视
node scripts/dev-profile.mjs create
```

AI 协作规范与兼容性指南详见 [`AGENTS.md`](AGENTS.md) 与 [`docs/agent-guides/README.md`](docs/agent-guides/README.md)。
