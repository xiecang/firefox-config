# Firefox 135–161+ 破坏性变更与迁移速查

本清单提炼自上游 Gecko 变更与 `FirefoxCustomize` 实战记录，并已部分编码到 `scripts/check.mjs` 静态规则中。修改或引入任何 UC 脚本、CSS 样式前须对照检查。

## JavaScript / userChromeJS 变更

| Firefox 版本 | 变更内容（Bug） | 失效表现 / 报错 | 现代替代写法 |
|---|---|---|---|
| **127+** | `whereToOpenLink` 移除全局绑定 | `ReferenceError: whereToOpenLink is not defined` | `BrowserUtils.whereToOpenLink(e, ...)` |
| **129+** | `PlacesUtils.nodeIsFolder` 移除 | 书签脚本判断目录抛异常 | `PlacesUtils.nodeIsFolderOrShortcut(node)` |
| **135+** | 禁用 Chrome XUL 行内事件属性（Bug 1937080） | CSP `script-src-attr 'none'` 拦截 `oncommand`/`onclick` 属性 | 全部改用 `el.addEventListener("command", fn)`；原生按钮不可靠 `removeAttribute("oncommand")` 取消默认行为 |
| **136+** | 移除 `Cu.import`（Bug 1881888）；地址栏中键事件调整 | `Cu.import is not a function`；仅监听 `click` 中键复制失效 | 改为 `ChromeUtils.importESModule("...sys.mjs")` / `defineESModuleGetters`；中键同时监听 `auxclick`（或按 `e.button === 1` 防重复） |
| **139+** | CSP 拦截 `eval()` / `new Function()` | `call to Function() blocked by CSP` | 用直接函数引用、包装代理函数（wrapper）或纯数据配置替代字符串拼接执行 |
| **147+** | `nsIAlertsService.showAlertNotification` 移除（Bug 1369833） | `showAlertNotification is not a function` | 优先使用 `UC_API.Notifications.show(...)` 或构造 `nsIAlertNotification` + `alertsService.showAlert(alert)` |
| **149+** | `Services.search` 模块单例化（Bug 2000685）；菜单 `hidden` 与 checkbox `checked` 行为调整 | 同步读取搜索引擎失败或菜单隐藏态失效 | 优先通过 `SearchService.sys.mjs` / 异步 `getDefault()` 兼容，避免依赖旧同步属性 |
| **150+** | `Cu.Sandbox` `freezeBuiltins` 默认行为变化 | 沙盒内改写内建原型报错 | 尽量用 ESM / 闭包而非 `Cu.Sandbox`，必需时显式传参 |
| **152+** | `ownerGlobal` 重命名为 `relevantGlobal`（Bug 2033243）；移除 `nsISound::Play`（Bug 2033673） | `node.ownerGlobal` 为 `undefined` | 统一写 `node.relevantGlobal \|\| node.ownerGlobal`（或 `node.ownerDocument?.defaultView`）；提示音改 Web Audio API |
| **153+** | Urlbar 内部模块路径迁移（Bug 2039297/2039298）；`Services.logins` 同步方法移除；`LayoutUtils.sys.mjs` 移除；`loadSubScript` 限制 URL（Bug 1974213）；system-principal 基线 CSP（Bug 2040297） | `UrlbarPrefs.sys.mjs` / `data:` `loadSubScript` 加载失败 | 避免 `loadSubScript("data:...")` 与 `eval`；Urlbar 避免深插桩内部私有模块，必要时动态探测 `moz-src` / `resource://` |
| **154+** | `JSWindowActor` 需显式允许 web/file 进程（Bug 2041784）；`ContextualIdentityService` 迁移至 `moz-src` | Actor 在网页不触发或 `ContextualIdentityService` 导入失败 | 注册 Actor 时声明进程/匹配范围；导入 `ContextualIdentityService` 时按 `moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs` 与旧 `resource://` 双路径回退 |
| **157+** | 地址栏移除 `breakout` / `breakout-extend` 属性改用 Popover（Bug 2069413） | `gURLBar.hasAttribute("breakout-extend")` 恒假；私有方法不可调用 | JS 用 `gURLBar.matches(":popover-open")` / `gURLBar.view.isOpen` |

## CSS / UI 选择器变更

| Firefox 版本 | 变更内容 | 替代写法 |
|---|---|---|
| **135–136+** | `@supports -moz-bool-pref(...)` 与 `(-moz-bool-pref: ...)` 逐步废弃 | 统一改用 `@media -moz-pref("pref.name")` |
| **151+** | `chrome://browser/skin/sidebars.svg` 移除；地址栏 hover/active 变量改名（Bug 2008598） | 改用本地 `../icons/` SVG 或新版内置图标 |
| **152+** | 工具栏 hover/padding 变量改名（Bug 2034495） | 使用现行 `--toolbarbutton-hover-background` / `color-mix` 回退 |
| **153+** | `#sidebar-main` 重命名为 `#sidebar-container`（Bug 1904860）；`--color-gray-05` 改 `--color-gray-0` | 选择器用 `#sidebar-container`（或 `:is(#sidebar-main, #sidebar-container)`） |
| **157+** | 地址栏 `[breakout-extend]` 改为 `:popover-open`，变量后缀 `-breakout` 改为 `-open` | `#urlbar:popover-open` 及 `--urlbar-*-open` |

## `user.js` 规则提醒

- `user.js` 由 Rust `libpref` 解析器读取，**仅允许 `user_pref(key, value);`**；`pref(...)`、`lockPref(...)` 会被拒收或丢弃。
- 严禁关闭核心安全边界（如 `security.sandbox.content.level = 0`、`security.mixed_content.block_active_content = false`）。
