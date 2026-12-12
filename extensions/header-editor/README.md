# Header Editor 融合精简规则（外链直跳 + 图片反盗链 + Firefox UA 兼容）

[`rules.json`](./rules.json) 已融合你原有的 `HE_20261206_191052.json` 与全量外链直跳规则，并做了**安全加固与瘦身**：

## 相对原配置的 4 项重要修复

1. **移除 2 条高危安全削弱规则**（原 RunningCheese 配置遗留）：
   - 删除 `iframe 框架：全局允许`（曾对全网 `^https?://` 覆盖 `X-Frame-Options: ALLOWALL`，削弱点击劫持防护）；
   - 删除 `网站 CSP 移除`（曾移除 Google / GitHub / ChatGPT / DeepSeek / 微信的 `Content-Security-Policy`，削弱 XSS 防护）。
2. **修复原规则里的多处正则/参数 Bug**：
   - 所有外链去跳转规则统一改用 `URL` + `decodeURIComponent`，修复带 `%3A%2F%2F` 编码链接跳转失败的问题；
   - 删除坏掉的 `谷歌图标 >> google.cn`（原 `$1` 捕获的是 `com|cn` 而非域名）、冲突的 `奶酪博客图片`、失效镜像（Fsou / 浙大镜像 / Panda / 30+ 已倒闭古早图站反盗链）以及会污染 `sub_frame` UA 的 `边栏搜索代理`。
3. **升级 Firefox 专用 UA 版本号**：将原 `飞书/钉钉/简书/Clipchamp` 规则里过时的 `Chrome 100 / Edge 111` 升级为现代 `Chrome 135 / Edge 135`。
4. **移除付费墙绕过与未启用冗余条目**，精简至 24 条清晰可读的规则。

## 导入步骤

1. 打开 **Header Editor 管理页面 → 导出和导入 → 导入**，选择 [`rules.json`](./rules.json)（建议选「覆盖」清除旧隐患规则）。
2. 在 Header Editor 设置中确认开启 **「允许自定义函数（Custom Function）」**（外链 `decodeURIComponent` 需要）。
3. 导入后即可彻底删除油猴脚本 `redirect 外链跳转.user.js`。
