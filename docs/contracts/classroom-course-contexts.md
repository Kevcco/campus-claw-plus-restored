# 课程与上下文合同（CC-01 / CC-02）

可信当前班级仍是权限边界。课程和章节共用持久节点 ID，根为课程、下一层为章节；不允许再嵌套，也不通过重命名改变归属。教师可维护当前任教班级，学生只读组织结构；本人预设对师生均开放，其他账号不可读写。

所有接口在 `/api/v1/learning-workspace/courses`，返回 200，错误沿用身份接口的 400/401/403/404/409/503。列表最多20项，`before` 为最后持久 ID；未传时从最新开始。写接口不接受查询参数或客户端班级/用户权威字段。

| 路径 | 方法和内容 |
| --- | --- |
| `nodes` | GET 列表；POST `{name,parent_id,expected_version:0}` 新建 |
| `nodes/:id` | PUT 原 `parent_id`、新名称与当前 `expected_version` |
| `nodes/:id/delete` | POST 当前版本，软删除节点及直属章节，解除归类；保留业务内容 |
| `content/:kind/:node` | GET 类型为 material/document/assignment；node 为持久 ID、all 或 unclassified，筛选在分页前执行 |
| `links/:kind/:id` | GET 当前归类；PUT `{node_id,expected_version}`，空节点表示未分类，首次版本为0 |
| `presets` | GET 本人预设；POST `{name,node_id,sources,skill_ids,expected_version:0}` |
| `presets/:id` | PUT 同结构和当前版本 |
| `presets/:id/delete` | POST 当前版本；保留旧回答和引用 |

预设二选一：课程/章节，或1—32份显式资料引用 `{kind,id}`。最多3个已装备的导入技能 ID，沿用现有技能版本和权限；不保存密钥副本。节点删除后留下失效 ID，不转换成“全部”。来源未就绪、撤回、越权或版本冲突应明确拒绝。

个人会话发送可附 `context:{id,version}`。服务端在检索前解析本人预设；材料和文档候选 SQL 先施加范围，再匹配关键词和取上限。空候选不扩大范围。默认未选择时保持旧路径；选中预设时不把其他范围的旧对话内容作为新资料依据，本人显式上传的会话附件继续可用。范围检索沿用关键词方式，不改变既有资料页混合检索、4096维索引及个人向量兼容检查，不因归类或切换预设调用嵌入。

文档及已发布OCR片段使用 `course_document` 证据，保存文档 ID、标题/正文/版本摘要、字符范围和当时原文。读回重新校验当前授权和原版本；撤回或变化时隐藏原文并标记不可用，不能拿新内容冒充旧引用。课程改名或删除不会改写原内容或已保存引用。

三张增量表为组织节点、归类和本人预设（`classroom_course_nodes`、`classroom_course_links`、`assistant_context_presets`）；原材料/文档/作业 ID、成绩、设置、会话不重写。安装可重复，独立恢复逐字段比较。后续新增表必须更新本合同及恢复清单。

可跨会话复用的私人笔记由 `assistant_personal_materials` 按用户及班级保存。`assistant-install` 负责建表，恢复清单逐项比较笔记 ID、用户、班级、文件名、正文和用于识别重复上传的摘要。
