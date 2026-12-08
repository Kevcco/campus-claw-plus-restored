# 权限验收 · 私有作业提交按班级和本人隔离

**检查手段与对象**　脚本使用学生本人、本班教师、同班另一名学生、外班学生与外班教师的会话，读取同一份私有提交和对应任务，再核对列表与取消操作。[用例 AT-SC03](../backend/internal/integration/assignment_business_test.go)

**通过判据**　本人和本班授权教师读取返回 200。其余三类账号读取均返回 404，将随机请求编号归一后，响应体与访问缺失资源一致。同班其他学生的提交列表为空，教师尝试调用学生专属取消操作返回 403。

**实测结果**　上述状态码、错误体和列表断言均通过，回执的 `passed_tests` 包含承载该场景的 `TestATRealHTTPAuthorizationInputsAndIdempotency`，整轮退出码为 0。[原始回执](course/risk-results.json)

## 复跑

在仓库根目录执行以下命令。需要 Python 3.11+、Docker Compose 和 Buildx。脚本创建隔离的 MySQL 和测试容器，同轮运行三项风险检查，失败时返回非零退出码，结束后清理本轮资源。

```powershell
python scripts/campus.py check
```

复跑回执位置见 `output/risk-verification/latest.json`。下文链接的回执来自 2026 年 12 月 3 日的独立安装验收，运行编号为 `campus-risk-45ef3b53450e`。
