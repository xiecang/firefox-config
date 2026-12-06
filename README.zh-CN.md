# Firefox-Config

[English](./README.md) | **简体中文**

面向 **macOS + Windows 最新稳定版 Firefox（161+）** 的现代一体化配置包：包含极简壁纸新标签页、兼顾水平与 **Sidebery** 垂直树状标签栏的清爽界面、圆角网页视口、精致菜单图标、12 个实用 `userChromeJS` 脚本，以及零依赖跨平台一键安装脚本。

> **兼容性说明**：仅针对最新稳定版 Firefox 持续维护（已在 **Firefox 161.0.1** 完成实机验证）。配合 Firefox 内置 **浅色主题（Light）** 即可开箱呈现完整效果，无需额外主题扩展。

---

## 效果预览

### 1. 默认极简新标签页（关闭侧边栏）
默认仅保留清爽必应每日壁纸，无搜索框与快捷站点图标干扰，搭配居中书签工具栏与现代彩色水平标签栏。

![关闭侧边栏与默认极简新标签页](./images/overview_newtab.jpg)

### 2. 水平标签栏、多账号容器与精致菜单图标（关闭侧边栏）
随时关闭侧边栏即可自动切回现代水平标签栏：不同网站自带专属色调、多账号容器（Multi-Account Containers）身份清晰区分、网页外框带有柔和圆角，且主菜单与右键子菜单均配有统一精致的单色图标。

![关闭侧边栏后的现代水平标签栏、多账号容器与图标化主菜单](./images/overview_horizontal.png)

### 3. Sidebery 垂直标签栏（自动隐藏 ↔ 图钉固定）
开启 Sidebery 后会自动收起为清爽的纯图标窄条，父子标签紧凑成组、移入平滑展开；点击顶栏图钉按钮（`📌`）或按 **`Alt+S`** 即可随时切换为固定展开态，并保留经典侧栏顶部切换下拉菜单。

![Sidebery 纯图标自动隐藏与图钉固定展开对比](./images/overview_sidebery.png)

---

## 一键安装

全新跨平台一键安装脚本**无需安装 Node.js 或 Git**：自动识别你的默认 Firefox Profile、按时间戳安全备份原有 `chrome/` 和 `user.js`、自动安装 `fx-autoconfig` 引导文件、清理启动缓存并优雅重启 Firefox。

### macOS / Linux（`install.sh`）

```bash
# 远程一键安装
curl -fsSL https://raw.githubusercontent.com/xiecang/firefox-config/master/install.sh | bash

# 同时从 Mozilla 官方商店下载推荐扩展
curl -fsSL https://raw.githubusercontent.com/xiecang/firefox-config/master/install.sh | bash -s -- --with-addons
```

本地克隆仓库后执行：

```bash
./install.sh --dry-run      # 仅预览将要执行的步骤，不修改任何文件
./install.sh                # 一键安装 + 清理启动缓存 + 重启 Firefox
./install.sh --with-addons  # 一键安装并同时下载推荐扩展
```

### Windows PowerShell（`install.ps1`）

> 建议以 **管理员身份运行 PowerShell**，以便将 `program/`（`fx-autoconfig`）写入 `C:\Program Files\Mozilla Firefox\`；若只需更新个人 Profile，可附加 `-SkipProgram`。

```powershell
# 远程一键安装
irm https://raw.githubusercontent.com/xiecang/firefox-config/master/install.ps1 | iex

