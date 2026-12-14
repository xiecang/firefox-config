// =============================================================================
// Firefox-Config user.js (精简可控版，面向 macOS + Windows 最新稳定版 Firefox)
// 注意：Firefox libpref 解析器仅允许 user_pref(key, value); 语法。
// =============================================================================

// -----------------------------------------------------------------------------
// 1. 核心自定义与主题/布局基础（userChrome.css / Sidebery 隐藏原生标签栏必需）
// -----------------------------------------------------------------------------
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
user_pref("svg.context-properties.content.enabled", true);
user_pref("browser.compactmode.show", true);

// 保留经典侧边栏顶部切换下拉菜单（支持切换书签/历史/扩展、移动侧栏到右侧与双击切换停靠）
user_pref("sidebar.revamp", false);
// 启用 Sidebery 活动时隐藏原生水平标签栏（chrome/css/tweaks/hide-tabs-bar.css）
user_pref("uc.tweak.hide-tabs-bar", true);
// 沉浸式圆角网页视口（chrome/css/tweaks/rounded-content.css，全屏自动取消）
user_pref("uc.tweak.rounded-corners", true);
// Sidebery 悬停自动折叠为 44px 纯图标栏、移入平滑展开至 268px（false 则固定 268px 展开）
user_pref("uc.tweak.sidebery-autohide", true);
// 书签栏自动隐藏、悬停地址栏下拉显示（默认关闭，保持居中常显）
user_pref("uc.tweak.autohide-bookmarks", false);
// 默认禁用的 userChromeJS 脚本（逗号分隔；需要时可在 about:config 清空或删去对应文件名重新启用）
user_pref("userChromeJS.scriptsDisabled", "UrlBarProgress.uc.js");

// 菜单与外观平台适配（macOS / Windows）
user_pref("widget.macos.native-context-menus", false);
user_pref("ui.context_menus.after_mouseup", true);
user_pref("browser.theme.dark-private-windows", false);
user_pref("browser.theme.windows.accent-color-in-tabs.enabled", true);

// -----------------------------------------------------------------------------
// 2. Lepton userContent.css 实际生效开关（chrome/css/leptonContent.css）
// -----------------------------------------------------------------------------
user_pref("userChrome.decoration.download_panel", true);
user_pref("userChrome.icon.library", true);
user_pref("userChrome.icon.menu", true);
user_pref("userChrome.icon.context_menu", true);
user_pref("userChrome.icon.global_menu", true);

user_pref("userContent.player.ui", true);
user_pref("userContent.player.icon", true);
user_pref("userContent.player.noaudio", true);
user_pref("userContent.player.size", true);
user_pref("userContent.player.click_to_play", true);
user_pref("userContent.player.animate", true);

user_pref("userContent.newTab.full_icon", true);
user_pref("userContent.newTab.animate", true);
user_pref("userContent.newTab.pocket_to_last", true);
user_pref("userContent.newTab.searchbar", true);

user_pref("userContent.page.field_border", true);
user_pref("userContent.page.illustration", true);
user_pref("userContent.page.proton_color", true);
user_pref("userContent.page.dark_mode", true);
user_pref("userContent.page.proton", true);

// -----------------------------------------------------------------------------
// 3. 标签页、书签、地址栏与交互体验
// -----------------------------------------------------------------------------
user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.tabs.warnOnCloseOtherTabs", false);
user_pref("browser.tabs.closeWindowWithLastTab", false);
user_pref("browser.tabs.closeTabByDblclick", true);
user_pref("toolkit.tabbox.switchByScrolling", true);
user_pref("browser.tabs.insertAfterCurrent", true);
user_pref("browser.tabs.hoverPreview.enabled", true);
user_pref("browser.tabs.loadBookmarksInTabs", true);

user_pref("browser.bookmarks.openInTabClosesMenu", false);
user_pref("browser.link.open_newwindow", 3);
user_pref("browser.link.open_newwindow.disabled_in_fullscreen", true);
user_pref("browser.link.open_newwindow.restriction", 0);

