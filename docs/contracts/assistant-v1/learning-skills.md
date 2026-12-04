# 引导解题和错题讲解

在带有 05、07A、08 附表的独立候选开启 `--grade-review` 或 `--classroom-tools`，两个入口使用同一当前会话认证和生成网关。

| 请求 | 输入与授权 |
| --- | --- |
| `POST /api/v1/conversations/{id}/skills/guided-solving` | 当前班级的本人会话。正文为 `request_key` 和 1–2000 码点的 `question`，资料在服务端按当前班级检索 |
| `POST /api/v1/submissions/{id}/grade/publications/{version}/mistakes/{criterion}/explanation` | 当前学生本人的已发布未满分项。正文只有 `request_key`，服务端从发布版本和封存作业读取原题、原作答和评语 |

请求标识使用 16–64 位字母、数字、下划线或连字符。生成前按当前身份、班级、资源和该标识派生稳定的账本尝试，重复标识不能再次生成。服务端在返回结果前重验身份与权限。客户端不会自动重发生成请求。

响应沿用技能 `kind`、`text`、`citations` 和 `usage`。引导成功是 `hint`，讲解成功是 `explanation`，两者也可请求补充条件或拒绝。讲解不会更新成绩或订正。上游额度及重复尝试使用 HTTP 429，连接失败使用 503，期限到达使用 504。前端独立处理生成失败和订正保存。

模型操作上限 60 秒。只在候选 Nginx 的两个确切路由使用 65 秒代理读限和浏览器请求限。原资料及其它接口保留当前配置。
