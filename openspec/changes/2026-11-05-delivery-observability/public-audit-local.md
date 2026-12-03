# 5.4 公共审计本机合同

在隔离的版本 9 数据库离线安装 `deploy/identity/public-audit-v1.sql`，并以 `/server --public-audit` 启用现有后端的审计模式。启动时检查三张表。普通数据库启动流程继续沿用既有迁移。请求标识由 Go 生成，身份和班级取自已验证会话。审计记录只含公共 Audit 合同的字段，动作与对象由后端闭集登记，不采集 URL 查询串、原文、凭据或会话标识。

课堂候选在工具部署之上追加 `compose.audited-classroom.yaml`，并预装教学附表。此模式额外登记 `assignment.rubric_create`、`grade.read`、`grade.save`、`grade.publish`、`correction.read` 和 `correction.save`。评分、评语与订正文都不进入审计记录。审计写入和教学业务写入共用事务。 [课堂部署合同](../../../docs/contracts/classroom-mcp-v1/README.md)

涉及写入的公开操作在业务事务提交前写入审计；审计写入失败返回 503，事务回滚。已授权读取在发送成功响应前先记审计。如果主审计表不可写，将完整脱敏事件作为运维告警持久保存到独立表，并发出带请求标识的 warning。主表和告警表同时不可写时拒绝返回原数据。最多累计 4096 条待补偿记录，满额时同样拒绝。本机 MySQL 整体不可用时，既有业务认证也会失败。

后台按数据库时间领取待补偿记录，按请求标识唯一写入主表，在同一事务标记告警恢复。失败时保留原始时间和内容，指数退避至最多 60 秒；重启后继续。运维可在 `delivery_audit_alert` 按请求标识查原始告警、重试次数和恢复时间。教师可在审计模式通过 `GET /api/v1/audits` 分页读取本班审计；匿名 401、学生 403。分页参数与作业列表一致，默认第 1 页、每页 20 条，上限 50。响应遵循公共 Page<Audit>，按 audit_id 降序。故障注入、恢复查询和账本核验均使用独立本机项目。

运维人员可用告警日志里的 `request_id` 在隔离数据库执行以下参数化查询。`recovered_at` 为空表示仍待处理，非空表示补偿已提交。教师审计页只显示已写入主审计表的本班记录。

```sql
SELECT q.action, q.result, q.created_at, q.retries, q.retry_at,
       q.recovered_at, a.audit_id
FROM delivery_audit_alert AS q
LEFT JOIN delivery_audit AS a ON a.request_id = q.request_id
WHERE q.request_id = ?;
```
