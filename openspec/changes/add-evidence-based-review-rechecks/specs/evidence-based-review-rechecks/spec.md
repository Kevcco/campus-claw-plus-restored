## ADDED Requirements

### Requirement: RR-01 Versioned private recheck evidence
系统 SHALL 为学生本人当前已发布失分项提供同类新题，保存题目版本与实际作答，提交前 MUST 隐藏参考答案和评分规则；所有记录 MUST 严格账号与班级隔离。

#### Scenario: RR-SC-01 Generate and answer
- **WHEN** 学生从失分项生成新题并作答、提交、刷新
- **THEN** 只创建一次有效作答，回读保存证据且参考答案只在有效提交后允许展示；同班其他学生不可读取。

#### Scenario: RR-SC-02 Feedback changes
- **WHEN** 教师更正或撤回原反馈
- **THEN** 旧复测保留历史来源并显示已更新/不可用，不挂接到新反馈或越权回读原文。

### Requirement: RR-02 Evidence-qualified learning advice
系统 SHALL 区分已订正、待复测和本次复测结果；MUST 仅根据实际作答更新建议，不把生成成功、保存订正或一次通过等同稳定掌握，不改变原成绩。

#### Scenario: RR-SC-03 Correct, incorrect and uncertain answers
- **WHEN** 作答正确、存在同类错误、模型失败或依据不足
- **THEN** 分别给出有依据的本次通过、下一步建议或待核对；模型失败不回退平台配置、不重发未知请求，原成绩与订正一致。
