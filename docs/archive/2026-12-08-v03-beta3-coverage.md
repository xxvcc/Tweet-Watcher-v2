# v0.3.0-beta.3 逐文件审计清单

基线为发布提交 `0f3e49a03bd17c7ccf408d9cdcd9f68868b02340`。表中的行数按该提交的文件统计，运行快照为 `20261208-logging-0b1f6e7c6bfb`。每个发布文件恰好出现一次。当前报告与清单产生于审计之后。

逐行阅读表示从文件首行到末行按控制流、输入输出或测试断言检查。依赖与来源清单按锁定关系核对。历史资料保留其文件行数以便定位，审阅范围列中的横线表示未作全文逐行审阅。node_modules 和 Python 环境中的第三方已安装包用锁文件、依赖一致性和公告核对；未逐行审阅这些包的全部实现。

[审计发现与验证结果](2026-12-08-v03-beta3-line-audit.md)

## 自有应用实现（31 个文件，9,748 行）

| 路径 | 行数 | 核对方式 | 阅读范围 | 线上快照 | 内容 |
|---|---:|---|---|---|---|
| [collector/bridge.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/bridge.py) | 660 | 逐行阅读 | 1–660 | 一致 | 协议与凭据隔离、固定操作、签名、限流、输出 |
| [lib/ai-usage.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/ai-usage.js) | 114 | 逐行阅读 | 1–114 | 一致 | 请求预登记、确认、币种、日界与保留 |
| [lib/alerts.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/alerts.js) | 176 | 逐行阅读 | 1–176 | 一致 | 条件状态、恢复、冷却、磁盘写入与重试 |
| [lib/auth.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/auth.js) | 195 | 逐行阅读 | 1–195 | 一致 | 密码哈希、凭据文件、会话验证与撤销 |
| [lib/automation-settings.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/automation-settings.js) | 110 | 逐行阅读 | 1–110 | 一致 | 默认值、分组、目标及策略引用 |
| [lib/collector-catchup.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/collector-catchup.js) | 106 | 逐行阅读 | 1–106 | 一致 | 原页持久化、校验、容量、列举与清理 |
| [lib/collector-source.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/collector-source.js) | 46 | 逐行阅读 | 1–46 | 一致 | 来源身份、代理与字段校验 |
| [lib/config.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/config.js) | 377 | 逐行阅读 | 1–377 | 一致 | 配置与凭据校验、版本、提交与恢复 |
| [lib/data-directory.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/data-directory.js) | 110 | 逐行阅读 | 1–110 | 一致 | 路径解析、权限和目录持久化 |
| [lib/delivery-policy.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/delivery-policy.js) | 74 | 逐行阅读 | 1–74 | 一致 | 目标指纹、路由、时区和摘要边界 |
| [lib/evidence.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/evidence.js) | 75 | 逐行阅读 | 1–75 | 一致 | 完整页的脱敏、落盘、限额与清理 |
| [lib/migration.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/migration.js) | 193 | 逐行阅读 | 1–193 | 一致 | 正向迁移、旧格式回退、证据与水位 |
| [lib/outbox-automation.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/outbox-automation.js) | 282 | 逐行阅读 | 1–282 | 一致 | 共享摘要、分段确认、历史与人工操作 |
| [lib/outbox.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/outbox.js) | 525 | 逐行阅读 | 1–525 | 一致 | 新旧状态校验、容量、重试、捕获与清理 |
| [lib/public-assets.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/public-assets.js) | 38 | 逐行阅读 | 1–38 | 一致 | 静态资源内容哈希与缓存入口 |
| [lib/runtime.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/runtime.js) | 36 | 逐行阅读 | 1–36 | 一致 | 进程模式和采集、翻译、投递门禁 |
| [lib/state.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/state.js) | 121 | 逐行阅读 | 1–121 | 一致 | 运行指标、日志环、SSE 事件与合并 |
| [lib/store.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/store.js) | 141 | 逐行阅读 | 1–141 | 一致 | JSON 读取、原子替换、fsync、损坏与清理 |
| [lib/telegram.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/telegram.js) | 216 | 逐行阅读 | 1–216 | 一致 | 文字分段、媒体、确认和重试 |
| [lib/translation-settings.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/translation-settings.js) | 24 | 逐行阅读 | 1–24 | 一致 | AI 地址与模型校验 |
| [lib/translation.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/translation.js) | 329 | 逐行阅读 | 1–329 | 一致 | 语言判定、超时、退避、缓存与结果分类 |
| [lib/tweet-content.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/tweet-content.js) | 298 | 逐行阅读 | 1–298 | 一致 | 附加内容、媒体/引用/文章及发送计划校验 |
| [lib/tweet-filter.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/tweet-filter.js) | 24 | 逐行阅读 | 1–24 | 一致 | 关键词、推文类型与规则版本 |
| [lib/twscrape-timeline.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/twscrape-timeline.js) | 462 | 逐行阅读 | 1–462 | 一致 | 身份、正文、关系、分页、终止与覆盖 |
| [lib/twscrape.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/twscrape.js) | 496 | 逐行阅读 | 1–496 | 一致 | 桥接复用、补采、证据、详情与游标 |
| [lib/worker.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js) | 909 | 逐行阅读 | 1–909 | 一致 | 调度、基线、筛选、发送、配置变更与恢复 |
| [lib/x-sessions.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/x-sessions.js) | 168 | 逐行阅读 | 1–168 | 一致 | 会话选择、错误分类、健康状态与持久化 |
| [public/app.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/public/app.js) | 2098 | 逐行阅读 | 1–2098 | 一致 | 登录、设置草稿、来源删除、筛选、消息操作和实时更新 |
| [public/index.html](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/public/index.html) | 304 | 逐行阅读 | 1–304 | 一致 | DOM、控件与辅助功能；内嵌图标按引用检查 |
| [public/style.css](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/public/style.css) | 208 | 逐行阅读 | 1–208 | 一致 | 布局、颜色、可见性、焦点与断点 |
| [server.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/server.js) | 833 | 逐行阅读 | 1–833 | 一致 | HTTP、中间件、认证、配置、测试接口、状态与 SSE |

