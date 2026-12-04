# 教师复核发布与学生订正本机候选

在隔离的版本 9 数据库安装 07A 和 05 附表后，显式执行 `identity-admin grade-review-install`，以 `server --grade-review` 启动。候选入口沿用 05 的生成网关配置。安装阶段可创建四张附表，运行入口只检查结构。

| 操作 | 行为 |
| --- | --- |
| `GET /api/v1/submissions/{id}/grade` | 同班教师可见评分标准、已有建议、复核及最新发布，学生仅可见本人最新发布。教师初始复核版本为 1 |
| `PUT /api/v1/submissions/{id}/grade` | 作业教师以当前 `expected_version` 保存全部人工分项和理由。每项唯一、分数不超过评分标准，合计由服务端计算 |
| `POST /api/v1/submissions/{id}/grade/publish` | 作业教师发布指定当前复核版本。同一版重复发布返回原快照 |
| `GET /api/v1/submissions/{id}/grade/publications/{version}/mistakes/{criterion}/correction` | 学生本人回看指定发布版本中未满分的分项、评语、原作答及订正。未保存时订正值为 null |
| `PUT` 同一订正路径 | 保存正文，初次期望版本为 0，更新使用当前版本，携带 16–64 字符的 `Idempotency-Key`。同键同正文及期望版本返回原收据，异正文、异版本或陈旧写入返回 409 |

所有写入返回 200 和持久结果。教师改分待下一次显式发布。学生从已发布分项判断哪些未满分并打开订正。订正收据的 `submitted` 只表示保存成功，模型建议与订正都不会改写发布成绩。09 在保存结果未确认时查询该订正路径并保留输入。

[OpenAPI](openapi.json) · [JSON Schema](grade-review.schema.json)
