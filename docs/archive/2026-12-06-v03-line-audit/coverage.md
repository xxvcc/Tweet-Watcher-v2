# 审计覆盖表

对应 [2026-12-06 主报告](../2026-12-06-v03-line-audit.md)，所有行数和 SHA-256 来自 [固定源码清单](evidence/source-manifest.json)。范围固定为 77 文件、20,857 行；下表不把机械校验与人工逐行阅读混为一谈。

| 类别 | 文件数 | 行数 | 方式 |
|---|---:|---:|---|
| 第一方运行源码（Node、前端、Python 桥接） | 31 | 9,572 | 全部逐行 |
| 包配置与代理 CIDR 数据 | 2 | 54 | 全部逐行 |
| 随仓库保存的 twscrape Python 源码 | 15 | 5,607 | 全部逐行，并判断调用可达性 |
| Python 采集器测试与原生 HTTP/2 fixture | 4 | 1,050 | 全部逐行；Python 用例随 verify 执行 |
| 辅助脚本、拟真工具、部署 service 模板 | 22 | 3,554 | 全部逐行；仅实际执行项计入验证结果 |
| 采集器源锁与 Python 依赖锁 | 2 | 177 | 逐行核对并执行来源/元数据与公告检查 |
| npm 依赖锁 | 1 | 843 | 逐条结构校验与公告检查 |
| 合计 | 77 | 20,857 | 76 文件/20,014 行逐行；1 文件/843 行结构校验 |

普通 `test/*.test.js` 按疑点选择性阅读，并全量执行；不列入以上逐行覆盖计数。README、DEVELOPMENT、SESSION_HANDOFF、AUTOMATION、VERIFICATION、迁移和部署说明用于核对约定，不表示所有文档逐行无遗漏。`node_modules`、`.venv` 及操作系统依赖的源码未逐行审计。

“全文件”表示所列快照中的第 1 行至最后一行均完成阅读，不表示所有分支都运行过，也不表示已证明没有其他缺陷。真实 X/Telegram/AI、生产数据与正式服务均未访问。