user_pref("browser.search.openintab", true);
user_pref("browser.urlbar.openintab", true);
user_pref("browser.urlbar.clipboard.featureGate", true);
user_pref("browser.urlbar.suggest.calculator", true);
user_pref("browser.urlbar.showSearchTerms.enabled", false);
user_pref("browser.urlbar.openViewOnFocus", false);
user_pref("browser.urlbar.suggest.topsites", false);

// 默认极简新标签页：仅保留清爽背景，关闭搜索框、快捷站点图标与推荐卡片（可在新标签页右上角设置按需重新开启）
user_pref("browser.newtabpage.activity-stream.showSearch", false);
user_pref("browser.newtabpage.activity-stream.feeds.topsites", false);
user_pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
user_pref("browser.newtabpage.activity-stream.feeds.system.topstories", false);
user_pref("browser.newtabpage.activity-stream.showWeather", false);
user_pref("browser.newtabpage.activity-stream.improvesearch.handoffToAwesomebar", false);
user_pref("privacy.userContext.enabled", true);
user_pref("privacy.userContext.ui.enabled", true);
user_pref("browser.backspace_action", 1);
user_pref("dom.popup_maximum", 5);
user_pref("extensions.ui.lastCategory", "addons://list/extension");

// 全屏切换去延迟与提示动画
user_pref("full-screen-api.transition-duration.enter", "0 0");
user_pref("full-screen-api.transition-duration.leave", "0 0");
user_pref("full-screen-api.warning.delay", 0);
user_pref("full-screen-api.warning.timeout", 0);

// -----------------------------------------------------------------------------
// 4. 精简降噪与实用隐私（不破坏常规网站与浏览器安全沙盒）
// -----------------------------------------------------------------------------
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.aboutConfig.showWarning", false);
user_pref("extensions.getAddons.cache.enabled", false);
user_pref("extensions.getAddons.showPane", false);
user_pref("extensions.htmlaboutaddons.recommendations.enabled", false);

// 关闭界面推广与功能推荐弹窗（CFR）
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
user_pref("browser.newtabpage.activity-stream.telemetry", false);
user_pref("browser.newtabpage.activity-stream.showSponsored", false);
user_pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);

// 关闭遥测、每日活跃上报、实验研究与崩溃自动上报
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("datareporting.usage.uploadEnabled", false);
user_pref("toolkit.telemetry.unified", false);
user_pref("toolkit.telemetry.enabled", false);
user_pref("toolkit.telemetry.server", "data:,");
user_pref("toolkit.telemetry.archive.enabled", false);
user_pref("toolkit.telemetry.newProfilePing.enabled", false);
user_pref("toolkit.telemetry.shutdownPingSender.enabled", false);
user_pref("toolkit.telemetry.updatePing.enabled", false);
user_pref("toolkit.telemetry.bhrPing.enabled", false);
user_pref("toolkit.telemetry.firstShutdownPing.enabled", false);
user_pref("app.shield.optoutstudies.enabled", false);
user_pref("app.normandy.enabled", false);
user_pref("breakpad.reportURL", "");
user_pref("browser.tabs.crashReporting.sendReport", false);

// 关闭 Firefox 内置本地 AI/ML 后台模型与侧栏 AI 功能，避免额外内存与 CPU 占用
user_pref("browser.ai.control.default", "blocked");
user_pref("browser.ml.enable", false);

// -----------------------------------------------------------------------------
// 5. 开发者与 Chrome 界面调试
// -----------------------------------------------------------------------------
user_pref("devtools.chrome.enabled", true);
// 生产配置默认不开启远程调试监听；隔离真机验收时由 scripts/dev-profile.mjs 临时叠加开启
user_pref("devtools.debugger.remote-enabled", false);
user_pref("devtools.debugger.force-local", true);
user_pref("view_source.wrap_long_lines", true);
