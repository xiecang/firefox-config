# 配套扩展与一键导入配置

本目录集中维护与本仓库 `userChrome.css` / `user.js` 深度联动的扩展配置，支持在 macOS / Windows 间快速复用。

| 扩展 | 作用 | 安装地址 | 本仓库配置文件 |
| :--- | :--- | :--- | :--- |
| **Sidebery** | 垂直树状标签页、多面板工作区、悬停折叠与 Tab Flip | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/sidebery/) | [`sidebery/sidebery-config.json`](./sidebery/sidebery-config.json) / [`sidebery/sidebery.css`](./sidebery/sidebery.css) |
| **Adaptive Tab Bar Colour (ATBC)** | （可选）工具栏与侧边栏随网页主色动态变色，不装同样清爽协调 | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/adaptive-tab-bar-colour/) | [`atbc/atbc_pref.json`](./atbc/atbc_pref.json) |
| **uBlock Origin** | 广告与追踪过滤、替代 ClearURLs / Google Hit Hider / 知乎弹窗油猴脚本 | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/ublock-origin/) | [`ublock-origin/ublock-backup.txt`](./ublock-origin/ublock-backup.txt) / [`ublock-origin/my-filters.txt`](./ublock-origin/my-filters.txt) |
| **Header Editor** | 网络层外链直跳、图片反盗链与 Firefox UA 兼容（替代 `redirect 外链跳转` 油猴脚本） | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/header-editor/) | [`header-editor/rules.json`](./header-editor/rules.json) / [`header-editor/README.md`](./header-editor/README.md) |

---

## 1. Sidebery 导入与高频实用操作

### 一键导入
1. 打开 **Sidebery 设置** → **帮助（Help）** → **导入数据（Import data）**。
2. 选择 [`sidebery/sidebery-config.json`](./sidebery/sidebery-config.json)，勾选 **设置（Settings）** 与 **样式（Styles）** 导入即可（旧样式会自动以注释保留）。
3. 如只想单独更新样式，可将 [`sidebery/sidebery.css`](./sidebery/sidebery.css) 粘贴到 **样式编辑器（Styles editor）→ Sidebar**。

### 已内置的高效操作（也可在 Sidebery 设置中单独开关）
- **单击当前标签回到上次浏览的标签（Tab Flip）**：
  - 路径：`Sidebery 设置 → 鼠标 → 单击活动标签页时激活先前活动的标签页`（`tabsSecondClickActPrev: true`）。
  - 可在两个页面间反复点同一个标签来回秒切，非常适合对照文档与代码。
- **长按左键快速卸载标签释放内存**：`鼠标 → 长按左击标签页 → 卸载`（`tabLongLeftClick: "unload"`），无需额外装休眠扩展也能随手休眠大内存页。
- **双击标签刷新页面**：`鼠标 → 双击标签页 → 重新加载`（`tabDoubleClick: "reload"`，也可改成复制/卸载）。
- **自动折叠非活动树分支**：`标签页树 → 打开另一个标签页分支时自动折叠分支`（`autoFoldTabs: true`），打开几十个子标签依然保持简洁。
- **安全的父子关闭策略**：`标签页树 → 与父项一起关闭子标签页 → 仅折叠时（folded）`（`rmChildTabs: "folded"`），展开状态下关父标签不误删子标签，折叠后关父标签可一键清整棵分支。
- **未读标签提示点**：`标签页 → 在未读标签页上显示标记`（`tabsUnreadMark: true`）。
- **切换面板自动回到上次浏览标签**：`面板 → 在面板切换时激活上一个活动标签页`（`activateLastTabOnPanelSwitching: true`）。
- **颜色同步**：`外观 → 配色方案 → Firefox`（`colorScheme: "ff"`），与 ATBC 同步变色；关闭 Sidebery 内部动画（`animations: false`），统一由 `userChrome.css` 负责丝滑展开过渡。

### 自动隐藏收起模式下的子标签图标取舍
- 默认在 [`sidebery.css`](./sidebery/sidebery.css) 的 `@media (max-width: 64px)` 中采用**纯图标 + 微缩进封顶策略**：
  - 隐藏全部标题文字、关闭按钮与计数角标，杜绝 `44px` 窄条出现半截文字；
  - 将树缩进压缩为 `5px` 且在 2 层封顶（最大 `8px`），父子组内间距收紧至 `1px`（子卡片高度 `25px`）、组间留白 `4px`，并在子标签左侧画一条 `2px` 柔和层级竖线——**既保证所有父/子标签 16px 图标 100% 完整不被裁切，又能一眼看出父子分组归属**；
  - 若更喜欢所有图标严格垂直居中对齐，把 `sidebery.css` `@media (max-width: 64px)` 中的 `--tabs-indent: 5px !important;` 改为 `0px !important;`（并删除 `padding-left: 8px` 规则）即可，仅靠左侧 2px 层级竖线与紧凑行距区分父子关系。

### 配套 `user.js` 开关与快捷固定方式
- **一键固定 / 恢复自动隐藏（无需重启）**：
  - 点击侧边栏顶栏关闭按钮 `×` 左侧的 **图钉按钮（`📌`）**，或按快捷键 **`Alt+S`**，即可实时切换「常驻展开 `268px`」与「`44px` 纯图标悬停自动隐藏」。
- `sidebar.revamp = false`：保留经典侧边栏顶部下拉切换菜单（支持切换书签 / 历史 / 同步标签 / 扩展面板，以及「移动侧栏到右侧」与双击标题栏切换左右停靠）。
- `uc.tweak.hide-tabs-bar = true`：Sidebery 激活时隐藏原生水平标签栏。
- `uc.tweak.sidebery-autohide = true`：默认开启悬停自动折叠（纯图标收起样式已通过 [`chrome/css/sidebery-content.css`](../chrome/css/sidebery-content.css) 自动生效，无需手贴即可体验）。

---

## 2. Adaptive Tab Bar Colour (ATBC) 导入
1. 打开 **ATBC 扩展设置** → 底部 **Import settings（导入设置）**。
2. 选择 [`atbc/atbc_pref.json`](./atbc/atbc_pref.json) 导入即可。
3. 配合本仓库的 [`chrome/css/adaptive-theme.css`](../chrome/css/adaptive-theme.css)：
   - 工具栏、标签栏、胶囊地址栏、圆角外框与 Sidebery 会以 `350ms` 平滑过渡跟随网页配色；
   - 扩展下拉面板、三横线主菜单与右键菜单保持干净的浅/深中性浮层，避免被网页深浅差染成灰暗色。
