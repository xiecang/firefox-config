# 仓库约定与工程规范

## 目标定位与架构边界

- **支持平台**：macOS 与 Windows。
- **目标版本**：仅适配最新稳定版 Firefox（当前基线 `161+`），不维护历史版本归档目录。
- **UC Loader**：采用 [MrOtherGuy/fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig)（位于 `chrome/utils/` 与 `program/`），支持 `.uc.js`、`.uc.mjs`、`.sys.mjs` 及 `UC_API`。
- **垂直标签方案**：Sidebery + `chrome/css/tweaks/hide-tabs-bar.css` 隐藏原生水平标签栏。
- **`user.js` 策略**：精简可控，仅保留配置必需项与明确有效的个人体验/实用隐私项；所有条目必须使用 `user_pref(...)`。

## 常用命令

```bash
# 全仓静态质检（user.js / JS 语法与废弃 API / CSS 断链与图标 / 仓库卫生）
node scripts/check.mjs

# 离线单元测试
node --test tests/*.test.mjs
node .agents/skills/debugging-firefox/scripts/firefox-rdp.test.mjs

# 创建隔离测试 Profile（仓库外临时目录，不触碰日常 Profile）
node scripts/dev-profile.mjs --help

# 安全同步到正式 Profile（默认预览或带自动备份）
node scripts/deploy.mjs --help
```

## userChromeJS 脚本编写与同步规范

1. **标准头部必填**：所有 `chrome/JS/*.uc.{js,mjs}` 必须以 `// ==UserScript==` 开头、`// ==/UserScript==` 结尾（`fx-autoconfig` 严格依赖此定界符解析元数据），并包含 `@name`、`@version`、`@compatibility Firefox <版本号>` 与 `@note YYYY-MM-DD <说明>`。
2. **从 `FirefoxCustomize` 等外部源同步脚本时**：
   - 配置文件默认放 `chrome/JS/`（通过 `Services.dirsvc.get("UChrm", Ci.nsIFile)` 追加 `"JS"` 访问，或兼容回退到根目录 `UChrm`）。
   - `fx-autoconfig` 不实现 `@sandbox true` 且不注入 `window.userChrome_js`；移植脚本时避免强依赖二者，优先使用标准 ESM / 闭包隔离和 `UC_API`。
3. **显式生命周期与容错**：DOM 节点查找必须做空值保护；窗口级监听器须在 `window` 的 `unload` 事件中移除；禁止使用 `setTimeout` 硬等 DOM 竞态替代就绪回调。
4. **验证闭环**：核心自研脚本（`buttonEvents.uc.js`、`shortcuts.uc.js`、`MouseGestures.uc.js`）改逻辑时同步补充或更新 `tests/` 离线单测。

## CSS 与资产规范

- `chrome/userChrome.css` 与 `chrome/userContent.css` 为唯二样式总入口；不再保留未引用的死样式或未引用的 SVG 图标。
- 条件偏好媒体查询统一使用 `@media -moz-pref("...")`，不使用已废弃的 `-moz-bool-pref`。
- 相对图标路径保持单斜杠（`../icons/<name>.svg`），并确保由 `node scripts/check.mjs` 校验全部可达。

## Git 提交规范

使用英文 Conventional Commits，作用域后写主要文件名：

```text
<type>(<scope>): <filename> <subject>

- Imperative bullet describing concrete changes (optional)
```

- `type`：`feat`、`fix`、`docs`、`refactor`、`style`、`test`、`chore`。
- `scope`：`JS`、`CSS`、`PREF`、`LOADER`、`TOOL`、`DOC`。
- 示例：`fix(JS): buttonEvents.uc.js fix urlbar middle-click copy and Google search URL`
