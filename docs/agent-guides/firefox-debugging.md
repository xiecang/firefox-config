# Firefox 真机调试流程

本仓库内置 [`debugging-firefox`](../../.agents/skills/debugging-firefox/SKILL.md) Skill（基于原生 `node:net` 实现的 DevTools RDP 客户端），用于在真实桌面版 Firefox 中验证 `fx-autoconfig`、UC 脚本与 CSS 效果。

## 安全与隔离红线

1. **绝不触碰用户日常 Profile**：Agent 验证一律使用 `node scripts/dev-profile.mjs` 在系统临时目录生成的隔离测试 Profile（默认以 `copy` 模式复制 `chrome/`——因 macOS Firefox 内容进程沙盒会拦截跨软链读取 Profile 外的 `userContent.css` 并报 `0x80520015`——叠加仅回环调试开关的测试 `user.js`）。
2. **仅回环监听**：RDP 仅允许连接 `127.0.0.1` 的空闲高位端口，禁止绑定或连接非回环地址。
3. **本地环境不入库**：Firefox 路径、常用端口或个人 Profile 路径如确需记忆，只写入 gitignored 的 `AGENTS.local.md`。
4. **尊重授权弹窗**：首次连接触发 Firefox 远程调试授权弹窗时，必须由用户在浏览器界面点击确认，禁止绕过或自动点击。
5. **只清理自己启动的实例**：测试结束后关闭 RDP 客户端并退出本次隔离启动的 Firefox 进程与临时目录，报告任何仍在运行的进程或监听端口；绝不终止用户原有的 Firefox 实例。

## 标准隔离验收流程

1. 先通过静态与离线门禁：`node scripts/check.mjs` 与 `node --test tests/*.test.mjs`，以及 `node .agents/skills/debugging-firefox/scripts/firefox-rdp.test.mjs`。
2. 阅读 `.agents/skills/debugging-firefox/SKILL.md` 与 `references/live-testing.md`。
3. 运行 `node scripts/dev-profile.mjs create` 生成隔离 Profile，并以 `--profile <dir> --no-remote`（仅限**本任务专属新建的空隔离 Profile**，不碰已有 Profile）配合 `--start-debugger-server <PORT>` 或分步启动进行连接验证；或由用户启动并告知端口。
4. 通过 `FirefoxRdpClient` 连接到 `127.0.0.1:<PORT>` 的父进程控制台 Actor，检查：
   - `gBrowserInit.delayedStartupFinished === true`；
   - `chrome://userchromejs/content/utils.sys.mjs` 中 `UC_API.Scripts.getScriptData()` 报告所有启用脚本均已运行且 `injectionFailed === false`；
   - `Services.console.getMessageArray()` 无本仓脚本/CSS 引入的语法、CSP 或运行时错误；
   - 抽检关键 DOM/CSS 计算结果。
5. 在 `finally` 中关闭客户端、清理任务级变更、退出隔离实例并向用户报告最高证据等级。

## 证据等级（汇报时必须区分）

1. **Static**：源码检查与 `node scripts/check.mjs` 通过。
2. **Unit**：`node --test` 离线单测通过。
3. **Protocol**：RDP 握手、父进程目标与 `evaluateJSAsync` 探针通过。
4. **Load/Readiness**：隔离 Firefox 实例中所有启用脚本 `isRunning === true` 且无 `injectionFailed` / 控制台异常。
5. **Behavior**：真实用户交互路径或 DOM/CSS 运行态结果已实测验证。
6. **Restoration**：测试环境已清理还原，无残留测试进程或悬空监听端口。
