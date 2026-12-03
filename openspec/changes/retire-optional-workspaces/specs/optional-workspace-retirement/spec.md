## Purpose
支持持有人撤回已部署的可选工作区，关闭公开入口并避免旧客户端继续调用，同时保留已有作业、资料、成绩、账号、会话和历史数据的可恢复性。
## ADDED Requirements
### Requirement: Retired public entry points
系统 SHALL 移除两个撤回工作区的导航、页面与筛选器，拒绝旧接口及助手范围参数，保留同类题复测。
#### Scenario: Retired APIs
- **WHEN** 师生请求旧工作区接口
- **THEN** 返回404且不修改数据或调用模型
#### Scenario: Old scoped assistant request
- **WHEN** 助手请求携带非空 context
- **THEN** 返回400且不调用模型或扩大检索范围
### Requirement: Preserved existing records and current presentation
系统 SHALL 保留存量表与历史引用，当前产品说明和用户可见日志不再显示被撤回的功能名称。
#### Scenario: Local upgrade
- **WHEN** 本机升级完成
- **THEN** 原作业、资料、成绩、设置、会话保持，旧数据仍可恢复，当前入口不再出现撤回功能
