## ADDED Requirements

### Requirement: FEF-08 Accurate product language and preserved history
系统 SHALL 在当前师生界面以可信班名和面向使用者的文案展示功能；不得把内部审批过程或未知平台能力当成用户状态，不得为整理界面而改变历史成绩、作答、会话、权限或索引含义。

#### Scenario: PC-01 Class names and account details
- **WHEN** 师生打开班级、作业和账号页面
- **THEN** 常态使用服务端班名，缺少名称时诚实提示；编号收进详情或仅在重名区分时显示，切班仍使用原ID和服务端授权

#### Scenario: PC-02 Personal configuration disabled or absent
- **WHEN** 个人模型未配置或已停用，平台是否提供模型未知
- **THEN** 页面只断言个人配置状态，不声称平台已可用；说明平台未提供对应服务时须配置并启用个人模型，启用后失败不回退的规则不变

#### Scenario: PC-03 Grading and important disclosures
- **WHEN** 自动批改方式尚未开放，或用户需要配置模型和外部工具
- **THEN** 文案说明当前可用操作，保留教师确认、费用、发送内容和真实失败，不显示内部质量批准流程

#### Scenario: PC-04 Demonstration labels and existing records
- **WHEN** 对确认过的演示班级、作业或未建立向量的资料整理名称
- **THEN** 原名与新名留证，ID、版本、内容、成绩、提交和会话保持；有向量索引的资料不得直接改名造成索引不一致

#### Scenario: PC-05 Current README and historical evidence
- **WHEN** 新使用者阅读README
- **THEN** 可找到当前安装、使用、验证和限制；旧正文可从历史入口完整查阅，失败记录与未完成事项不伪装为通过

#### Scenario: PC-06 High school classroom audience
- **WHEN** 高中学生或任课教师打开产品首页或填写学习、教学偏好
- **THEN** 首页说明高中课堂的使用场景，填写示例采用高中知识点。演示课堂可以使用高一内容，用户仍可填写自己的实际年级与学习进度。