## 固定上游 twscrape（15 个文件，5,607 行）

| 路径 | 行数 | 核对方式 | 阅读范围 | 线上快照 | 内容 |
|---|---:|---|---|---|---|
| [collector/vendor/twscrape/__init__.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/__init__.py) | 11 | 逐行阅读＋哈希 | 1–11 | 一致 | 包导入入口 |
| [collector/vendor/twscrape/account.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/account.py) | 85 | 逐行阅读＋哈希 | 1–85 | 一致 | 公开客户端参数与类型 |
| [collector/vendor/twscrape/accounts_pool.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/accounts_pool.py) | 469 | 逐行阅读＋哈希 | 1–469 | 一致 | 上游可选功能，核对导入与桥接可达性 |
| [collector/vendor/twscrape/api.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/api.py) | 837 | 逐行阅读＋哈希 | 1–837 | 一致 | 桥接用操作常量；高层 API 可达性 |
| [collector/vendor/twscrape/cli.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/cli.py) | 255 | 逐行阅读＋哈希 | 1–255 | 一致 | 上游可选功能，核对导入与桥接可达性 |
| [collector/vendor/twscrape/db.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/db.py) | 165 | 逐行阅读＋哈希 | 1–165 | 一致 | 上游可选功能，核对导入与桥接可达性 |
| [collector/vendor/twscrape/http.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/http.py) | 298 | 逐行阅读＋哈希 | 1–298 | 一致 | 通用传输及导入期行为 |
| [collector/vendor/twscrape/imap.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/imap.py) | 111 | 逐行阅读＋哈希 | 1–111 | 一致 | 上游可选功能，核对导入与桥接可达性 |
| [collector/vendor/twscrape/logger.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/logger.py) | 73 | 逐行阅读＋哈希 | 1–73 | 一致 | 日志初始化 |
| [collector/vendor/twscrape/login.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/login.py) | 279 | 逐行阅读＋哈希 | 1–279 | 一致 | 上游可选功能，核对导入与桥接可达性 |
| [collector/vendor/twscrape/models.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/models.py) | 1515 | 逐行阅读＋哈希 | 1–1515 | 一致 | 上游可选功能，核对导入与桥接可达性 |
| [collector/vendor/twscrape/queue_client.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/queue_client.py) | 473 | 逐行阅读＋哈希 | 1–473 | 一致 | 上游可选功能，核对导入与桥接可达性 |
| [collector/vendor/twscrape/telemetry.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/telemetry.py) | 126 | 逐行阅读＋哈希 | 1–126 | 一致 | 禁用开关与模块入口 |
| [collector/vendor/twscrape/utils.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/utils.py) | 480 | 逐行阅读＋哈希 | 1–480 | 一致 | 新旧响应布局与工具函数 |
| [collector/vendor/twscrape/xclid.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/xclid.py) | 430 | 逐行阅读＋哈希 | 1–430 | 一致 | 签名与引导资源入口 |