| 文件 | 行数 | 审查方式 | 重点 |
|---|---:|---|---|
| [collector/bridge.py](../../../collector/bridge.py) | 660 | 逐行，全文件 | 固定来源校验、受限传输、签名缓存、预算、错误分类、JSON/ID 边界 |
| [collector/requirements.lock](../../../collector/requirements.lock) | 154 | 逐行，全文件 | 17 个固定版本、wheel hash、与安装脚本约束及公告核对 |
| [collector/source-lock.json](../../../collector/source-lock.json) | 23 | 逐行，全文件 | 上游 commit、16 项源文件/许可证 SHA-256；与导入校验一致 |
| [collector/tests/native_h2_fixture.cjs](../../../collector/tests/native_h2_fixture.cjs) | 39 | 逐行，全文件 | 合成/本地对端、协议或签名/原生传输断言、隔离限制；见主报告 R2 |
| [collector/tests/test_bridge.py](../../../collector/tests/test_bridge.py) | 391 | 逐行，全文件 | 合成/本地对端、协议或签名/原生传输断言、隔离限制；见主报告 R2 |
| [collector/tests/test_native_transport.py](../../../collector/tests/test_native_transport.py) | 277 | 逐行，全文件 | 合成/本地对端、协议或签名/原生传输断言、隔离限制；见主报告 R2 |
| [collector/tests/test_signing.py](../../../collector/tests/test_signing.py) | 343 | 逐行，全文件 | 合成/本地对端、协议或签名/原生传输断言、隔离限制；见主报告 R2 |
| [collector/vendor/twscrape/__init__.py](../../../collector/vendor/twscrape/__init__.py) | 11 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/account.py](../../../collector/vendor/twscrape/account.py) | 85 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/accounts_pool.py](../../../collector/vendor/twscrape/accounts_pool.py) | 469 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/api.py](../../../collector/vendor/twscrape/api.py) | 837 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/cli.py](../../../collector/vendor/twscrape/cli.py) | 255 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/db.py](../../../collector/vendor/twscrape/db.py) | 165 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/http.py](../../../collector/vendor/twscrape/http.py) | 298 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/imap.py](../../../collector/vendor/twscrape/imap.py) | 111 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/logger.py](../../../collector/vendor/twscrape/logger.py) | 73 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/login.py](../../../collector/vendor/twscrape/login.py) | 279 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/models.py](../../../collector/vendor/twscrape/models.py) | 1,515 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/queue_client.py](../../../collector/vendor/twscrape/queue_client.py) | 473 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/telemetry.py](../../../collector/vendor/twscrape/telemetry.py) | 126 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/utils.py](../../../collector/vendor/twscrape/utils.py) | 480 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [collector/vendor/twscrape/xclid.py](../../../collector/vendor/twscrape/xclid.py) | 430 | 逐行，全文件 | 完整上游实现与业务可达性；未把仅导入的高层方法当作实际调用 |
| [deploy/v2/tweet-watcher-v2.service](../../../deploy/v2/tweet-watcher-v2.service) | 39 | 逐行，全文件 | 模板环境、运行身份、状态目录及系统级限制；非现场部署核验 |
| [lib/ai-usage.js](../../../lib/ai-usage.js) | 114 | 逐行，全文件 | 用量与估算持久化、未知用量、容量和失败处理 |
| [lib/alerts.js](../../../lib/alerts.js) | 176 | 逐行，全文件 | 故障/恢复顺序、合并、冷却、取消、投递持久状态 |
| [lib/auth.js](../../../lib/auth.js) | 195 | 逐行，全文件 | 首次设置、哈希、会话、CSRF、过期与撤销 |
| [lib/automation-settings.js](../../../lib/automation-settings.js) | 110 | 逐行，全文件 | 新配置默认值、边界、路由引用、时间/摘要/费用校验 |
| [lib/cloudflare-ranges.json](../../../lib/cloudflare-ranges.json) | 24 | 逐行，全文件 | CIDR 配置内容与可信代理使用边界；未实时向 CDN 核对最新列表 |
| [lib/collector-catchup.js](../../../lib/collector-catchup.js) | 106 | 逐行，全文件 | 补采阶段、完整性、持久恢复、容量和过期 |
| [lib/collector-source.js](../../../lib/collector-source.js) | 46 | 逐行，全文件 | 来源标识、结构与规范化 |
| [lib/config.js](../../../lib/config.js) | 377 | 逐行，全文件 | 配置兼容、凭据、revision、事务、来源/会话校验 |
| [lib/data-directory.js](../../../lib/data-directory.js) | 110 | 逐行，全文件 | 私有目录、权限、链接与同步边界 |
| [lib/delivery-policy.js](../../../lib/delivery-policy.js) | 74 | 逐行，全文件 | 目标、分组、时间策略、时区/DST、摘要与重要来源 |
| [lib/evidence.js](../../../lib/evidence.js) | 75 | 逐行，全文件 | 证据完整性、脱敏、大小与存储失败 |
| [lib/migration.js](../../../lib/migration.js) | 193 | 逐行，全文件 | 旧状态转换、目标绑定、无法无损表达时拒绝 |
| [lib/outbox-automation.js](../../../lib/outbox-automation.js) | 278 | 逐行，全文件 | 冻结目标、共享计划、逐段确认、历史、消息操作、容量 |
| [lib/outbox.js](../../../lib/outbox.js) | 516 | 逐行，全文件 | 格式 1/2/3、候选事务、检查点、去重、容量、删除与恢复 |
| [lib/public-assets.js](../../../lib/public-assets.js) | 38 | 逐行，全文件 | 内容哈希与静态资源映射 |
| [lib/runtime.js](../../../lib/runtime.js) | 36 | 逐行，全文件 | development/只读/live 进程级权限边界 |
| [lib/state.js](../../../lib/state.js) | 121 | 逐行，全文件 | 运行状态、事件、历史和日志边界 |
| [lib/store.js](../../../lib/store.js) | 141 | 逐行，全文件 | missing/corrupt 区分、原子写、rename/fsync、错误处理 |
| [lib/telegram.js](../../../lib/telegram.js) | 216 | 逐行，全文件 | 消息格式、分段、目标/话题、响应确认、错误/退避与进程控制 |
| [lib/translation-settings.js](../../../lib/translation-settings.js) | 24 | 逐行，全文件 | AI 配置常量与上限 |
| [lib/translation.js](../../../lib/translation.js) | 297 | 逐行，全文件 | 服务地址/Key、输入输出、缓存/术语表、摘要、用量及失败回退 |
| [lib/tweet-content.js](../../../lib/tweet-content.js) | 293 | 逐行，全文件 | 可选内容、正文/媒体规范、合并、投递计划版本 |
| [lib/tweet-filter.js](../../../lib/tweet-filter.js) | 24 | 逐行，全文件 | 包含/排除优先级、关系类型、规范化与指纹 |
| [lib/twscrape-timeline.js](../../../lib/twscrape-timeline.js) | 459 | 逐行，全文件 | 页面覆盖、身份、正文、关系、游标与可选附加内容 |
| [lib/twscrape.js](../../../lib/twscrape.js) | 496 | 逐行，全文件 | 子进程协议、预算、证据、补采、采集与检查点 |
| [lib/worker.js](../../../lib/worker.js) | 802 | 逐行，全文件 | 采集/投递调度、暂停/代次、事务、路由/摘要、提醒与控制边界 |
| [lib/x-sessions.js](../../../lib/x-sessions.js) | 168 | 逐行，全文件 | 会话选择、冷却、配额与诊断 |
| [package-lock.json](../../../package-lock.json) | 843 | 逐条结构校验 | 69 个依赖条目的固定版本、registry URL、integrity 与公告查询 |
| [package.json](../../../package.json) | 30 | 逐行，全文件 | 版本、运行入口、脚本范围、依赖声明与 Node 要求 |
| [public/app.js](../../../public/app.js) | 2,087 | 逐行，全文件 | 草稿、异步响应、来源/路由编辑、消息操作、规则预演、错误显示 |
| [public/index.html](../../../public/index.html) | 304 | 逐行，全文件 | 控件、标签、入口、脚本与静态资源装载 |
| [public/style.css](../../../public/style.css) | 208 | 逐行，全文件 | 布局、响应式、交互状态与可见性 |
| [scripts/ai-test-browser-smoke.cjs](../../../scripts/ai-test-browser-smoke.cjs) | 251 | 逐行，全文件 | 隔离浏览器、fixture 与实际后端边界、脚本断言和清理；非真实服务验收 |
| [scripts/asset-cache-browser-smoke.cjs](../../../scripts/asset-cache-browser-smoke.cjs) | 238 | 逐行，全文件 | 隔离浏览器、fixture 与实际后端边界、脚本断言和清理；非真实服务验收 |
| [scripts/browser-automation-smoke.cjs](../../../scripts/browser-automation-smoke.cjs) | 167 | 逐行，全文件 | 隔离浏览器、fixture 与实际后端边界、脚本断言和清理；非真实服务验收 |
| [scripts/browser-capabilities-smoke.cjs](../../../scripts/browser-capabilities-smoke.cjs) | 157 | 逐行，全文件 | 隔离浏览器、fixture 与实际后端边界、脚本断言和清理；非真实服务验收 |
| [scripts/browser-redesign-smoke.cjs](../../../scripts/browser-redesign-smoke.cjs) | 416 | 逐行，全文件 | 隔离浏览器、fixture 与实际后端边界、脚本断言和清理；非真实服务验收 |
| [scripts/browser-smoke.cjs](../../../scripts/browser-smoke.cjs) | 190 | 逐行，全文件 | 隔离浏览器、fixture 与实际后端边界、脚本断言和清理；非真实服务验收 |
| [scripts/check-syntax.js](../../../scripts/check-syntax.js) | 21 | 逐行，全文件 | 语法检查文件范围及失败传播 |
| [scripts/install-collector.sh](../../../scripts/install-collector.sh) | 16 | 逐行，全文件 | 固定来源/二进制 wheel、require-hashes 与隔离安装 |
| [scripts/migrate-state.cjs](../../../scripts/migrate-state.cjs) | 70 | 逐行，全文件 | 迁移参数、输入目录、只读预检与写入边界 |
| [scripts/simulation/bootstrap.html](../../../scripts/simulation/bootstrap.html) | 19 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/bridge.py](../../../scripts/simulation/bridge.py) | 89 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/browser.cjs](../../../scripts/simulation/browser.cjs) | 437 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/child.cjs](../../../scripts/simulation/child.cjs) | 113 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/harness.cjs](../../../scripts/simulation/harness.cjs) | 212 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/run.cjs](../../../scripts/simulation/run.cjs) | 31 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/scenarios.cjs](../../../scripts/simulation/scenarios.cjs) | 263 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/sign.o-simulation.js](../../../scripts/simulation/sign.o-simulation.js) | 5 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/soak.cjs](../../../scripts/simulation/soak.cjs) | 190 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/stress-oracle.cjs](../../../scripts/simulation/stress-oracle.cjs) | 136 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/stress.cjs](../../../scripts/simulation/stress.cjs) | 200 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [scripts/simulation/test_bridge.py](../../../scripts/simulation/test_bridge.py) | 294 | 逐行，全文件 | 本地 TLS/进程隔离、故障注入、实际验证边界、旧/新状态兼容；见 F7 |
| [server.js](../../../server.js) | 828 | 逐行，全文件 | 认证与 CSRF、配置 revision、来源删除、控制 API、预演/消息/提醒/用量接口、SSE |
