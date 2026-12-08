# 并发验收 · 同一份作业只创建一次提交

**检查手段与对象**　脚本对真实 HTTPS 提交接口同时发送 20 个请求。同一名学生使用同一幂等键，交替发送两种语义相同的 JSON。测试读取实际 MySQL 计数，并比较每个客户端的回执。[用例 AT-SC06](../backend/internal/integration/assignment_business_test.go)

**通过判据**　20 个请求均返回 202，任务与提交回执一致。`submissions`、`tasks`、`task_outbox` 和 `submission_idempotency` 各只增加一行，重放相同请求也不产生额外记录。

**实测结果**　回执的 `passed_tests` 包含承载该场景的 `TestATRealHTTPAuthorizationInputsAndIdempotency`。另行计量混合负载的 `TestRiskBoundedHTTPSLoad` 也通过，200 并发档在 15 秒内完成 9,124 次请求，错误 0、P95 为 750 毫秒，低于 2,000 毫秒阈值。[原始回执](course/risk-results.json) · [负载用例](../backend/internal/integration/risk_load_test.go) · [分档数据与测量边界](course/load-results.md)

## 复跑

在仓库根目录执行以下命令。需要 Python 3.11+、Docker Compose 和 Buildx。脚本创建隔离的 MySQL 和测试容器，同轮运行三项风险检查，失败时返回非零退出码，结束后清理本轮资源。

```powershell
python scripts/campus.py check
```

复跑回执位置见 `output/risk-verification/latest.json`。下文链接的回执来自 2026 年 12 月 3 日的独立安装验收，运行编号为 `campus-risk-45ef3b53450e`。
