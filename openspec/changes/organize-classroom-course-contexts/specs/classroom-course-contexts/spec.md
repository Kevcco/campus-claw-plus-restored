## ADDED Requirements

### Requirement: CC-01 Non-destructive class organization
系统 SHALL 在可信班级范围提供课程与章节，并关联既有资料、作业与复习；MUST 保留未分类内容和原 ID/成绩，删除组织结构不得级联删除业务内容。

#### Scenario: CC-SC-01 Organize and remove a chapter
- **WHEN** 教师归类资料与作业，再删除章节
- **THEN** 授权学生可按章节找到内容，删除后原内容回到未分类且原作答、成绩、引用仍可按权限回查。

#### Scenario: CC-SC-02 Same names and revoked access
- **WHEN** 不同班级课程同名、请求伪造班级或教师撤权
- **THEN** 系统按持久 ID 与可信成员关系拒绝越权，名称不决定权限。

### Requirement: CC-02 Explicit assistant material scope
系统 SHALL 让用户保存本人上下文预设并选择课程、章节或具体资料范围；MUST 在检索前限定当前授权候选集，资料不足或预设失效不得静默扩大范围。

#### Scenario: CC-SC-03 Scoped retrieval and preset switching
- **WHEN** 用户切换预设、所选资料被撤回或章节无相关内容
- **THEN** 后续请求只使用有效选择范围，空范围明确反馈；旧回答保持原引用快照，其他用户预设和个人记忆不可见。

#### Scenario: CC-SC-04 Model compatibility
- **WHEN** 切换学科预设或个人向量配置
- **THEN** 仍检查本人配置与现有索引兼容性，分类不自动调用模型重建索引、不复制或暴露 Key。
