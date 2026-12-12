# uBlock Origin 配置与自定义规则

## 包含功能

- **广告与弹窗过滤**：内置基础广告列表、中文站点规则（`AdGuard Chinese` / `CJX's Annoyance List`）与 Cookie 横幅清理（`AdGuard – Cookie Notices` / `uBlock – Cookie Notices`）。
- **URL 追踪参数清理**：启用 `AdGuard/uBO – URL Tracking Protection` 与 `LegitimateURLShortener`，自动剥离链接追踪与推广参数。
- **AI 内容农场过滤**：订阅 `Laylavish HUGE AI Blocklist`，过滤搜索结果中的低质量 AI 搬运站。
- **自定义静态规则**（[`my-filters.txt`](./my-filters.txt)）：
  - Google 搜索屏蔽常见低质量搬运域名；
  - 知乎隐藏未登录弹窗、推广卡片与盐选广告；
  - B 站隐藏首页推广卡片、右侧活动浮窗与未登录弹窗提示。
- **白名单**：保留 `next.itellyou.cn`。

## 导入方式

1. 打开 **uBlock Origin 控制面板 → 设置（Settings）**。
2. 点击底部 **「从文件恢复（Restore from file）」**，选择 [`ublock-backup.txt`](./ublock-backup.txt)。
3. 切到 **过滤列表（Filter lists）** 页，点击 **「立即更新（Update now）」** 拉取全部订阅列表。
