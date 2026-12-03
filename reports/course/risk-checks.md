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

## 并发

文件：`backend/internal/integration/assignment_business_test.go`，`AT-SC06-concurrent-same-key-and-canonical-json`。

同时发起 20 个请求，使用同一幂等键，并覆盖语义相同而表示不同的 JSON。断言每个请求均为 HTTP 202，返回的任务/提交回执一致；由 `atCounts` 计数的 `submissions`、`tasks`、`task_outbox`、`submission_idempotency` 四张表各增加一行。再次重放回执和数据保持不变。因此“20 次请求成功”必须连同“一份业务写入”一起判断，不能只看没有报错。

## 事务

同文件 `TestATBusinessWritePointRollbackAndControlledDeadline`，逐个在第 1–4 个写入点制造错误，断言 HTTP 503，所有被计数表回到原计数；移除故障后使用同一幂等键可以成功。另有截止时间冲突与受控数据库超时反例。此处验证的是多表提交原子性，不声称覆盖所有可能的操作系统掉电情况。

## 权限

同文件 `AT-SC03-resource-chain-and-own-only-pages`：本人学生、授权教师可以读取；同班其他学生、外班学生与外班教师访问相同提交/任务均为 404。将随机 `request_id` 归一后，比较越权与不存在资源的错误体，要求一致，避免泄漏资源是否存在。同班其他学生的列表总数为 0；教师操作学生专属取消接口返回 403。这里的 403 是角色操作拒绝，私有资源不可见使用 404，两者不能混写成所有拒绝都返回同一码。

## 真实结果与证据范围

2026-12-03统一命令实际执行通过；最新 [risk-results.json](risk-results.json) 保存四个已完成测试名称、各档指标、源码摘要、内存采样、镜像ID、退出码及清理结果。旧身份套件的通过摘要另存 [risk-results-identity-20261203.json](risk-results-identity-20261203.json)，没有删除或改称本次压测。

每次运行保存到 `output/risk-verification/campus-risk-<随机标识>/results.json`，最近一次位置在 `output/risk-verification/latest.json`。部分失败和已完成档位同样保留；私有配置、证书和临时可执行文件在清理时删除，公开交付使用已整理的结果文件。
