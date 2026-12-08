# 事务验收 · 提交失败后四张表同时回滚

**检查手段与对象**　脚本在作业提交事务的第 1、2、3、4 个写入点分别注入错误。每次通过真实 HTTP 提交，取四张业务表计数并与该次故障前的快照比较，撤除故障后沿原路径重试。[用例 TestATBusinessWritePointRollbackAndControlledDeadline](../backend/internal/integration/assignment_business_test.go)

**通过判据**　四次故障均返回 503，`submissions`、`tasks`、`task_outbox` 和 `submission_idempotency` 计数保持原值。撤除故障后，相同学生可使用同一幂等键成功提交。

**实测结果**　四个写入点均满足回滚和重试断言。回执的 `passed_tests` 列出该用例，整轮退出码为 0。同一用例还覆盖截止时刻冲突和受控数据库超时后的计数检查。[原始回执](course/risk-results.json)

## 复跑

在仓库根目录执行以下命令。需要 Python 3.11+、Docker Compose 和 Buildx。脚本创建隔离的 MySQL 和测试容器，同轮运行三项风险检查，失败时返回非零退出码，结束后清理本轮资源。

```powershell
python scripts/campus.py check
```

复跑回执位置见 `output/risk-verification/latest.json`。下文链接的回执来自 2026 年 12 月 3 日的独立安装验收，运行编号为 `campus-risk-45ef3b53450e`。
