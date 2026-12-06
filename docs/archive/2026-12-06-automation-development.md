# 2026-12-06 自动化功能开发与验证

用户授权将路线图中的功能开发到 `/www/tweet-watcher-v2`。开发版本为 `0.3.0-beta.1`，本轮没有部署正式服务，没有修改生产状态或调用真实 X、Telegram、AI。此前签名升级留下的工作区变更完整保留；本轮没有推送、标签或 GitHub Release。

实现包括消息中心及持久历史、恢复/跳过、异常与恢复通知/取消、离线规则预演、来源分组、多目标/话题、安静时段、定时资讯摘要、AI 摘要、术语表与持久用量计价。功能入口、默认值及限制见 [AUTOMATION.md](../AUTOMATION.md)。

队列版本 3 在一个原子文件中保存检查点、原文、每目标确认、摘要成员与完成历史。新捕获和新计划预留 64 KiB，避免并行采集挤占确认空间；同目标跨来源共享确认，独立目标分别按序发送。删除来源时，若其他来源仍依赖其冻结摘要成员，会保留依赖直到摘要完成。旧版 1/2 队列继续按原计划发送；旧方法不会改变路由到不同目标的同 ID 消息。

历史采用条数、期限与字节三重上限，只保存正文预览；完整待发内容不因历史过期删除。提醒与用量使用私有原子状态文件，不保存提示正文、API Key、Bot Token 或原始故障响应。提醒的每个故障按顺序投递，恢复通知不会越过仍在重试的故障通知。

## 本轮结果

| 检查 | 结果 |
|---|---|
| 安装 | `npm ci --ignore-scripts` 成功，锁文件依赖审计 0 项发现 |
| JS 语法 | 86 个文件通过 |
| Node 回归 | 496/496 通过 |
| Python 回归 | 72/72 通过 |
| 新界面隔离浏览器 | 真实开发后端，1440/390/320，6 张截图，0 外部请求 |
| 暖缓存升级浏览器 | 复现旧缓存并由内容哈希修复，4 个缓存响应，0 客户端错误、0 修改、0 外部请求 |

本轮回归包含故障注入、实际本机 HTTP API、队列重载及模拟传输；它们不等于真实 Telegram 或 AI 验收。队列容量、共享摘要删除、完成标记校验、历史清理及提醒顺序中发现的边界均修复并加入回归。

临时安全证据：`/tmp/feature-final-suite.log`、`/tmp/feature-final-syntax.log`、`/tmp/feature-python-tests.log`；浏览器报告/截图在 `/tmp/tw-automation-browser-artifacts-dQQEyw`，缓存验证日志 `/tmp/tw-automation-cache-run.log`。临时文件可能后续被系统清理；可用下面命令复现。

## 复现

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:collector
node scripts/browser-automation-smoke.cjs
ASSET_CACHE_PREVIOUS_RELEASE=/path/to/previous/source node scripts/asset-cache-browser-smoke.cjs
```

浏览器脚本需要 Playwright Chromium。本机本轮使用仓库外固定 `playwright-core@1.61.1` 驱动、已缓存 Chromium，并把缺失浏览器运行库解压在 `/tmp`，没有安装宿主机软件包；可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 和 `LD_LIBRARY_PATH` 指定各自环境。缓存脚本只读取旧快照的公开静态源码，状态均为合成数据。

正式服务仍为 `0.2.0-beta.3`，来源快照见 [SESSION_HANDOFF.md](../SESSION_HANDOFF.md)。版本 3 状态不能直接回退给旧读取器；若后续部署，应单独核验目标权限、新状态与最新投递确认。真实多目标/话题、真实 AI 效果和长期运行仍待对应验收。
