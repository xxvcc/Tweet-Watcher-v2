# Tweet Watcher v2

使用 **twscrape 采集 X、通过 Telegram 推送**的中文监控面板。当前预发布版本 **[0.3.0-beta.4](https://github.com/xxvcc/Tweet-Watcher-v2/releases/tag/v0.3.0-beta.4)**，支持账号/回复、List、关键词来源、持续补采和持久媒体投递。默认关闭外部请求，支持独立的只读验证模式。

采集器继续固定到 twscrape `725ff165`（0.21.1 加签名 URL 修复），适配哈希命名的签名脚本与更新后的 GraphQL 接口；签名资源在单次初始化内有界复用，预算、地址和重定向错误保留准确分类。短文图文合并与长文完整分段继续保留，规则与状态兼容见[内容指南](docs/COLLECTION_FEATURES.md#内容与-telegram)。实际部署与验证结果分别见[维护交接](docs/SESSION_HANDOFF.md)和[验证摘要](docs/VERIFICATION.md)，本地版本更新不等于 GitHub 发布。

源自 [Tweet-Watcher v3.5.0](https://github.com/xxvcc/Tweet-Watcher/releases/tag/v3.5.0)，保留历史与 MIT 归属。v2 使用独立目录、凭据、状态与端口。这里的 v2 表示架构代际。

## 功能

- 消息中心：按来源、日期、状态与关键词查询持久投递历史，查看分段进度和过滤原因；暂停后可恢复失败投递或明确跳过。
- 来源分组和多目标路由：同一来源可发送到多个 Telegram 群、频道或话题，逐目标保存确认；已入队消息保留原目标。
- 可配置异常/恢复提醒、过滤规则离线预演、安静时段、定时资讯摘要与重要来源即时投递。
- 可选 AI 摘要、翻译术语表及持久用量/费用估算。新设置默认关闭外部自动化，具体操作与限制见[消息中心与自动化](docs/AUTOMATION.md)。

- 配置账号帖子/回复、List 或 Latest 搜索来源；支持 List 成员预览导入、帖子类型和关键词筛选。首轮建立基线，后续推送新记录。
- 固定 twscrape 源码提交，Python 负责请求签名和单页传输，Node 严格校验整页与分页覆盖。
- 置顶、回复模块、转发、引用、回复与编辑 ID 保留；置顶和模块不能冒充时间线边界。
- 原始响应证据先持久化，再判断水位。坏页、循环游标、磁盘失败和追赶预算耗尽均不推进水位。
- 持久发送队列支持引用、媒体、Article 与按需对话背景；图片、视频、相册和动画逐部分确认，重启继续未完成部分。采集与投递独立调度。
- 可选 AI 中文翻译：结合正文文字与 X 语言标记，跳过纯中文，将其他语言及混合正文中的外语部分译成简体中文；通过可配置的 OpenAI 兼容接口请求，Telegram 保留原文，翻译失败仍推送原文。见[判断规则与边界](docs/AI_TRANSLATION.md)。
- 逐条翻译/摘要诊断日志：按来源、推文 ID 和处理 ID 查询结果码、耗时、HTTP 状态、缓存及退避；路由投递另记录 Telegram 分段失败与重试。见[日志查询](docs/AI_TRANSLATION.md#翻译诊断日志)。
- AI 设置提供“发送 hi 测试”：使用当前填写的地址、模型和 Key 显示 AI 回复及耗时，不保存配置、不启用翻译；仅在 live 模式可用，翻译开关关闭时也能测试。
- 首页统一展示来源、运行概况与活动；设置按五类组织，来源可折叠编辑，手机直接选择分类；支持深浅主题、跨分类草稿和固定保存入口。
- 密码认证、CSRF、独立来源、请求限速及安全响应头沿用第一代安全修复。
- 配置与凭据使用可恢复的事务提交；状态持久化失败停止使用，SSE 静默超时后自动改用 HTTP 刷新。

支持默认 X Cookie 和额外登录会话，按会话与操作管理限流/健康；会话不等于监控目标。可配置受控 HTTP(S) 代理，不提供密码登录或自动验证码。新功能的开关、限制和状态升级见[来源、内容与会话](docs/COLLECTION_FEATURES.md)。

## 启动

需要 **Node.js 22+、Python 3.11.5+**，Python 需支持 `venv`。在 Linux 上：

```sh
git clone https://github.com/xxvcc/Tweet-Watcher-v2.git
cd Tweet-Watcher-v2
npm ci --ignore-scripts
npm run collector:install
npm run verify
npm start
```

访问 `http://127.0.0.1:8788`，用启动终端的一次性设置令牌创建管理密码。远程主机可使用 VS Code 转发 8788 端口。不要把令牌、Cookie 或密码贴入聊天或 Issue。

| 启动模式 | 手动采集 | 定时监控 | Telegram 发送 | AI 自动翻译 | AI 手动测试 |
|---|---|---|---|---|---|
| 默认 `development` | 关闭 | 关闭 | 关闭 | 关闭 | 关闭 |
| `TW_RUNTIME_MODE=read-only` | 开启 | 关闭 | 关闭 | 关闭 | 关闭 |
| `TW_RUNTIME_MODE=live` | 开启 | 开启 | 开启 | 配置后可开启 | 可发送 hi 测试 |

先使用 `TW_RUNTIME_MODE=read-only npm start`，在面板保存监控目标和 X 的 `auth_token`、`ct0`，再点击“测试采集”。发送需要显式切换到 `live` 并配置 Bot/Chat ID。模式只能在进程启动时选择，面板不能绕过开关。

`DATA_DIR` 默认是项目内被 Git 忽略的 `data/`；部署时使用本实例独占的私有目录。它会拒绝第一代生产目录、公开静态目录和指向这些目录的软链接。

## 已验证与边界

本版修复来源删除确认、顶层推文字段兼容、共享摘要容量、补采故障隔离和跨目标去重等 17 项审计发现。可按编号查看对应改动与回归。完整测试与本机切换记录见发布页。[修复对照](docs/archive/2026-12-08-v03-beta4-audit-fixes.md) · [发布记录](https://github.com/xxvcc/Tweet-Watcher-v2/releases/tag/v0.3.0-beta.4)

上一版 `0.3.0-beta.3` 汇总消息中心与自动化、可靠性修复、采集器签名升级和逐条 AI/Telegram 诊断日志。日志补丁已于 2026-12-08 部署本机，独立快照 Node **563/563**、Python **73/73** 通过，恢复后五来源采集正常。运行快照保留 `0.3.0-beta.2` 包版本，应用代码与本次发布一致；版本与文档更新不替换该快照。具体验证与发布对应关系见[本次记录](docs/archive/2026-12-08-logging-deployment.md)。

此前 `0.3.0-beta.2` 已推送 GitHub `main` 并于 2026-12-06 部署本机，包含自动化功能与逐行审计修复；该阶段未单独创建 GitHub Release，其改动归入本次 `0.3.0-beta.3` 发布。526 项 Node、73 项 Python、完整链路/压力/强杀恢复、7 套浏览器及五分钟调度检查通过；上线前认证只读预检及恢复后四来源采集通过。详见[修复与上线记录](docs/archive/2026-12-06-v03-fixes-deployment.md)。

本版的离线回归、电脑/手机浏览器、真实 X 验证与未验证项目集中记录在[当前验证摘要](docs/VERIFICATION.md)。2026-10-30 的本机升级见[部署记录](docs/archive/2026-10-30-upgrade.md)；本机部署和远程发布分别管理。

此前部署版本曾完成四账号采集、生产交接、Telegram 测试及 AI 多语言验证；本次能力扩展使用独立测试状态。当前正式代码位置见[维护交接](docs/SESSION_HANDOFF.md)，历史结果不替代新媒体真实投递或自然新增推文的端到端验收。

X 网页接口可能改变，Cookie 可能失效；错误会明确显示，不会伪装成“没有新推文”。每轮最多 5 页 / 90 秒；增量缺口按完整页保存并跨轮恢复，单任务上限 100 页 / 1000 条 / 6 MiB / 7 天。超限、坏页或未知覆盖保持旧水位，恢复入口与其他容量限制见功能指南。Telegram 采用至少一次交付：消息发送成功但本地确认前崩溃，恢复时可能重发。

## 文档

- [文档索引](docs/README.md)：当前指南与历史归档入口
- [开发与配置](docs/DEVELOPMENT.md)、[AI 翻译与 hi 测试](docs/AI_TRANSLATION.md)
- [部署说明](deploy/v2/README.md)、[生产迁移与回退](docs/MIGRATION.md)
- [验证摘要](docs/VERIFICATION.md)、[架构与后续范围](docs/ARCHITECTURE.md)
- [变更记录](CHANGELOG.md)、[安全报告](SECURITY.md)、[CI 状态](.github/CI.md)

第一代历史文档和部署文件请到 [第一代仓库](https://github.com/xxvcc/Tweet-Watcher/tree/v3.5.0) 查看。本目录仅保留第二代运行代码与部署模板。采用 [MIT License](LICENSE)。twscrape 的许可证和固定源码位于 `collector/vendor/`。
