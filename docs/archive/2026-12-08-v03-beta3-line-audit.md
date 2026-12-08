# Tweet Watcher v2 逐行审计 · 2026-12-08

**最先处理三项。** 批量删来源时，管理员可能清掉确认框里没列出的待发消息。X 的一种已知推文字段布局会让整个来源停在同一页。两个来源收录同一批长消息时，允许配置的 50 条摘要可能一直发不出。前者可造成不可逆丢失，后两者在触发时会保留旧水位或待发数据，表现为发不出新消息。具体条件和证据见 F1–F3。

## 对象与覆盖

- 开发提交和发布标签 `v0.3.0-beta.3` 都指向 `0f3e49a03bd17c7ccf408d9cdcd9f68868b02340`。线上 systemd 主进程 PID 3650429 的工作目录和 `current` 符号链接均指向 `20261208-logging-0b1f6e7c6bfb`。
- 将发布提交的 211 个跟踪文件逐个与该快照比较。195 个字节一致。14 个 Markdown 文件在发布后更新或仅存在于发布提交，另外 2 个是包版本元数据。线上包写着 `0.3.0-beta.2`，应用实现与本次审计提交一致。
- 从第一行到末行阅读了 31 个自有应用文件、9,748 行，覆盖服务入口、全部 `lib/*.js`、Python 桥接，以及面板的 JS、HTML 和 CSS。另外逐行审阅固定 twscrape 的 15 个 Python 源文件（5,607 行）、47 个回归测试和夹具（13,686 行），以及脚本、部署模板和静态配置。包括这四类在内，共逐行审阅 118 个文件、32,791 行。已安装的其他第三方依赖核对了锁版本和公告，历史研究与归档材料按清单标注范围。逐文件清单列出每一项审阅方式和线上比对结果。[211 个文件的清单](2026-12-08-v03-beta3-coverage.md)
- P1 表示可丢失待发内容或令主要业务持续停滞，P2 表示特定配置下功能错误、告警失真或明显增加主进程负担，P3 表示诊断或辅助工具局部异常。代码能走到的条件、离线观察值和线上发生记录分别标明。这里列出 15 项实现问题和 2 项有现有测试保护的设计风险。

## P1

### F1　批量删除来源的确认没有绑定实际待删除的队列

