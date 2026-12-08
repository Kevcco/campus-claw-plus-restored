# 高风险三查：可复跑的断言

## 共同环境与命令

仓库根目录执行：

```powershell
python scripts/campus.py check
```

`scripts/campus.py check`（或 `npm run verify:risk`）调用 `scripts/verify_risk.py`，自动执行容量检查、保护逻辑自检、独立MySQL/TLS准备、已有越权/事务用例和分档压测，最后清理本轮资源。任一检查失败返回非零；无需预先手动执行另一个启动命令。前提是 Python 3.11+ 与 Docker Compose/Buildx；测试 MySQL 从公开源码构建，Go 镜像按固定摘要获取，不依赖原课堂。

测试执行的是带 `integration` 标签编译的真实业务用例；普通 `go test ./...` 不能代替。`npm run verify:identity` 仍保留，用于更广的历史版本和恢复检查，但这次三风险入口不再先执行整套历史恢复。

## 持续负载

新增 `backend/internal/integration/risk_load_test.go` 的 `TestRiskBoundedHTTPSLoad`，按25、50、100、200并发逐档执行，每档预热2秒、计量15秒，包含正常读取、跨班拒绝及幂等重放，另对首次提交做同步竞争。每档同时检查内容、错误数、延迟和四表计数。完整数字与内存上限见 [load-results.md](load-results.md)。

## 三份独立验收记录

| 风险 | 核查问题 | 验收记录 |
| --- | --- | --- |
| 并发 | 同键并发重放能否只生成一份提交及任务？ | [同键并发与分档负载](../risk-concurrency.md) |
| 事务 | 在四个写入点中断后，能否完整回滚并以原键重试？ | [写入故障与回滚](../risk-transaction.md) |
| 权限 | 同班他人和外班师生能否通过私有资源或列表看到提交？ | [角色与资源范围](../risk-authz.md) |

## 真实结果与证据范围

2026-12-03统一命令实际执行通过；最新 [risk-results.json](risk-results.json) 保存四个已完成测试名称、各档指标、源码摘要、内存采样、镜像ID、退出码及清理结果。旧身份套件的通过摘要另存 [risk-results-identity-20261203.json](risk-results-identity-20261203.json)，没有删除或改称本次压测。

每次运行保存到 `output/risk-verification/campus-risk-<随机标识>/results.json`，最近一次位置在 `output/risk-verification/latest.json`。部分失败和已完成档位同样保留；私有配置、证书和临时可执行文件在清理时删除，公开交付使用已整理的结果文件。
