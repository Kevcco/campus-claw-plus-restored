# AI 生成代码七类核查清单

命令在仓库根目录执行。Windows PowerShell 如拦截 `npm.ps1`，改用 `npm.cmd`；`node` 命令不变。`npm run verify:risk` 已内置容量检查、两个容器的硬限额和运行中停止保护，三类风险检查不需要手动另起环境。其他重型验证仍应先检查容量、串行执行。

| 类别 | 要回答的问题 | 实际文件 / 判据 | 检查手段与命令 | 可查证据 |
| --- | --- | --- | --- | --- |
| 接口入口 | 未知字段、非法版本、重复参数及不允许的方法是否明确拒绝？错误码是否一致？ | `backend/internal/integration/assignment_business_test.go`：AT-SC02/03/04；400、403、404 与允许请求分开断言 | 脚本：`npm run verify:risk` | 本次三风险命令通过，见 `risk-checks.md` 和 `risk-results.json` |
| 业务逻辑 | 重复提交是否返回原任务？教师发布是否是学生成绩来源？记忆是否来自本人？ | `backend/internal/assignments/assignments.go`、`backend/internal/httpserver/agent_workspace_mysql_test.go`；状态、权限、版本与 OpenSpec 场景逐项比较 | AI 自审对照规约；脚本：`npm run verify:risk`、`node scripts/verify-assistant-local.mjs` | `reports/changes/user-journeys-20261130/README.md` 与本轮 SQL 验证 |
| 数据库 | 多表写入是否同事务？每个中断点能否回滚？旧版本数据能否独立恢复？ | `backend/internal/mysqlstore/assignments.go`、`backend/internal/integration/assignment_business_test.go`；四点失败后计数不变；恢复比较实际数据 | 脚本：`npm run verify:risk`；不以普通单测替代真实 MySQL | `reports/changes/retire-optional-workspaces-20261202/gate-v5.json` |
| 公共函数 | 空值、长度上限、非法编码和文件边界是否正确处理？ | `backend/internal/strictjson/`、`document-parser/test_visual_pages_process.py`；截断/拼接拒绝、合法尾部兼容且原件不变 | 脚本：`npm run check:backend`、`npm run check:document-parser`，原生视觉专项按对应历史记录复跑 | `reports/changes/visual-phone-repair-20261128/README.md`；原生图像测试不以解析器基础命令代替 |
| 错误处理 | 超时会不会留下部分写入？模型失败会不会改用别人的密钥？无 usage 会不会被当成免费？ | `backend/internal/assistant/personal_gateway.go`、`model-service/budget.py`、`backend/internal/integration/assignment_business_test.go`；失败不回退、未知费用占用保留、事务回滚 | 脚本：`node scripts/verify-assistant-local.mjs`、`npm run check:model-budget`、`npm run verify:identity` | `reports/changes/personal-models-20261201/README.md`；本轮账本前后相同 |
| 安全 | 他人和外班数据是否隔离？公开文件含不含密钥？当前制品是否存在高危/严重漏洞？ | `backend/internal/httpserver/personal_models_mysql_test.go`、`scripts/check-public-secrets.mjs`；私有资源 404；扫描非零阻断 | 脚本：`npm run audit`、`npm run secret-scan`、`npm run verify`；账号专项同上 | 本轮 `gate-v2.json` 保留失败，`gate-v5.json` 和 `images.json` 记录修复通过 |
| 性能 | 并发增加时吞吐、尾延迟、错误和内存怎样变化？ | `backend/internal/integration/risk_load_test.go`：25/50/100/200并发、每档15秒；错误0、p95≤2000ms、p99≤5000ms，四表计数不变 | 脚本：`npm run verify:risk`；编排 `scripts/verify_risk.py`，容量准入与内存停止均内置 | 本次 [load-results.md](load-results.md)、[risk-results.json](risk-results.json)；旧6路负载和RAG结果继续保留在原报告，不拼接 |

清单不宣称七类所有可能问题已被穷尽。AI 自审负责提出可验证的问题，脚本负责执行已确定的断言；人确认的是需求意图，不代签未执行的测试。每个新增业务场景应落到相应 OpenSpec 场景和测试，失败不得通过删断言或延长业务时限变成成功。
