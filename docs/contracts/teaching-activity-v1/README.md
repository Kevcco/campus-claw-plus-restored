# 教学活动只读合同

对应 TA-01/02；仅课堂扩展启用 `GET /api/v1/classroom/activity`。角色、班级和用户取可信会话；所有聚合前按本人布置作业或本人发起索引过滤。未知/重复参数拒绝，学生 403，撤权 404；不接收 user_id/class_id 覆盖。响应 no-store，失败不能作为零统计。

`days` 为 7/30，UTC 半开窗口 `[from,as_of)`，上海时间仅用于展示。作业、提交按创建时间；反馈仅当前存在的发布版本按真实发布时间。没有时间的历史反馈、批阅草稿分列当前数量，不猜测时间、不混入窗口。

调用采用任务创建时间归组：每个已 dispatch 的 grading attempt、非 planned 的 embedding attempt 各一条，重建产生的新尝试分别计数。任务进行中为 running；没有可核验结果的已结束批改为 unknown；个人提供器明确失败为 failed；有效建议/settled 索引为 succeeded。业务完成不代表模型质量正确。结束分母 `succeeded+failed+unknown`，排除 running。

tokens 仅合计业务记录已经留存的已知字段，`missing_usage` 为至少一项未知的尝试数。字段 null 表示未知，不能当 0。没有可信独立调用耗时的历史行 duration_ms=null。费用没有业务范围授权的完整留存，因此不返回费用或读取全局账本。原始 attempt ID、模型参数、学生原文和私人对话不返回。

`counts` 总是整个时间窗口；`total/items` 按 kind/state 过滤并使用同一个事务/来源，分页最多 50。索引行 object_id 为索引任务号，多次调用可对应相同业务对象；页面链接教师资料管理，不暴露内部尝试标记。无新模型调用或发布写入。
