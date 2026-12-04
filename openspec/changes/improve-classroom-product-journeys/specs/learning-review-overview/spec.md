## Purpose

把散落在作业反馈中的失分评分项和订正整合为学生本人的复习入口，保留原提交、评分标准和发布版本的完整追溯，使学习进展基于真实已发布记录而不是模拟的掌握率或推断人格标签。

## ADDED Requirements

### Requirement: LR-01 Versioned personal review list
系统 SHALL 聚合当前学生当前班级每个提交最新有效发布版本中的失分评分项，提供作业/状态/时间筛选和有界分页，并链接已有讲解和订正；MUST 区分失分项与独立题目、保存订正与已经掌握。

#### Scenario: LR-SC-01 Review across assignments
- **WHEN** 本人有两份作业的已发布失分项，其中一项已保存订正
- **THEN** 列表按选定范围准确返回两份来源和各自状态，进入详情可见原答案与当前发布版本，保存后刷新保持，不重复创建订正。

#### Scenario: LR-SC-02 Changed or withdrawn publication
- **WHEN** 教师更正、撤回或删除反馈，或学生请求另一同学/班级的复习记录
- **THEN** 旧版本不能继续充当当前待复习项，历史订正不误贴新版本；跨学生/班级返回原权限合同规定的拒绝，未发布AI建议不进入列表。

### Requirement: LR-02 Evidence-based progress
系统 SHALL 按已发布提交展示得分/满分、时间、作业、评分标准版本和原记录入口，显示统计范围和样本量；MUST NOT 将失败当零分、将未发布建议当终评或根据保存订正推断掌握率。

#### Scenario: LR-SC-03 Partial data and comparability
- **WHEN** 记录含不同满分、多次提交、缺成绩、执行失败和更正
- **THEN** 每条保持真实分母与版本，多次提交有标识，更正更新当前结果；无成绩不填零，跨作业趋势不标为知识掌握度，空样本不画假曲线。

### Requirement: LR-03 Clear correction readback
系统 SHALL 使用可理解的订正读取动作和回执，读取时保留未保存输入及既有幂等保护。

#### Scenario: LR-SC-04 Understandable correction readback
- **WHEN** 学生不确定订正是否保存成功，点击“重新读取已保存内容”
- **THEN** 读取并展示服务端已保存订正，明确成功、尚未保存或版本变化；保留编辑框中未保存文字，不自动重发保存，不调用模型；网络不确定时仍使用原幂等键和版本守卫。
