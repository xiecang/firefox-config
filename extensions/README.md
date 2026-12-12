# 配套扩展与预设配置

本目录集中维护与 `userChrome.css` / `user.js` 联动的扩展配置，支持在 macOS / Windows 间快速复用。

| 扩展 | 核心功能 | 安装地址 | 配置文件 |
| :--- | :--- | :--- | :--- |
| **Sidebery** | 垂直树状标签页、多面板工作区、纯图标自动隐藏与 Tab Flip | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/sidebery/) | [`sidebery/sidebery-config.json`](./sidebery/sidebery-config.json) / [`sidebery/sidebery.css`](./sidebery/sidebery.css) |
| **Adaptive Tab Bar Colour (ATBC)** | 工具栏、标签栏与侧边栏随网页主色平滑变色（可选） | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/adaptive-tab-bar-colour/) | [`atbc/atbc_pref.json`](./atbc/atbc_pref.json) |
| **uBlock Origin** | 广告拦截、URL 追踪参数清理、AI 内容农场与站点弹窗过滤 | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/ublock-origin/) | [`ublock-origin/ublock-backup.txt`](./ublock-origin/ublock-backup.txt) / [`ublock-origin/my-filters.txt`](./ublock-origin/my-filters.txt) |
| **Header Editor** | 网络层外链直跳、图片防盗链修复与特定站点 UA 兼容 | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/header-editor/) | [`header-editor/rules.json`](./header-editor/rules.json) / [`header-editor/README.md`](./header-editor/README.md) |

> 开启 Firefox 本地调试端口后，可执行 `node scripts/import-extensions.mjs --port <PORT>` 一次性导入全部扩展配置与 [`userscripts/`](../userscripts/) 油猴脚本。

---

## 1. Sidebery

### 导入
1. 打开 **Sidebery 设置 → 帮助（Help）→ 导入数据（Import data）**。
2. 选择 [`sidebery/sidebery-config.json`](./sidebery/sidebery-config.json)，勾选 **设置（Settings）** 与 **样式（Styles）** 导入。
3. 单独更新样式可将 [`sidebery/sidebery.css`](./sidebery/sidebery.css) 粘贴到 **样式编辑器（Styles editor）→ Sidebar**。

### 内置交互
- **Tab Flip**：再次点击当前活动标签页，快速切回上一个活动标签（`tabsSecondClickActPrev: true`）。
- **长按卸载**：长按左键卸载标签页释放内存（`tabLongLeftClick: "unload"`）。
- **双击刷新**：双击标签页重新加载（`tabDoubleClick: "reload"`）。
- **树状管理**：打开新分支自动折叠其他分支（`autoFoldTabs: true`）；仅在折叠态关闭父标签时连带关闭子标签（`rmChildTabs: "folded"`）；未读标签显示提示点（`tabsUnreadMark: true`）；切换面板回到上次活动标签（`activateLastTabOnPanelSwitching: true`）。
- **自动隐藏切换**：点击侧栏顶栏 `📌` 或按 `Alt+S`，实时在「常驻展开 `268px`」与「`44px` 纯图标自动隐藏」间切换。

---

## 2. Adaptive Tab Bar Colour (ATBC)

1. 打开 **ATBC 设置 → 底部 Import settings**，选择 [`atbc/atbc_pref.json`](./atbc/atbc_pref.json) 导入。
2. 配合 [`chrome/css/adaptive-theme.css`](../chrome/css/adaptive-theme.css)，顶栏、地址栏与 Sidebery 以 `350ms` 平滑跟随网页主色，同时保留激活标签彩虹描边与 macOS 毛玻璃弹出菜单。

---

## 3. uBlock Origin 与 Header Editor

- **uBlock Origin**：详见 [`ublock-origin/README.md`](./ublock-origin/README.md)。
- **Header Editor**：详见 [`header-editor/README.md`](./header-editor/README.md)。
