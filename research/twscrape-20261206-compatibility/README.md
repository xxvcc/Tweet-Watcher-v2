# twscrape 签名与接口兼容评估

评估日期：2026-12-06（北京时间）。项目基线：`ec17a45299dfedc98faa4447fd2dfe122b131e21`，固定上游 `63f61a518e576ea5c132f1156c03dda0520d76c1`。本文记录升级前的候选评估与离线结果；评估当时，开发仓库与部署快照的采集器仍固定在原提交，候选改动仅位于临时隔离副本。

后续进展：同日评估结束后，用户授权实施和本机上线；已在 `0.2.0-beta.3` 修复下述资源复用与错误分类问题并完成认证只读验证、正式切换，见[验证摘要](../../docs/VERIFICATION.md)和[部署记录](../../docs/archive/2026-12-06-signing-upgrade.md)。下文和 `evidence.json` 保留评估阶段的原始结论，复现探针仍要求旧基线，不能用它判断当前实现未修复。

## 结论

建议将 [`725ff165efde87cde63010739c5fe281663a50ed`](https://github.com/vladkens/twscrape/commit/725ff165efde87cde63010739c5fe281663a50ed) 作为升级候选：它是正式版 **v0.21.1 加一个签名脚本 URL 修复**，包含本项目需要的签名定位和接口 ID 更新。候选已通过现有回归和专项离线检查。正式升级时应同时处理签名搜索的重复下载和终止错误分类，再做认证只读验证。

本次比较的 main 为 `1a9ef721e246529b9cbec108463ef07d5d986211`；它对本项目使用的接口常量及签名实现没有额外改动。因此目前没有为了这些能力继续引入后续账号管理、批量用户查询和模型功能的必要。

| 候选 | 包声明版本 | 与当前固定提交的距离 | 判断 |
|---|---|---|---|
| `840a4759`，v0.21.1 | 0.21.1 | 15 个提交 | 有哈希脚本定位修复，缺少后续 `~` URL 修复 |
| `725ff165` | 0.21.1 | 16 个提交 | 推荐的完整上游快照候选 |
| `1a9ef721`，研究时的 main | 0.21.1 | 21 个提交 | 本次签名/既有接口没有额外收益 |

## 签名兼容性与需要处理的问题

项目在 [bridge.py](../../collector/bridge.py#L367) 中读取认证 bootstrap 页面，用上游 `load_keys` 找到签名资源，再通过本项目的 `SafeTransport` 下载。上游新增的是资源定位流程；本项目继续使用自身的域名、凭据、重定向和预算控制。

专项探针使用实际 Bridge / SafeTransport 和内存 HTTP 替身，全部凭据、HTML、JavaScript 和 SVG 均为合成内容。

| 合成场景 | 原固定版 | v0.21.1 | 推荐候选 |
|---|---|---|---|
| 传统 `sign.o-*.js` 引用 | 成功 | 成功 | 成功 |
| 入口 → 静态 import → 哈希命名的动态签名 chunk | `SIGNING_FAILED` | 成功 | 成功 |
| responsive-web 资源 URL 含 `~` | `SIGNING_FAILED` | `SIGNING_FAILED` | 成功 |
| logged-out 页面 | `AUTH_REQUIRED` | `AUTH_REQUIRED` | `AUTH_REQUIRED` |

哈希资源修复来自 [4befa50b / #380](https://github.com/vladkens/twscrape/commit/4befa50ba8fc66091f0a939af69b3f1ac88f7d86)；URL 修复来自 [725ff165 / #386](https://github.com/vladkens/twscrape/commit/725ff165efde87cde63010739c5fe281663a50ed)。本项目 [URL 校验](../../collector/bridge.py#L148) 已允许合法资源路径中的 `~`，无需扩大主机或路径权限。

### 1. 新遍历会重复下载资源，影响请求预算和初始化耗时

候选 [xclid.py:325](https://github.com/vladkens/twscrape/blob/725ff165efde87cde63010739c5fe281663a50ed/twscrape/xclid.py#L325) 的动态候选没有跨层去重；[parse_anim_idx](https://github.com/vladkens/twscrape/blob/725ff165efde87cde63010739c5fe281663a50ed/twscrape/xclid.py#L357) 找到签名资源后还会再读一次。`MAX_IMPORTED_ASSETS=32` 不能解释为整个 bootstrap 最多下载 32 个资源。

复现结果：三个搜索层引用同一批 32 个无效动态候选时，总共发起 **100 次 GET、36 个唯一 URL**（含 bootstrap）；更复杂的合成图触及本项目 **128 次 GET** 上限后停止。简单的哈希成功样本也会下载同一签名 chunk 两次。这里的请求由内存替身记录，不是向 X 发出的请求。

影响是重复消耗预算、可能在真正 GraphQL 请求前失败；没有突破硬上限。建议在本项目签名适配层增加**仅本次 bootstrap 使用、有字节容量限制的资源缓存及并发去重**，同时保留资源内容参与不同识别步骤的能力。不能简单跳过所有已见 URL，因为预加载资源也可能是签名 chunk。保留现有 128 GET、64 MiB、60 秒 bootstrap 和 4 并发限制，不靠放宽预算掩盖重复请求。

### 2. 搜索内部会吞掉结构化终止错误

候选 [fetch:289](https://github.com/vladkens/twscrape/blob/725ff165efde87cde63010739c5fe281663a50ed/twscrape/xclid.py#L289) 捕获所有 `Exception`，可能将本项目的 `REQUEST_BUDGET`、`URL_BLOCKED`、`REDIRECT_BLOCKED` 转成普通资源失败，最终由 [Bridge.signing](../../collector/bridge.py#L383) 返回 `SIGNING_FAILED`。探针复现了这三条路径。旧版搜索也存在预算误分类；新遍历扩大了可能遇到它的路径，不能把整个问题说成此次上游新引入。

现有控制仍阻止了外域请求和重定向，也在 128 次 GET 处停下。需要改进的是中止行为和用户可见原因：建议签名适配层记录结构化终止原因、阻止其后的新传输，并在签名调用返回或抛错后优先透传这些安全错误码。不能把每个普通资源 404 都设为全局终止错误，也不能把含 URL、响应或凭据的上游异常原文传给 Node。

## GraphQL 接口兼容

8 个桥接查询入口使用 7 个唯一 GraphQL 操作，`detail` 和 `thread` 共用 `TweetDetail`。6 个 query ID 更新，账号名称查询不变：

| 操作 | 原 query ID | 候选 query ID |
|---|---|---|
| UserByScreenName | `AMIBMjtxEEATh4z8V9GtRg` | `AMIBMjtxEEATh4z8V9GtRg` |
| UserTweets | `OdBLACRZ0-9NikpJotaT7g` | `D6z-FJI2pKuwEeYYxVIGbg` |
| UserTweetsAndReplies | `M9Tz6NGTHeRzqHOPdj9I7g` | `FmuxExUC21Xn_C2NwtX5sQ` |
| ListLatestTweetsTimeline | `ehRkABUpCTxibm7ENdAdxA` | `UMc_lPEeKz_WiKSY8ZT7yw` |
| SearchTimeline | `BYppgupFFS2yqVmmRNjlsw` | `vLHjqbDv7TPFMBkIIO1nOA` |
| TweetDetail | `wjV7NuWEsHgTBFfW3zYKzQ` | `dQDdKtt882nl-Km98FJGSQ` |
| ListMembers | `0wtU2gcqP_fxNuxsdOGPtg` | `vgA6FHTOKJQ1rJ7iiHc0xw` |

三个新候选在这些 ID 上一致；39 个 `GQL_FEATURES`、6 个 `ARTICLE_FIELD_TOGGLES` 以及 7 个相关上游 raw 方法的 AST 与原固定版相同。实际捕获旧版和候选 Bridge 的 8 入口请求后，完整参数也一致；字符串 ID、禁止推广内容、Latest 搜索、详情不发送 count、文章 toggles 均保留。

签名使用完整的新 URL path，和实际请求匹配。限流和会话冷却按操作名而非 query ID 记账，操作名不变，未发现由此需要状态迁移的地方。完整 `data + errors` 继续交给 Node 留存证据并严格判断；上游模型解析器、自动 feature 开启、账号池和分页重试均不进入本项目请求流程。

7 份候选上游公开响应的 SHA-256 与其 `tests/mocked-data/__meta.json` 一致，经 Python 同规则 ID 字符串化后交给现有 Node 解析器，全部通过：账号查询、21 条账号帖子、23 条回复、99 条 List 帖子、20 条搜索结果、37 条详情记录及 20 位 List 成员。非终点页保留游标；详情样本未被赋予采集覆盖边界。这些是上游历史样本，不能证明当前 X 接口实际接受新 ID 或分页完整性。

## 升级改动范围

1. 将 `collector/vendor/twscrape/` 对应文件整体固定到 `725ff165…`，保留原样上游源码和 MIT 许可证。本次 16 个锁定文件中 9 个内容变化，7 个不变；不混用不同提交的 `api.py` 和 `xclid.py` 冒充同一固定快照。
2. 同步更新 `collector/source-lock.json` 的提交、包声明版本和全部源码哈希；更新 `collector/bridge.py` 的 `SOURCE_COMMIT` / `VERSION`，以及 `lib/twscrape.js` 的 `SOURCE_COMMIT`。只改 Python 会使 Node 的采集器检测拒绝新提交。
3. 在本项目签名适配层处理上面的缓存/去重与终止错误，增加对应回归。保持单页协议、ID 字符串化、原始证据落盘、覆盖判定、outbox 和调度契约。
4. 更新采集器指南、开发指南及验证记录，区分实际实现、离线通过和认证验证。依赖安装仍遵循版本及 wheel 哈希锁定；本次使用的 17 个开发环境依赖版本均匹配现有锁文件，`pip check` 通过，新上游的强制 curl-cffi 导入在当前固定依赖下可用。这里没有开展全量依赖安全审计。

## 已运行的验证

下列完整项目回归运行于隔离候选副本：仅替换上游锁定源码及三处提交/版本元数据，尚未实现建议的缓存和错误处理修正。Node 依赖通过 `npm ci --ignore-scripts` 安装；Python 复用开发环境 `.venv`，没有复制生产依赖或状态。

| 验证 | 结果 |
|---|---|
| JS 语法检查 | 71 个文件通过 |
| `npm test` | 440/440 通过 |
| Python collector 回归，含本机 TLS 原生传输 | 51/51 通过 |
| `scripts/simulation/test_bridge.py -v` | 8/8 通过；本机 TLS、真实签名计算、协议和代理路径 |
| Python `--version` 与实际 Node `detectTwscrape()` | 新提交检测通过 |
| 签名专项合成探针 | 旧版失败/新版成功、重复下载、预算与错误分类均复现 |
| 8 入口请求契约与 7 份公开响应解析 | 全部通过 |

检查和结果摘要保存在 [evidence.json](evidence.json)。[签名探针](signing-probe.py)、[公开源码准备脚本](prepare-signing-sources.py)、[请求契约探针](request-probe.py) 与[响应解析探针](response-probe.cjs) 用于复现，不加入生产入口。

## 尚需完成的验收

在正式升级实现完成后，先回归签名资源缓存、并发取消、字节/请求/时间预算以及错误码透传，再按任务授权做认证只读采集：账号查询、帖子、回复、搜索、详情，以及有可用 List 时的时间线/成员。核对整页证据、身份、游标和覆盖，不以 HTTP 200 代替成功。

本次没有访问 X、AI 或 Telegram，没有读取生产凭据/原始响应，没有修改运行代码或部署、重启服务。没有据此断言旧接口已失效，也没有测得真实 X 请求量或延迟改善。鉴于未改变 UI，本次没有开展浏览器验证；完整自然新增推文到 Telegram 的验收仍属独立范围。

## 复现专项探针

在项目基线 `ec17a452…` 的开发副本中，先准备两个固定的公开签名源文件；下载过程仅访问 GitHub。随后探针只使用合成内存传输：

```sh
assessment_dir=$(mktemp -d /tmp/twv2-signing-assessment.XXXXXX)
python3 research/twscrape-20261206-compatibility/prepare-signing-sources.py --destination "$assessment_dir"
.venv/bin/python research/twscrape-20261206-compatibility/signing-probe.py --repo "$PWD" --sources "$assessment_dir" --output "$assessment_dir/results.json"
```

完整候选回归的准备步骤：用 `git archive ec17a452…` 导出不含依赖和运行状态的源码副本；从固定提交 `725ff165…` 取得上游源码，按上述范围更新 vendor、哈希及提交元数据；安装或引用开发依赖后执行表中的命令。研究时的候选副本路径和日志位置记录在 `evidence.json`，临时目录不保证长期保留。

请求探针接受桥接脚本路径，分别在旧版与候选的独立 Python 进程运行并比较输出中的 `params`。响应探针接受项目根目录及包含 `normalized_raw_*.json` 的目录；公开样本应先核对上游 SHA-256，再按 `bridge.preserve_ids` 规则转换，不能先用 JS 解析未经转换的大整数。公开样本文件名和哈希记录在 `evidence.json`，未把原始响应复制进仓库。