## Node 与 Python 回归和夹具（47 个文件，13,686 行）

| 路径 | 行数 | 核对方式 | 阅读范围 | 线上快照 | 内容 |
|---|---:|---|---|---|---|
| [collector/tests/native_h2_fixture.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/tests/native_h2_fixture.cjs) | 39 | 逐行阅读＋测试执行 | 1–39 | 一致 | Python 测试使用的本地 HTTP/2 对端 |
| [collector/tests/test_bridge.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/tests/test_bridge.py) | 391 | 逐行阅读＋测试执行 | 1–391 | 一致 | 采集器夹具、入口及断言 |
| [collector/tests/test_native_transport.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/tests/test_native_transport.py) | 289 | 逐行阅读＋测试执行 | 1–289 | 一致 | 采集器夹具、入口及断言 |
| [collector/tests/test_signing.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/tests/test_signing.py) | 343 | 逐行阅读＋测试执行 | 1–343 | 一致 | 采集器夹具、入口及断言 |
| [test/ai-usage.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/ai-usage.test.js) | 72 | 逐行阅读＋测试执行 | 1–72 | 一致 | Node 测试夹具、入口及断言 |
| [test/alerts.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/alerts.test.js) | 150 | 逐行阅读＋测试执行 | 1–150 | 一致 | Node 测试夹具、入口及断言 |
| [test/auth.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/auth.test.js) | 207 | 逐行阅读＋测试执行 | 1–207 | 一致 | Node 测试夹具、入口及断言 |
| [test/automation-settings.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/automation-settings.test.js) | 82 | 逐行阅读＋测试执行 | 1–82 | 一致 | Node 测试夹具、入口及断言 |
| [test/collector-body-recovery.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/collector-body-recovery.test.js) | 44 | 逐行阅读＋测试执行 | 1–44 | 一致 | Node 测试夹具、入口及断言 |
| [test/collector-capabilities.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/collector-capabilities.test.js) | 484 | 逐行阅读＋测试执行 | 1–484 | 一致 | Node 测试夹具、入口及断言 |
| [test/config-capabilities.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/config-capabilities.test.js) | 90 | 逐行阅读＋测试执行 | 1–90 | 一致 | Node 测试夹具、入口及断言 |
| [test/config-transaction.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/config-transaction.test.js) | 184 | 逐行阅读＋测试执行 | 1–184 | 一致 | Node 测试夹具、入口及断言 |
| [test/config.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/config.test.js) | 234 | 逐行阅读＋测试执行 | 1–234 | 一致 | Node 测试夹具、入口及断言 |
| [test/data-directory.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/data-directory.test.js) | 256 | 逐行阅读＋测试执行 | 1–256 | 一致 | Node 测试夹具、入口及断言 |
| [test/delivery-policy.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/delivery-policy.test.js) | 65 | 逐行阅读＋测试执行 | 1–65 | 一致 | Node 测试夹具、入口及断言 |
| [test/evidence.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/evidence.test.js) | 62 | 逐行阅读＋测试执行 | 1–62 | 一致 | Node 测试夹具、入口及断言 |
| [test/frontend.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/frontend.test.js) | 2234 | 逐行阅读＋测试执行 | 1–2234 | 一致 | Node 测试夹具、入口及断言 |
| [test/migration.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/migration.test.js) | 249 | 逐行阅读＋测试执行 | 1–249 | 一致 | Node 测试夹具、入口及断言 |
| [test/outbox-automation-capacity.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/outbox-automation-capacity.test.js) | 236 | 逐行阅读＋测试执行 | 1–236 | 一致 | Node 测试夹具、入口及断言 |
| [test/outbox-automation.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/outbox-automation.test.js) | 474 | 逐行阅读＋测试执行 | 1–474 | 一致 | Node 测试夹具、入口及断言 |
| [test/outbox-multipart.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/outbox-multipart.test.js) | 326 | 逐行阅读＋测试执行 | 1–326 | 一致 | Node 测试夹具、入口及断言 |
| [test/outbox.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/outbox.test.js) | 397 | 逐行阅读＋测试执行 | 1–397 | 一致 | Node 测试夹具、入口及断言 |
| [test/public-assets.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/public-assets.test.js) | 95 | 逐行阅读＋测试执行 | 1–95 | 一致 | Node 测试夹具、入口及断言 |
| [test/runtime.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/runtime.test.js) | 197 | 逐行阅读＋测试执行 | 1–197 | 一致 | Node 测试夹具、入口及断言 |
| [test/server-ai-test.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-ai-test.test.js) | 188 | 逐行阅读＋测试执行 | 1–188 | 一致 | Node 测试夹具、入口及断言 |
| [test/server-auth-race.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-auth-race.test.js) | 566 | 逐行阅读＋测试执行 | 1–566 | 一致 | Node 测试夹具、入口及断言 |
| [test/server-automation.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-automation.test.js) | 203 | 逐行阅读＋测试执行 | 1–203 | 一致 | Node 测试夹具、入口及断言 |
| [test/server-capabilities.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-capabilities.test.js) | 199 | 逐行阅读＋测试执行 | 1–199 | 一致 | Node 测试夹具、入口及断言 |
| [test/server-data-protection.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-data-protection.test.js) | 240 | 逐行阅读＋测试执行 | 1–240 | 一致 | Node 测试夹具、入口及断言 |
| [test/server-origin.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-origin.test.js) | 133 | 逐行阅读＋测试执行 | 1–133 | 一致 | Node 测试夹具、入口及断言 |
| [test/server-security.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-security.test.js) | 133 | 逐行阅读＋测试执行 | 1–133 | 一致 | Node 测试夹具、入口及断言 |
| [test/server.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server.test.js) | 179 | 逐行阅读＋测试执行 | 1–179 | 一致 | Node 测试夹具、入口及断言 |
| [test/state.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/state.test.js) | 38 | 逐行阅读＋测试执行 | 1–38 | 一致 | Node 测试夹具、入口及断言 |
| [test/store.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/store.test.js) | 156 | 逐行阅读＋测试执行 | 1–156 | 一致 | Node 测试夹具、入口及断言 |
| [test/telegram-media.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/telegram-media.test.js) | 183 | 逐行阅读＋测试执行 | 1–183 | 一致 | Node 测试夹具、入口及断言 |
| [test/telegram-topics.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/telegram-topics.test.js) | 42 | 逐行阅读＋测试执行 | 1–42 | 一致 | Node 测试夹具、入口及断言 |
| [test/telegram.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/telegram.test.js) | 176 | 逐行阅读＋测试执行 | 1–176 | 一致 | Node 测试夹具、入口及断言 |
| [test/translation-automation.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/translation-automation.test.js) | 84 | 逐行阅读＋测试执行 | 1–84 | 一致 | Node 测试夹具、入口及断言 |
| [test/translation-diagnostics.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/translation-diagnostics.test.js) | 175 | 逐行阅读＋测试执行 | 1–175 | 一致 | Node 测试夹具、入口及断言 |
| [test/translation.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/translation.test.js) | 384 | 逐行阅读＋测试执行 | 1–384 | 一致 | Node 测试夹具、入口及断言 |
| [test/tweet-content.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/tweet-content.test.js) | 150 | 逐行阅读＋测试执行 | 1–150 | 一致 | Node 测试夹具、入口及断言 |
| [test/tweet-filter.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/tweet-filter.test.js) | 20 | 逐行阅读＋测试执行 | 1–20 | 一致 | Node 测试夹具、入口及断言 |
| [test/twscrape-timeline.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/twscrape-timeline.test.js) | 512 | 逐行阅读＋测试执行 | 1–512 | 一致 | Node 测试夹具、入口及断言 |
| [test/twscrape.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/twscrape.test.js) | 291 | 逐行阅读＋测试执行 | 1–291 | 一致 | Node 测试夹具、入口及断言 |
| [test/worker-delivery-scheduling.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/worker-delivery-scheduling.test.js) | 389 | 逐行阅读＋测试执行 | 1–389 | 一致 | Node 测试夹具、入口及断言 |
| [test/worker.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/worker.test.js) | 1946 | 逐行阅读＋测试执行 | 1–1946 | 一致 | Node 测试夹具、入口及断言 |
| [test/x-sessions.test.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/x-sessions.test.js) | 99 | 逐行阅读＋测试执行 | 1–99 | 一致 | Node 测试夹具、入口及断言 |