# 远程一键安装并同时下载推荐扩展
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/xiecang/firefox-config/master/install.ps1))) -WithAddons
```

本地克隆仓库后执行：

```powershell
.\install.ps1 -DryRun       # 仅预览将要执行的步骤，不修改任何文件
.\install.ps1               # 一键安装 + 清理启动缓存 + 重启 Firefox
.\install.ps1 -WithAddons   # 一键安装并同时下载推荐扩展
```

<details>
<summary><b>高级参数、Node.js 部署与手动安装步骤</b></summary>

#### 常用参数
- **macOS / Linux（`install.sh`）**：`--profile <路径>`、`--profile-name <名称>`、`--program-dir <路径>`、`--skip-program`、`--with-addons`、`--no-restart`、`--branch <分支>`、`--dry-run`。
- **Windows（`install.ps1`）**：`-Profile <路径>`、`-ProfileName <名称>`、`-ProgramDir <路径>`、`-SkipProgram`、`-WithAddons`、`-NoRestart`、`-Branch <分支>`、`-DryRun`。

#### Node.js 开发者部署（`scripts/deploy.mjs`）
```bash
node scripts/deploy.mjs --clear-cache --restart --dry-run
node scripts/deploy.mjs --program --clear-cache --restart
```

#### 手动安装
1. **安装 `fx-autoconfig`（`program/`）**：将 `program/config.js` 与 `program/defaults/` 复制到 Firefox 安装目录：
   - **macOS**：`/Applications/Firefox.app/Contents/Resources/`
   - **Windows**：`C:\Program Files\Mozilla Firefox\`（与 `firefox.exe` 同级）
2. **安装 Profile 配置**：打开 `about:profiles`，进入默认 Profile 根目录，将 `chrome/` 与 `user.js` 复制进去（macOS 请使用复制而非软链接）。
3. **清除启动缓存**：打开 `about:support` → 点击右上角 **“清除启动缓存…”** 并重启 Firefox。

![在 about:profiles 中打开默认 Profile 根目录](./images/about_profiles.png)

</details>

---

## 配套扩展与预设配置

配套扩展的一键导入配置保存在 [`extensions/`](./extensions/)（详细说明见 [`extensions/README.md`](./extensions/README.md)）：

| 扩展 | 建议 | 作用 | 仓库预设 |
| :--- | :---: | :--- | :--- |
| **[Sidebery](https://addons.mozilla.org/firefox/addon/sidebery/)** | 推荐 | 垂直树状标签页、多工作区面板、纯图标自动隐藏与 Tab Flip | [`extensions/sidebery/sidebery-config.json`](./extensions/sidebery/sidebery-config.json) |
| **[Multi-Account Containers](https://addons.mozilla.org/firefox/addon/multi-account-containers/)** | 推荐 | 多账号隔离容器，自带清晰色条标识与地址栏身份徽章 | 已内置样式适配，无需导入 |
| **[Adaptive Tab Bar Colour (ATBC)](https://addons.mozilla.org/firefox/addon/adaptive-tab-bar-colour/)** | 可选 | 让工具栏与侧边栏随网页主色动态变化（完全可选，不装同样清爽协调） | [`extensions/atbc/atbc_pref.json`](./extensions/atbc/atbc_pref.json) |

**快速导入 Sidebery 配置**：
1. 打开 **Sidebery 设置** → **帮助（Help）** → **导入数据（Import data）** → 选择 `extensions/sidebery/sidebery-config.json`。
2. 即使不手动导入，纯图标收起样式也已通过 `chrome/css/sidebery-content.css` 开箱自动生效。
3. 内置高频交互：再次点击当前标签直接回到上次浏览的标签（**Tab Flip**）、长按左键卸载标签省内存、双击标签刷新、按 **`Alt+S`**（或点侧栏顶栏 `📌`）随时切换固定与自动隐藏。

<details>
<summary><b>可选效果预览：配合 Adaptive Tab Bar Colour (ATBC) 使用</b></summary>

如果按需额外安装 **ATBC** 并导入 `extensions/atbc/atbc_pref.json`，工具栏、胶囊地址栏与 Sidebery 会随网页主色平滑变化，同时保持弹出菜单清爽可读：

![可选扩展 ATBC 随网页变色效果预览](./images/overview_atbc.png)

</details>

---

## 常用功能开关（`about:config` / `user.js`）

所有核心视觉与交互选项都可以在 `about:config` 中按需独立开关，无需修改 CSS：

| 首选项 | 默认值 | 效果说明 |
| :--- | :---: | :--- |
| `uc.tweak.hide-tabs-bar` | `true` | Sidebery 开启时自动隐藏顶部水平标签栏，关闭侧栏时自动恢复 |
| `uc.tweak.sidebery-autohide` | `true` | Sidebery 自动折叠为纯图标窄条、悬停平滑展开（随时可用 `Alt+S` 或 `📌` 切换） |
| `uc.tweak.rounded-corners` | `true` | 为网页视口增加柔和圆角外框，全屏时自动取消 |
| `uc.tweak.autohide-bookmarks` | `false` | 书签栏自动隐藏，鼠标移至地址栏时下拉显示 |
| `sidebar.revamp` | `false` | 保留经典侧栏顶部下拉菜单（切换书签/历史/同步标签与「移动侧栏到右侧」） |

> **自定义新标签页**：默认新标签页保持极简无打扰（隐藏搜索框与快捷站点图标）；如需找回，随时点击新标签页右下角设置图标即可重新打开。

---

## 内置脚本与快捷键

### 12 个实用 `userChromeJS` 脚本（`chrome/JS/`）

| 脚本 | 说明 |
| :--- | :--- |
| `chrome/JS/buttonEvents.uc.js` | 侧栏顶栏 `📌` 一键固定切换；右上角「搜索和管理标签页」与隐私标签同排对齐；中键地址栏复制网址；右键刷新跳过缓存；双击侧栏标题栏切换左右停靠 |
| `chrome/JS/KeyChanger.uc.js` + `chrome/JS/_keychanger.js` | 自定义全局快捷键（见下表） |
| `chrome/JS/MouseGestures.uc.js` | 右键拖拽鼠标手势与右键滚轮切换标签 |
| `chrome/JS/tabTool.uc.js` | 双击关闭标签、标签栏滚轮切换标签、新标签页查看图片 |
| `chrome/JS/privateTab.uc.js` | 在普通窗口内直接打开单个隐私标签页 |
| `chrome/JS/addMenuPlus.uc.js` + `chrome/JS/_addmenu.js` | 自定义右键与工具栏菜单 |
| `chrome/JS/BMMultiColumn.uc.js` | 多列书签菜单 |
| `chrome/JS/BookmarkOpt.uc.js` | 书签添加/更新/复制增强与书签栏快捷切换 |
| `chrome/JS/OpenBookModoki.uc.js` | 编辑书签时展开完整目录树并支持调整高度 |
| `chrome/JS/QuickOpen.uc.js` | 快速检索已打开标签与历史记录 |
| `chrome/JS/AutoPopup.uc.js` | 鼠标悬停工具栏图标自动展开菜单 |
| `chrome/JS/textLink_e10s.uc.js` | 双击网页中的纯文本链接直接打开 |

### 常用快捷键速查（`chrome/JS/_keychanger.js`）

| 快捷键 | 功能 |
| :--- | :--- |
| `Alt+S` | 切换 Sidebery 固定展开 / 自动隐藏 |
| `Alt+F` | 显示或隐藏书签工具栏 |
| `Alt+Z` | 恢复最近关闭的标签页 |
| `Alt+V` | 直接打开剪贴板网址（纯文本则使用 Google 搜索） |
| `Alt+C` / `Ctrl+Shift+Alt+C` | 复制当前网页 / 所有标签页为 Markdown 链接 |
| `Alt+P` | 查看页面信息 |
| `Alt+`` ` `` | 打开扩展面板 |
| `F1` / `F2` / `F3` / `F4` | 新建标签 / 上一个标签 / 下一个标签（或查找下一个） / 复制当前标签 |
| `Alt+F1` / `Alt+F2` / `Alt+F3` | 关闭当前标签 / 关闭右侧全部标签 / 关闭其他标签 |

---

## 开发与校验

需要 **Node.js 22+**（无第三方 npm 依赖）：

```bash
# 全仓静态质检（user.js / JS 语法与 Firefox 135–161 兼容性 / CSS 与图标断链 / README 路径）
node scripts/check.mjs --strict

# 离线单元测试
node --test tests/*.test.mjs

# 创建隔离测试 Profile（不触碰日常使用的 Firefox）
node scripts/dev-profile.mjs create
```

工程协作规范与版本兼容细节详见 [`AGENTS.md`](./AGENTS.md) 与 [`docs/agent-guides/README.md`](./docs/agent-guides/README.md)。
