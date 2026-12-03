## MODIFIED Requirements

### Requirement: FEF-01 Explicit routes and trusted identity

前端 SHALL 明确登记公开首页、登录、404，以及受保护的工作台、账号与班级、资料和作业路由。身份来自现有身份合同。导航 MUST 只展示已接入的业务入口，角色、班级与资源可见范围以服务端结果为准。

#### Scenario: FEF-SC-01 Route and role matrix

- **WHEN** 匿名、学生、多班教师分别进入已登记路由和未知路由
- **THEN** 受保护页先恢复身份，失败进入登录或恢复错误页。学生无切班入口，教师按 ID 输入申请。未知路径显示 404，已登录导航含工作台、资料、作业和账号与班级。
- **AND** 客户端改角色不扩大服务端权限，不请求 planned 操作，ID 不转 Number。

#### Scenario: FEF-SC-02 Honest empty state and malformed identity

- **WHEN** 当前班级的业务列表没有记录，或 me 成功体缺 Principal 字段或包含非法角色
- **THEN** 前者显示所属页面的真实空态和获授权的下一步，后者显示合同错误并阻止加载私有内容。