## 脚本、部署模板与静态配置（25 个文件，3,750 行）

| 路径 | 行数 | 核对方式 | 阅读范围 | 线上快照 | 内容 |
|---|---:|---|---|---|---|
| [.github/ci-template.yml](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/.github/ci-template.yml) | 31 | 逐行阅读 | 1–31 | 一致 | 矩阵、依赖锁和命令；未启用 |
| [deploy/v2/tweet-watcher-v2.service](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/deploy/v2/tweet-watcher-v2.service) | 39 | 逐行阅读 | 1–39 | 一致 | 服务模板、写权限、模式和资源上限 |
| [lib/cloudflare-ranges.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/cloudflare-ranges.json) | 24 | 逐行阅读 | 1–24 | 一致 | 受信网段静态表 |
| [scripts/ai-test-browser-smoke.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/ai-test-browser-smoke.cjs) | 251 | 逐行阅读 | 1–251 | 一致 | 浏览器脚本入口、对端替代与断言 |
| [scripts/asset-cache-browser-smoke.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/asset-cache-browser-smoke.cjs) | 238 | 逐行阅读 | 1–238 | 一致 | 浏览器脚本入口、对端替代与断言 |
| [scripts/browser-automation-smoke.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/browser-automation-smoke.cjs) | 191 | 逐行阅读 | 1–191 | 一致 | 浏览器脚本入口、对端替代与断言 |
| [scripts/browser-capabilities-smoke.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/browser-capabilities-smoke.cjs) | 157 | 逐行阅读 | 1–157 | 一致 | 浏览器脚本入口、对端替代与断言 |
| [scripts/browser-redesign-smoke.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/browser-redesign-smoke.cjs) | 416 | 逐行阅读 | 1–416 | 一致 | 浏览器脚本入口、对端替代与断言 |
| [scripts/browser-smoke.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/browser-smoke.cjs) | 190 | 逐行阅读 | 1–190 | 一致 | 浏览器脚本入口、对端替代与断言 |
| [scripts/check-syntax.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/check-syntax.js) | 21 | 逐行阅读 | 1–21 | 一致 | 语法检查覆盖范围 |
| [scripts/install-collector.sh](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/install-collector.sh) | 16 | 逐行阅读 | 1–16 | 一致 | 解释器与哈希锁安装 |
| [scripts/migrate-state.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/migrate-state.cjs) | 70 | 逐行阅读 | 1–70 | 一致 | 离线输入与候选落盘 |
| [scripts/simulation/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/README.md) | 53 | 逐行阅读 | 1–53 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/bootstrap.html](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/bootstrap.html) | 19 | 逐行阅读 | 1–19 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/bridge.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/bridge.py) | 89 | 逐行阅读 | 1–89 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/browser.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/browser.cjs) | 437 | 逐行阅读 | 1–437 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/child.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/child.cjs) | 119 | 逐行阅读 | 1–119 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/harness.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/harness.cjs) | 221 | 逐行阅读 | 1–221 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/run.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/run.cjs) | 31 | 逐行阅读 | 1–31 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/scenarios.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/scenarios.cjs) | 312 | 逐行阅读 | 1–312 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/sign.o-simulation.js](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/sign.o-simulation.js) | 5 | 逐行阅读 | 1–5 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/soak.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/soak.cjs) | 190 | 逐行阅读 | 1–190 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/stress-oracle.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/stress-oracle.cjs) | 136 | 逐行阅读 | 1–136 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/stress.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/stress.cjs) | 200 | 逐行阅读 | 1–200 | 一致 | 隔离模拟、预期结果与执行边界 |
| [scripts/simulation/test_bridge.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/test_bridge.py) | 294 | 逐行阅读 | 1–294 | 一致 | 隔离模拟、预期结果与执行边界 |

