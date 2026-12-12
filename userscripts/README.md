# 自维护轻量油猴脚本（兼容 Violentmonkey / Tampermonkey）

本目录存放精简自研或按站点裁剪的浏览器用户脚本，遵循**零全局 `*://*/*` 注入、按站点按需触发**原则。推荐配合开源轻量的 **Violentmonkey** 使用。

| 脚本 | 来源 / 替代目标 | 核心能力与性能优势 |
| :--- | :--- | :--- |
| [`video-speed-lite.user.js`](./video-speed-lite.user.js) | `h5player`（549 KB 全网 `document-start` + 全按键落盘广播） | 仅在常见视频站启用；`C`/`X`/`Z` 调速、`Shift+←/→` 快退/快进、`Shift+P` 画中画、`Shift+S` 视频帧截图，零轮询与零 `attachShadow` hook |
| [`v2ex-lite.user.js`](./v2ex-lite.user.js) | `V2Next`（638 KB Vue 3 + jQuery） | 零依赖原生 JS，克制无打扰设计：参考 V2Next 的舒适头像比例（列表 `38px` / 主楼 `48px` / 回复 `36px` / 嵌套 `28px`）、每日自动签到、OP 徽章、无打扰用户标签（`Alt+点击` 用户名或悬停楼层右侧「标签」编辑）、Imgur 第三方反代（失败自动兜底+开关）、楼中楼嵌套树（与官方共存）、高赞原位柔和标注、Base64 一键解码；**全部开关收纳于 Violentmonkey 扩展菜单，不在帖子内插入控制栏** |
| [`site-tweaks.user.js`](./site-tweaks.user.js) | 多个零散单站小脚本 | 合并 Telegraph 反图片防盗链、百度百科去水印原图+格式切换、常见图床高清原图直跳、Google 图片搜索尺寸角标 |

## 外部社区脚本声明式集成（[`external-scripts.json`](./external-scripts.json)）

不想把体积庞大的第三方脚本整份塞进 Git 仓库时，可在 [`external-scripts.json`](./external-scripts.json) 中声明外部 `.user.js` 链接（`name` / `url` / `fallbackUrl` / `enabled`）。执行 `scripts/import-extensions.mjs` 时会自动拉取并携带原始 `url` 写入 Violentmonkey，既不膨胀仓库，又能保留上游自动更新；离线环境可加 `--no-external` 跳过。

当前默认声明：
- **Bilibili-Evolved**（`the1812/Bilibili-Evolved`）：模块化 B 站界面与播放器增强，默认空壳，按需在 B 站页面左侧悬浮面板勾选组件。

## 安装与配置导入

1. **一键导入**（推荐）：Firefox 开启本地调试端口后执行 `node scripts/import-extensions.mjs --port <PORT> --only violentmonkey` 自动批量安装本地脚本与 `external-scripts.json` 中启用的外部脚本。
2. **手动安装**：在 **Violentmonkey**（或 Tampermonkey）仪表盘中新建脚本并粘贴对应 `.user.js`。
