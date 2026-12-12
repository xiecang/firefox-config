# Header Editor 规则集

[`rules.json`](./rules.json) 提供 24 条轻量网络层请求与请求头规则：

## 包含功能

- **外链直跳**：在请求阶段解析并跳转知乎、微博、简书、CSDN、掘金、少数派、QQ 邮箱、腾讯文档、贴吧等站点的外链中转页，支持 URL 编码参数解码。
- **图片防盗链修复**：为常见外链受限图床补全合规 `Referer` 请求头，正常加载外链图片。
- **站点 UA 兼容**：为部分限制浏览器标识的站点（如飞书、钉钉、Clipchamp 等）提供现代桌面浏览器 UA（Chrome/Edge 135）。

## 导入方式

1. 打开 **Header Editor 管理页面 → 导出和导入 → 导入**，选择 [`rules.json`](./rules.json)。
2. 在 Header Editor 设置中开启 **「允许自定义函数（Custom Function）」** 以支持外链 URL 解码。
