# 油猴脚本（兼容 Violentmonkey / Tampermonkey）

本目录收录按站点按需触发的轻量用户脚本。

| 脚本 | 核心功能 |
| :--- | :--- |
| [`video-speed-lite.user.js`](./video-speed-lite.user.js) | 常见视频站快捷键增强：`C`/`X`/`Z` 调速、`Shift+←/→` 快退/快进、`Shift+P` 画中画、`Shift+S` 视频帧截图 |
| [`web-video-toolbox.user.js`](./web-video-toolbox.user.js) | 网页视频工具箱（`Esc` 网页全屏、旋转/帧步进/截图、手动打开媒体嗅探面板检测视频/音频/`m3u8` 并支持预览、复制与下载；与 `video-speed-lite.user.js` 快捷键无冲突） |
| [`x-guest-media.user.js`](./x-guest-media.user.js) | X 访客页支持点击查看原图、方向键或滑动切换、Esc 关闭和原生视频控件。可按需加载公开回复与个人主页内容。 |
| [`v2ex-lite.user.js`](./v2ex-lite.user.js) | V2EX 增强：V2Next 同款统一头像尺寸、每日自动签到、OP 徽章、V2EX 记事本云同步用户标签（常驻轻量标签图标或 `Alt+点击` 用户名编辑，支持多标签）、Imgur 第三方反代、跨页合并与圆角树状楼中楼（自动与官方共存）、Base64 一键解码；全部开关收纳在扩展菜单 |
| [`site-tweaks.user.js`](./site-tweaks.user.js) | 单站体验微调：Telegraph 图片防盗链修复、百度百科去水印原图与格式切换、常见图床高清原图直跳、Google 图片搜索尺寸角标 |

## X 访客页

在帖子底部点击「显示更多回复」，或在个人主页底部点击「显示更多帖子」。主页上标有 FxTwitter 的「回复」「媒体」标签也可直接点击。切回「帖子」会恢复原列表。每次翻页或重试都需要手动点击。

脚本仅在点击这些入口时通过 `GM_xmlhttpRequest` 匿名请求 [FxTwitter](https://docs.fxembed.com/api/twitter/)。安装或更新时需允许访问 `api.fxtwitter.com`。该服务可见你的 IP、帖子 ID 或账号 ID（无法取得时使用用户名）和分页游标。浏览、滚动、查看图片和播放视频都不会触发该请求。无需 Header Editor。

只增强 X 已展示的公开访客页面。第三方返回的内容和排序可能与登录后的 X 不同，也可能暂时不可用。直接打开登录页或受保护账号时不会加载。

## 外部脚本清单（[`external-scripts.json`](./external-scripts.json)）

通过声明外部 `.user.js` 链接（`name` / `url` / `fallbackUrl` / `enabled`），由一键导入脚本自动拉取安装并保留上游更新地址（离线可加 `--no-external` 跳过）。

当前默认声明：
- **Bilibili-Evolved**：模块化 B 站界面与播放器增强，访问 B 站后在左侧悬浮面板按需勾选功能组件。
- **AutoPager（自动无缝翻页）**：基于外置规则库的网页自动无缝翻页，覆盖搜索引擎、论坛、GitHub、V2EX 等常见站点。

## 安装方式

1. **一键导入**：Firefox 开启本地调试端口后执行 `node scripts/import-extensions.mjs --port <PORT> --only violentmonkey`。
2. **手动安装**：在 **Violentmonkey**（或 Tampermonkey）仪表盘中新建脚本并粘贴对应 `.user.js`。
