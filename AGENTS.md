# 仓库协作入口

本仓库是面向 **macOS + Windows 最新稳定版 Firefox** 的个人配置发行包（`fx-autoconfig` Loader + `chrome/JS` 脚本 + `chrome/css` 样式 + 精简 `user.js` + Sidebery 隐藏原生标签栏）。

## 通用要求

- 每次改动后运行 `node scripts/check.mjs` 与 `node --test tests/*.test.mjs`，全部通过后方可视为静态就绪。
- 涉及 Firefox 运行时行为的变更，需用隔离测试 Profile 通过 `debugging-firefox` 实测，并在结果中标明达到的证据等级；无法真机验证时显式说明。
- 遵循英文 Conventional Commits 格式（`<type>(<scope>): <filename> <subject>`）；未经用户明确授权不执行 `git commit`。
- 若存在本地未跟踪文件 `AGENTS.local.md`，其中的本机偏好优先于通用规范；勿将本机路径或端口写入受跟踪文件。
- 同步上游功能或更新脚本/样式时，若存在 `docs/upstream-references.local.md`，可优先查阅其中整理的上游仓库列表。

## 按任务阅读

- **仓库约定、目录边界、脚本元数据与提交格式**：[`docs/agent-guides/repository-conventions.md`](docs/agent-guides/repository-conventions.md)
- **Firefox 135–161+ JS/CSS 破坏性变更与迁移对照**：[`docs/agent-guides/firefox-compat.md`](docs/agent-guides/firefox-compat.md)
- **隔离 Profile 与真机 RDP 调试流程**：[`docs/agent-guides/firefox-debugging.md`](docs/agent-guides/firefox-debugging.md)