## 依赖与来源清单（5 个文件，1,071 行）

| 路径 | 行数 | 核对方式 | 阅读范围 | 线上快照 | 内容 |
|---|---:|---|---|---|---|
| [collector/requirements.lock](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/requirements.lock) | 154 | 结构/依赖核对 | — | 一致 | 17 个精确版本、135 个哈希及公告 |
| [collector/source-lock.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/source-lock.json) | 23 | 结构/依赖核对 | — | 一致 | 核对 16 个 SHA-256 与固定提交 |
| [collector/vendor/TWSCRAPE_LICENSE](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/TWSCRAPE_LICENSE) | 21 | 结构/依赖核对 | — | 一致 | 许可证哈希与清单一致 |
| [package-lock.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/package-lock.json) | 843 | 结构/依赖核对 | — | 内容不同 | 解析 npm 锁、公告与线上版本字段差异 |
| [package.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/package.json) | 30 | 结构/依赖核对 | — | 内容不同 | 版本、引擎、命令与生产依赖 |

## 说明、历史材料与维护文件（88 个文件，7,881 行）

| 路径 | 行数 | 核对方式 | 阅读范围 | 线上快照 | 内容 |
|---|---:|---|---|---|---|
| [.github/CI.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/.github/CI.md) | 17 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [.github/ISSUE_TEMPLATE/bug_report.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/.github/ISSUE_TEMPLATE/bug_report.md) | 56 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [.github/ISSUE_TEMPLATE/config.yml](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/.github/ISSUE_TEMPLATE/config.yml) | 5 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [.github/ISSUE_TEMPLATE/feature_request.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/.github/ISSUE_TEMPLATE/feature_request.md) | 30 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [.github/pull_request_template.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/.github/pull_request_template.md) | 34 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [.gitignore](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/.gitignore) | 109 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [AGENTS.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/AGENTS.md) | 29 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [CHANGELOG.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/CHANGELOG.md) | 119 | 清点与线上比对 | — | 内容不同 | 说明、许可或仓库维护元数据 |
| [CONTRIBUTING.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/CONTRIBUTING.md) | 34 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [LICENSE](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/LICENSE) | 21 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/README.md) | 75 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [SECURITY.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/SECURITY.md) | 17 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [collector/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/README.md) | 209 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [deploy/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/deploy/README.md) | 5 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [deploy/v2/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/deploy/v2/README.md) | 27 | 交叉查阅 | — | 一致 | 核对当前约束、历史差异或已有验证 |
| [docs/AI_TRANSLATION.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/AI_TRANSLATION.md) | 97 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [docs/ARCHITECTURE.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/ARCHITECTURE.md) | 35 | 清点与线上比对 | — | 内容不同 | 说明、许可或仓库维护元数据 |
| [docs/AUTOMATION.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/AUTOMATION.md) | 115 | 交叉查阅 | — | 一致 | 核对当前约束、历史差异或已有验证 |
| [docs/COLLECTION_FEATURES.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/COLLECTION_FEATURES.md) | 73 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [docs/DASHBOARD_REDESIGN.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/DASHBOARD_REDESIGN.md) | 58 | 清点与线上比对 | — | 一致 | 说明、许可或仓库维护元数据 |
| [docs/DEVELOPMENT.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/DEVELOPMENT.md) | 103 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [docs/MIGRATION.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/MIGRATION.md) | 64 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [docs/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/README.md) | 26 | 清点与线上比对 | — | 内容不同 | 说明、许可或仓库维护元数据 |
| [docs/SESSION_HANDOFF.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/SESSION_HANDOFF.md) | 52 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [docs/VERIFICATION.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/VERIFICATION.md) | 149 | 交叉查阅 | — | 内容不同 | 核对当前约束、历史差异或已有验证 |
| [docs/archive/2026-10-24-audit-fixes.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-24-audit-fixes.md) | 28 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-29-audit.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-29-audit.md) | 163 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-29-cutover.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-29-cutover.md) | 65 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-29-verification-log.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-29-verification-log.md) | 269 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-30-capability-implementation.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-30-capability-implementation.md) | 90 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-30-simulation.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-30-simulation.md) | 94 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-30-telegram-upgrade.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-30-telegram-upgrade.md) | 32 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-30-ui-polish.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-30-ui-polish.md) | 35 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-30-ui-upgrade.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-30-ui-upgrade.md) | 40 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-10-30-upgrade.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-10-30-upgrade.md) | 50 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-automation-development.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-automation-development.md) | 39 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-signing-upgrade.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-signing-upgrade.md) | 31 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-fixes-deployment.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-fixes-deployment.md) | 52 | 交叉查阅 | — | 一致 | 核对当前约束、历史差异或已有验证 |
| [docs/archive/2026-12-06-v03-line-audit.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit.md) | 201 | 交叉查阅 | — | 一致 | 核对当前约束、历史差异或已有验证 |
| [docs/archive/2026-12-06-v03-line-audit/coverage.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/coverage.md) | 98 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/api-preview-stale-result.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/api-preview-stale-result.json) | 16 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/collector-soupsieve-advisory.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/collector-soupsieve-advisory.json) | 140 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/npm-audit.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/npm-audit.json) | 22 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/python-osv-audit.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/python-osv-audit.json) | 92 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/reproductions.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/reproductions.json) | 130 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/simulation-regression.log](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/simulation-regression.log) | 19 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/source-manifest.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/source-manifest.json) | 387 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/source-verification.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/source-verification.json) | 8 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/evidence/verify.log](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/evidence/verify.log) | 607 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/repros/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/repros/README.md) | 32 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/repros/api-preview-stale.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/repros/api-preview-stale.cjs) | 103 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/repros/collector-parser-repro.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/repros/collector-parser-repro.cjs) | 39 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/repros/delivery-candidate-removal.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/repros/delivery-candidate-removal.cjs) | 32 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/repros/delivery-enrichment-latency.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/repros/delivery-enrichment-latency.cjs) | 13 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/repros/delivery-ledger-expiry.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/repros/delivery-ledger-expiry.cjs) | 11 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-06-v03-line-audit/repros/delivery-quiet-boundary.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-06-v03-line-audit/repros/delivery-quiet-boundary.cjs) | 14 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [docs/archive/2026-12-08-logging-deployment.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/2026-12-08-logging-deployment.md) | 38 | 交叉查阅 | — | 发布时新增 | 核对当前约束、历史差异或已有验证 |
| [docs/archive/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/docs/archive/README.md) | 25 | 清点与线上比对 | — | 内容不同 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/README.md) | 190 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/REPRODUCE.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/REPRODUCE.md) | 76 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/SHA256SUMS](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/SHA256SUMS) | 18 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/auth-security-review.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/auth-security-review.md) | 120 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/auth-security.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/auth-security.json) | 56 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/curl-security.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/curl-security.json) | 56 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/current-adapter-compatibility.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/current-adapter-compatibility.json) | 34 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/dependency-osv.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/dependency-osv.json) | 6 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/metadata.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/metadata.json) | 38 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/pagination-main.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/pagination-main.json) | 244 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/pagination-v0.20.1.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/pagination-v0.20.1.json) | 264 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/research-requirements.txt](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/research-requirements.txt) | 29 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/evidence/upstream-tests.log](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/evidence/upstream-tests.log) | 27 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/maintenance-review.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/maintenance-review.md) | 143 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/pagination-review.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/pagination-review.md) | 118 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/probes/assert-pagination.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/probes/assert-pagination.py) | 38 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/probes/auth-security.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/probes/auth-security.py) | 71 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/probes/curl-security.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/probes/curl-security.py) | 110 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261023/probes/pagination.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261023/probes/pagination.py) | 127 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261029-capabilities/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261029-capabilities/README.md) | 144 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261029-capabilities/evidence.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261029-capabilities/evidence.json) | 327 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261029-capabilities/probe-results.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261029-capabilities/probe-results.json) | 30 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261029-capabilities/verify-content.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261029-capabilities/verify-content.cjs) | 77 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261029-capabilities/verify-transport.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261029-capabilities/verify-transport.py) | 135 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261206-compatibility/README.md](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261206-compatibility/README.md) | 109 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261206-compatibility/evidence.json](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261206-compatibility/evidence.json) | 509 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261206-compatibility/prepare-signing-sources.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261206-compatibility/prepare-signing-sources.py) | 13 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261206-compatibility/request-probe.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261206-compatibility/request-probe.py) | 34 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261206-compatibility/response-probe.cjs](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261206-compatibility/response-probe.cjs) | 45 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
| [research/twscrape-20261206-compatibility/signing-probe.py](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/research/twscrape-20261206-compatibility/signing-probe.py) | 119 | 清点与线上比对 | — | 一致 | 历史研究、材料或复现代码，未逐行审阅 |
