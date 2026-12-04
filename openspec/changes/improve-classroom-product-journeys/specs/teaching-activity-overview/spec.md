## Purpose

将真实教学业务与模型执行记录转化为教师可理解并回查的本班活动统计，明确成功、失败、未知及用量的计数口径，同时保护学生个人对话、个人技能试用、凭据与全项目预算信息。

## ADDED Requirements

### Requirement: TA-01 Scoped metrics with explicit denominators
系统 SHALL 提供本班7天/30天教学活动统计，说明时间范围、更新时间、业务对象及尝试次数口径；失败、进行中、unknown和缺usage MUST 分列，不得将未知费用当零或把业务成功率当模型质量准确率。

#### Scenario: TA-SC-01 Mixed execution outcomes
- **WHEN** 窗口内含成功、失败、unknown、进行中及缺usage的尝试，同一提交含多次尝试
- **THEN** 按业务对象和尝试分别计数；完成率使用全部已结束尝试为分母，unknown不视为成功，进行中另列；tokens仅汇总已知值并显示缺失数，数据无法读取时显示错误而非零。

### Requirement: TA-02 Privacy-preserving drill-down
系统 SHALL 先按服务端当前教师/班级过滤再聚合，提供分页脱敏教学记录回查；MUST 排除个人助手会话与个人技能试用，不返回秘密参数、聊天原文、账本身份、nonce或全项目预算余额。学生不得调用教师统计端点。

#### Scenario: TA-SC-02 Cross-class and private activity
- **WHEN** 教师请求其他班级、学生访问统计，或本班存在学生私人对话与试用
- **THEN** 越权被拒绝，私人活动不出现在聚合或明细中；统计卡与同口径明细总数一致，切班/撤权后旧响应不回填。

#### Scenario: TA-SC-03 Safe historical and error display
- **WHEN** 历史记录缺少技能版本/费用/耗时，或来源暂时不可用
- **THEN** 明确显示未知或读取失败，不伪造执行步骤、不反推全局账本、不重试模型；有效的其他业务入口保持可用。
