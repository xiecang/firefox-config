# uBlock Origin 完整融合备份与自定义规则

## 一键恢复（推荐）

1. 在 Firefox 打开 **uBlock Origin 控制面板 → 设置（Settings）**。
2. 滚动到底部点击 **「从文件恢复（Restore from file）」**，选择 [`ublock-backup.txt`](./ublock-backup.txt) 并确认。
3. 切到 **过滤列表（Filter lists）** 页，点击顶部 **「立即更新（Update now）」** 拉取新订阅的 3 条公开规则源。

## 相比原备份的优化点

- **清理重复 Cookie 规则省内存**：移除与 `adguard-cookies` 重叠的 `fanboy-cookiemonster` + `ublock-cookies-easylist`，仅保留一套 `AdGuard – Cookie Notices` + `uBlock – Cookie Notices`。
- **补齐 ClearURLs 替代能力**：启用内置 **`AdGuard/uBO – URL Tracking Protection`**（`adguard-spyware-url`）+ 外部 **`LegitimateURLShortener`**，可直接卸载 ClearURLs 扩展。
- **新增 3 条高口碑公开过滤列表（均为 2026 活跃维护）**：
  - **Laylavish HUGE AI Blocklist**：过滤 Google/Bing/DDG 上 1,000+ AI 内容农场与 SEO 垃圾站；
  - **CJX's Annoyance List**：中文站点去弹窗/推广/追踪增强，与 `AdGuard Chinese` 互补；
  - **Actually Legitimate URL Shortener Tool**：清理短链与推广参数。
- **内置自定义规则**（同步备份在 [`my-filters.txt`](./my-filters.txt)）：Google 中文内容农场屏蔽（CSDN / 腾讯云搬运 / 简书 / 百家号 / 51CTO）、知乎登录弹窗与盐选广告屏蔽、B 站首页推广降噪。
- **保留你的原有白名单**：`next.itellyou.cn`（已检查不含任何内网隐私域名，安全入库）。
