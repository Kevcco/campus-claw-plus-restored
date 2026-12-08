# 班级学科目录

接口沿用学习工作区 Bearer 鉴权。班级和角色由服务端会话决定。

| 方法 | 路径 | 参数及结果 |
| --- | --- | --- |
| GET | `/api/v1/learning-workspace/subjects/{materials,assignments}` | 无参数时返回 `{groups:[{subject,total}]}`，只统计当前用户可读条目 |
| GET | 同上 | 同时传入 `subject` 和 `page`，返回 `{items,total,page,page_size}`，每页 20 条，空学科值表示待归类 |
| PUT | `/api/v1/learning-workspace/subjects/materials/{text,document}/{id}` | 教师传入 `{previous,subject}`，成功返回 `{subject}`。空学科值清除标注 |

分组条目含资源类型 `kind`、标识 `id`、`title`、`subject`、`created_at`。资料条目另含 `format`、`status`，作业条目另含 `description`、`deadline`。ID 使用十进制字符串，时间为 UTC 毫秒。排序按创建时间、资源 ID 降序，同键按资源类型排序。

学科名称与现有作业标签共享校验，最多 40 个码点，空字符串保留给待归类。重复参数、未知参数、非法学科和非法页码返回 400。学生写入返回 403，外班和不存在的资源返回 404。已被其他请求改变的学科返回 409，相同目标值可安全复读。原资料检索、作业列表与详情接口继续按既有契约响应。
