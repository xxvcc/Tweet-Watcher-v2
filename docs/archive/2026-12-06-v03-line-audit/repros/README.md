# 审计复现附件

这些脚本用于重现 2026-12-06 对开发版 `0.3.0-beta.1` 审计时观察到的行为，不修改运行源码。仓库根目录由脚本位置计算，需保留当前目录层级。审计基线见上级 `evidence/source-manifest.json`；修复后的版本可能产生不同结果。

| 脚本 | 复现内容 | 隔离方式 |
| --- | --- | --- |
| `delivery-ledger-expiry.cjs` | 过期去重记录占满容量后新消息入队失败 | 合成内存 store |
| `delivery-enrichment-latency.cjs` | 开启内容补充时已冻结发送计划仍等待另一个来源采集 | 内存 store；采集与 Telegram 替代模块 |
| `delivery-quiet-boundary.cjs` | 分段消息跨入安静时段后继续发送 | 合成时钟、内存 store、替代发送模块 |
| `delivery-candidate-removal.cjs` | 写入可见但同步失败后，来源删除漏掉待发送消息确认 | 合成写入故障、内存 store、实际配置处理函数和 worker |
| `collector-parser-repro.cjs` | 非法正文进入队列、空文章块引发解析异常 | 合成 GraphQL、内存 store，仅调用格式化函数 |
| `api-preview-stale.cjs` | 编辑筛选条件后旧预演响应仍显示为当前规则结论 | 实际隔离开发后端、临时状态、Chromium、浏览器请求限制 |

前五个脚本不发送网络请求。浏览器脚本只连接它新建的回环实例，进程运行在 `development` 模式，采集、Telegram 和 AI 请求被禁用；不使用生产配置、账号数据库或真实凭据。它会创建、使用并清除临时运行数据。

在已安装项目依赖的仓库中，可单独运行任一脚本，例如：

```sh
node docs/archive/2026-12-06-v03-line-audit/repros/delivery-ledger-expiry.cjs
```

脚本输出 JSON，描述复现时观察到的状态；退出码为 0 表示脚本正常完成，不表示所报告缺陷已经修复。原始审计证据保存在 `../evidence/`，重跑时不要覆盖它。

浏览器脚本另需 Playwright Core 和与其匹配的 Chromium，可通过下面的环境变量指定现有安装路径：

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core \
CHROMIUM_PATH=/absolute/path/to/chromium \
node docs/archive/2026-12-06-v03-line-audit/repros/api-preview-stale.cjs
```

如 Chromium 使用自备动态库，可通过 `LD_LIBRARY_PATH` 指向对应目录。默认结果写入新临时目录；也可设置 `AUDIT_RESULT_PATH` 指向新文件。结果以独占创建方式写入，已有文件会导致运行失败，避免覆盖原始证据。所有证据均为合成验证，不构成真实 X、Telegram 或 AI 服务可用性的证明。