面板同时删除 A、B 时，若最新状态只有 A 有待发，弹窗只列 A。确认后客户端送出全局 `discard_removed_pending: true`。如果 B 此时也有新消息，后端重新算出 A、B 都有待发，却因同一个布尔值直接通过。之后 `prune` 会清掉 B 的独立队列。配置版本只能标识设置编辑，入队不会更改它。已冻结的共享摘要另有依赖保护。[面板确认](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/public/app.js#L1836) · [服务端复核](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/server.js#L399) · [队列清理](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/outbox.js#L351)

**证据与验收。** 隔离面板、真实 API 和临时持久队列联合核对，两个来源各有 1 条待发，弹窗只列出 A，保存返回 HTTP 200，下次暂停态 tick 清掉了两个队列，外部发送次数为 0。现有回归能拦截未落盘事务，两个来源消息都已提交时仍会接受过期确认。修复可由服务端返回将丢弃的来源及待发 ID 集合的摘要，提交时同步比对。在确认期间为 B 新增一条待发，应再次列出 B，且旧队列保持可读。[已有回归](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-automation.test.js#L143)

### F2　已知的 X 顶层 Tweet 布局会使整页采集失败

固定的 twscrape 上游记录了 `legacy=null`、正文和时间等字段放到 Tweet 顶层的布局。项目桥接返回原始 GraphQL JSON，Node 解析器要求 `legacy` 为对象，随后从它读取时间和正文。账号、列表、搜索共用此解析逻辑。相关页反复返回时，来源不能向前推进。[上游字段说明](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/vendor/twscrape/utils.py#L247) · [桥接响应](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/collector/bridge.py#L519) · [项目解析器](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/twscrape-timeline.js#L198)

**证据与验收。** 离线用同一作者、推文 ID、正文、时间和末页指令，只改变字段放置位置。旧布局成功，新布局得到 `TIMELINE_INCOMPLETE`。线上出现频率未知。应分别支持两种布局，保持作者身份、重复字段一致性和完整页校验；为普通推文、引用、转发和媒体各检查两种布局及字段冲突。

### F3　共享摘要为每条成员复制整份计划，合法批次可反复超限

worker 取同一时间桶最多 50 条消息，每项取最多 600 字的原文摘录。冻结计划时，outbox 在每条成员以及其他重合来源的同目标记录里复制全部分段和成员 ID，然后对整份文件执行容量检查。准备失败会终止当轮投递，下一轮又选中同样大小的批次。其他来源仍可能在轮换到前面时前进。[组批与发送](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L473) · [复制与容量检查](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/outbox-automation.js#L173) · [调度异常处理](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L647)

**证据与验收。** 账号与列表各捕获相同的 50 条 600 汉字消息，指向同一目标。初始队列为 223,653 字节，50 条摘要连续两次返回 `OUTBOX_FULL`，还没走到 Telegram。对同一份队列取 25 条可成功冻结，大小为 2,627,472 字节。可共享存储一份计划，或在首次发送前按容量缩小批量。回归须校对分批后的每个成员、每个目标及中途重启后的分段确认。

## P2

| 编号 | 触发、影响与证据 | 修复与验收重点 |
|---|---|---|
| F4 | **首次填 Bot Token 后仍然无法发送旧队首。** live 模式已有 X 会话和有效 Chat ID，但 Bot Token 暂空时，新消息仍能以空 Token 的目标指纹入队并推进水位。补齐 Token 后新旧指纹不同，恢复空值也不能发送。合成入队观察到水位 1 → 2，补齐凭据后队首指纹不匹配。后续同来源同目标也会等待。[捕获](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L305) · [指纹](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/delivery-policy.js#L23) · [发送门禁](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L457) | 在接受待发消息前核对目的地是否已可绑定，补初次配置的路径。已有空指纹队列须显式核对后才允许恢复，保留真实旧 Bot 的隔离。 |
| F5 | **保存无关配置会改写含逗号的关键词。** API 允许单条关键词带半角或全角逗号。面板用逗号拼接再拆分。离线只改 Chat ID 后，单个 `red, green` 被保存成 `red`、`green`，界面提示保存成功。用于排除词时，此后只匹配其中一词的消息也会被过滤。[配置校验](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/config.js#L27) · [载入](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/public/app.js#L1464) · [保存](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/public/app.js#L1539) · [匹配](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/tweet-filter.js#L12) | 使用可无损往返的逐项编辑器。对既有含两种逗号的词仅改其他字段，再比较实际规则。 |
| F6 | **队列处于未确认事务时，面板仍可能显示“无待发送消息”。** 服务端同时提供已提交计数和 `outboxReady`。已有回归验证，待提交 1 条时可返回计数 0、ready=false。面板只检查计数是否为整数，合成 DOM 显示 0。后端阻止在这种状态下删源。[诊断](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L197) · [面板](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/public/app.js#L465) · [回归](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/server-automation.test.js#L143) | 首页、来源卡和删除预览一起显示“待确认”；提交恢复后再显示实际条数。 |
| F7 | **提醒文件故障会打断普通来源的采集。** 启用提醒后，来源检查在 finally 中同步写提醒，失败后外层 catch 又对同一存储写一次。第二次异常会跳出到期来源循环，后续来源当轮没有机会。已成功的采集也可能被标为失败。由错误传播路径确认，故障持续时对各来源的延迟取决于调度。[提醒读写](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/alerts.js#L47) · [采集收尾](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L319) · [外层处理](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L735) | 将提醒持久化错误单独记录，保留坏文件，并让健康来源继续。验证两个同时到期的来源和独立的提醒健康状态。 |
| F8 | **提醒开启后，健康空闲来源每一轮都重写整份提醒文件。** 即使没有待发，worker 仍对每个来源观察 backlog。组件更新观测时间并同步写文件和目录。连续三个空闲观测得到 3 次写入、0 个通知。5 秒是上一轮结束后的等待时间，实际延迟取决于来源数、文件大小和磁盘。[巡检](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L752) · [条件与落盘](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/alerts.js#L82) · [同步屏障](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/store.js#L96) | 合并一轮写入，跳过不影响阈值、冷却或恢复的健康更新；用写入次数和事件序列验收。 |
| F9 | **每个状态订阅都会重复同步读取并校验全部补采原文。** 面板需要页数等摘要，但每个 SSE 连接在状态广播时都独立读取、解析并哈希全套补采页。允许同时保留 32 个任务、合计 64 MiB。调用次数随面板连接数增长，运行在 Node 主事件循环。通过调用点和容量界限确认，本次没有测量生产延迟。[读取](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/collector-catchup.js#L89) · [校验](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/collector-catchup.js#L22) · [每连接调用](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/server.js#L755) | 保存、移除和恢复成功时更新摘要，广播复用同一份快照；推进采集水位仍需完整性验证。以多订阅下文件读取次数验收。 |
| F10 | **旧版待发缺少捕获时间，积压提醒可能永远不响。** 旧队列是受支持的输入，可能没有 `capturedAt`。若所有剩余条目均如此，每次巡检都用当轮当前时间代替，分钟级积压告警一直达不到阈值。静态核对了旧路径入队和巡检。[旧路径入队](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/outbox.js#L418) · [巡检年龄](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L752) | 为旧格式持久化首次观测时间。跨重启超过阈值时，应通知一次并遵守冷却。 |
| F11 | **离线跨代迁移丢失新采集到的附件或文章内容。** 迁移将交接窗口内的推文按旧字段白名单投影，未保留 `content`，然后推进水位。以含 1 张有效图片的新推文走实际转换，ID 102 进入 pending、采集水位变成 102，但 pending 已无 `content`。此项影响手工使用迁移工具时的交接窗口。[字段投影](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/migration.js#L70) · [更新水位](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/migration.js#L119) | 转为可表达附加内容的状态，或明确拒绝该候选。回归直接比较迁移前后媒体、引用、文章与关系字段。 |

## P3

| 编号 | 触发、影响与证据 | 修复与验收重点 |
|---|---|---|
| F12 | **特定 AI 成功 HTTP 响应被记为请求失败。** 服务给出 HTTP 200，唯一候选为 null 时，读取候选属性抛出 TypeError。离线比较得到空对象为 `INVALID_RESPONSE`，null 为 `REQUEST_FAILED`，均记录 HTTP 200 和一次请求。两种情况下都回退原文。[响应校验](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/translation.js#L126) · [结果分类](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/translation.js#L280) | 验证候选为对象后再取字段，并为连接测试、翻译和摘要验证相同的分类。 |
| F13 | **线程恰好达到显示上限时误报截断。** 有明确终止证据、无剩余游标且正好有 N 条附加帖时，代码将 `complete` 置假。离线设 N=2，附加 1、2、3 条分别得到完整、截断、截断。第二组已显示全部三条含主帖。[线程结束条件](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/twscrape.js#L438) | 结合剩余游标、根帖补查和实际超额数量判断；分别断言少一条、恰好、超一条。 |
| F14 | **同名普通帖子与回复来源并存时，“测试此来源”会测错接口。** 回复来源排在前面时，前端提交普通来源的精确键，后端单次 find 的用户名分支先匹配回复来源。离线 worker 请求 `alice`，采集调用却是 `replies`，面板仍能显示成功。定时采集使用另一条路径。[提交](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/public/app.js#L1470) · [匹配](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L796) | 先完整查找稳定来源键，再处理旧客户端用户名；用两个顺序验证普通/回复来源各自选中的操作。 |
| F15 | **迁移覆盖报告在命中用户身份缓存时可能被拒绝。** 实际采集器默认复用身份 15 分钟，缓存命中时仅返回用户对象，当次证据只新增时间线页。转换工具要求页数加一份身份哈希。由生产采集构造、证据数组、迁移校验三个调用点交叉确认。结果为拒绝生成候选，原状态安全。[身份缓存](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/twscrape.js#L219) · [生产配置](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/twscrape.js#L482) · [证据约束](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/migration.js#L106) | 交接工具可显式采集新身份证据，或随缓存保存可复核的原身份材料引用。分别验证冷缓存、热缓存及补采重放；保留证据绑定要求。 |

## 两项跨来源设计风险

1. **一份补采文件损坏可以令健康来源和已准备的投递一起停下。** 清理失效任务先全量列举，任一坏文件抛错；典型空闲轮次会在启动投递前退出。状态 API 也依赖同一枚举，SSE 会断开。现有演练明确要求受损证据阻止推进；跨来源调用链进一步扩大了影响。一条坏记录属于已移除来源时，正常重置入口又要求来源仍在配置内。可把文件完整性失败绑定到受影响的来源，让面板仍能展示错误。验证应同时包含一个故障来源和一个无关健康来源，以及已冻结的健康投递。[枚举](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/collector-catchup.js#L89) · [调度](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L704) · [重置](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L844) · [现有演练](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/scenarios.cjs#L273)
2. **长期无匹配的搜索会耗尽其他目标共享的去重容量。** 空结果继续沿用原水位。全局账本取所有搜索窗口最低下界，保留此后所有目标的确认。与待发预留共用 20,000 个位置。即便搜索只发往 A，B 的过期确认也可导致新捕获被拒，旧水位保持。离线对照中，移除无共享摘要依赖的休眠搜索后，B 的新捕获恢复。正常 25 小时保留期及迟到搜索去重受现有回归保护。可按目标限定保护范围并展示占用原因，测试须覆盖路由变更、迟到重复以及无关目标继续入队。[空轮水位](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/worker.js#L305) · [保留条件](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/lib/outbox.js#L312) · [现有容量回归](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/outbox-automation-capacity.test.js#L168)

## 验证与证据边界

| 本次检查 | 结果 |
|---|---|
| Node 24.18.0、Python 3.13.5，本机开发依赖、隔离临时状态 | 89 个 JavaScript 文件语法检查通过。Node 563/563，采集器 Python 73/73。 |
| 本机 HTTPS 合成对端演练 | Python 桥接 8/8、端到端场景 13/13、压力与恢复 6 个场景通过。持续场景生成 800 条、过滤 80 条，模拟接收端核对 720 个预期投递部分，遗漏 0、重复 0。独立强杀场景中，接收端已接受但本地尚未确认的指定部分按预期重复一次。 |
| Chromium | 7/7 套通过，涉及登录与主面板、自动化设置、采集能力、桌面和移动布局、AI 连接测试界面、旧缓存升级，以及真实应用 API 的全链路浏览器演练。外部服务由本机替身提供。 |
| 实时时钟演练 | 300.514 秒，2 个来源，模拟接收端接受 20/20 个预期投递部分，期末 pending 为 0，无遗漏、无重复。记录 20 次 AI 调用和 21 次 Telegram 调用，其中一次为模拟 429。该脚本检查了每条原文，未逐条比对译文。 |
| 固定依赖 | npm 生产依赖审计返回 0 条已知漏洞。PyPI 对 17 个锁定版本均未返回有效公告；本地 pip check 通过。桥接协议 1，固定 twscrape 提交 `725ff165efde87cde63010739c5fe281663a50ed`。16 个上游源码和许可证文件与锁定 SHA-256 一致。 |
| 外部与历史边界 | 本次未主动向真实 X、AI、Telegram 发请求，未量化 F8/F9 的生产延迟。模拟验证覆盖持久化及进程重启；真实网络、供应商响应分布和断电行为有独立边界。项目提供 CI 模板，当前提交没有自动运行的 GitHub 工作流。 |

### 现有测试留下的空白

- 最大摘要用例用一个来源和短正文，共享摘要用例只取少量成员。应把重合来源、较长正文及允许的批量上限组合进同一个用例。[调度测试](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/test/worker-delivery-scheduling.test.js#L365)
- 合成推文生成器每次都创建 legacy 对象。同一份生成器可覆盖许多采集行为，同时绕过 F2 的字段迁移。应当保留两个独立来源的布局夹具。[生成器](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/harness.cjs#L32)
- 压力演练等待清空时循环内检查 pending 和补采，但达到轮数上限只断言 pending。即使留下一个未清理的补采任务，持续场景仍有可能通过。实时演练检查接受数量及原文，逐条译文是否出现在对应 Telegram 说明中需要额外断言。[压力退出条件](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/stress.cjs#L33) · [实时演练](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/soak.cjs#L145)
- 模拟工具初始化期间若证书工具或监听失败，临时目录可能留存。测试总入口等待子进程 exit 就结束日志流，管道仍有尾部输出时可能少记录。前者可用初始化级 finally，后者可等待 close 并完成日志流写入。[创建与关闭](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/harness.cjs#L55) · [测试日志](https://github.com/xxvcc/Tweet-Watcher-v2/blob/0f3e49a03bd17c7ccf408d9cdcd9f68868b02340/scripts/simulation/run.cjs#L14)

修改顺序建议先处理 F1–F3，再处理可能改变实际收件内容的 F4、F5、F11。两项跨来源设计风险涉及故障隔离、迟到搜索和已有确认，需要单独验证其恢复语义。此次审计的仓库交付物为本报告及逐文件清单。
