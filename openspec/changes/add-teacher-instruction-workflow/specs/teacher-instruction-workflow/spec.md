## ADDED Requirements

### Requirement: TW-01 Teacher-owned source-grounded drafts
系统 SHALL 允许教师选择当前授权班级资料与教学目标，生成并编辑教学设计或分层练习草稿，记录来源版本和保存版本；MUST 使用可信教师角色及本人模型，不将班级学情自动存为个人薄弱点。

#### Scenario: TW-SC-01 Authorized generation and edit
- **WHEN** 教师选择资料并生成、编辑和保存草稿
- **THEN** 页面显示内容建议和可回查依据，刷新读回本人保存版本，学生和其他教师不可读取；资料不足明确说明。

#### Scenario: TW-SC-02 Revocation, failure and conflict
- **WHEN** 来源撤回、角色/班级变化、个人模型失败或草稿并发修改
- **THEN** 服务端拒绝越权或陈旧写入，保留原草稿与当前编辑输入，失败不回退平台密钥、不重复发送已发送请求。

### Requirement: TW-02 Explicit draft-to-assignment conversion
系统 SHALL 将教师确认的练习草稿带入持久作业编辑流程；发布前 MUST 由教师确认题目、截止日期和评分标准，转换及提交 MUST 幂等且不得提前对学生可见。

#### Scenario: TW-SC-03 Preview then publish
- **WHEN** 教师将草稿转成作业、修改后确认发布，或刷新/重复提交
- **THEN** 学生仅在教师发布后可见一次有效作业，题目和标准对应确认版本；其他教师不能转换该草稿。
