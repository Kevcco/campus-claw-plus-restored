# 自动批改本机候选

页面与 API 普通入口沿用版本 9。显式对隔离库先执行 `identity-admin assistant-install` 和 `identity-admin assignment-grading-install`，再以相同生成网关配置启动 `server --assignment-grading`。启动检查两张批改附表，运行时没有 DDL 或替身配置。

`POST /api/v1/assignments/{id}/rubric` 仅在该候选入口提供。教师只能为自己在当前班级创建的作业及其当前版本创建一次评分标准。请求体见 [RubricInput](rubric.schema.json)。分项 ID 唯一，满分单位是百分之一分，合计需大于零且不超过 100000。服务端单独核验公共 ID 上限、当前版本与满分合计。成功返回 201 和 `assignment_version`、`rubric_version`。未认证 401，学生或同班其他教师 403，跨班及不存在 404，旧版本或已有评分标准 409，非法请求 400，依赖不可用 503。

新提交在同一事务关联当时的评分标准和独立的模型调用标识。提交版本为不可变的 1。无标准的旧任务照常可查，进度保持 pending。提交超出 07B 生成上限时，任务记录失败且不截断提交或发送部分正文。

`GET /api/v1/assignments/{id}/rubric` 返回当前作业版本的持久标准，仅作业创建教师可读。响应为 `assignment_version`、`rubric_version` 和 `criteria`：未设置时 `rubric_version=0,criteria=[]`；已设置时版本为 1，分项结构、分值单位与原创建合同一致。匿名 401、学生和同班其他教师 403、跨班及不存在 404；查询参数非法 400，依赖失败不伪装为空标准。沿用原认证、事务成员资格复查、公共审计及请求时限。读取不会改变标准，也不会追溯更新旧提交。

Worker 领取后按所有者、执行代次、租约和当前班级检查，再持久标记有可能发送的调用。同一逻辑任务的标记随备份恢复。失权、事务失败或安全检查失败仍然由原有任务完成事务控制。若已经记录可能发送，恢复任务只能进入有限的失败流程，避免第二次付费。成功时回执校验公共 [GradeResult](../schemas/GradeResult.schema.json) 及评分标准，建议与任务和事件一起提交给教师复核。

## 后续扩展：修改评分标准

上述 POST 仍只创建第 1 版；GET 现返回最新版本（正安全整数），无标准仍为 0。新增 `PUT /api/v1/assignments/{id}/rubric`，请求字段为 assignment_version、expected_rubric_version、criteria。后两者分别指定页面读到的旧版和新的完整评分项，分项验证保持原规则。仅作业创建教师可写；过时版本或作业版本冲突 409，非法请求 400，学生/同班其他教师 403、跨班 404。成功返回 200 和完整新版 RubricView，版本加 1。写入不覆盖历史版本；结果未确认时先 GET 核对，不自动重复 PUT。

提交与修改都锁定作业记录，新提交只绑定当时最新一个版本；worker、建议校验及人工复核使用该提交绑定的版本。已发布成绩、订正和旧提交不变，未绑定批改任务的历史提交保持第 1 版兼容读取，不自动重新批改。

原 assignment_grading.sql 不修改。新增 assignment_rubric_revisions.sql 将仅版本 1 约束原子替换为 1…9007199254740991；assistant-grading 安装流程识别精确旧约束，重复安装无新增改动，启动要求精确新约束。部署时停止当前课堂后端、留存私有一致备份，显式执行 assignment-grading-install，再启动同候选后端。不能将旧后端接入已有多版本的库；恢复需用匹配版本的备份及制品。基础 schema 9 保持。
