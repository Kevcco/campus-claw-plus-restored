## MODIFIED Requirements

### Requirement: IDF-02 Revocable rotating session
身份服务 SHALL 按design D3/D4实现仅摘要持久化的凭证、原子刷新及即时撤销，访问凭证签发有效900秒且不得越过会话期限；普通会话自首次登录最多28800秒，保持登录及旧入口新会话闲置上限604800秒、首次登录绝对上限2592000秒。仅成功刷新或切班轮换更新闲置到期，不能延长绝对期限；安全状态必须在服务端验证，不能只依赖客户端删除或令牌签名。

#### Scenario: IDF-SC-04 Refresh rotates token and CSRF
- **GIVEN** 有效刷新Cookie、对应CSRF及可信Origin
- **WHEN** POST refresh并重新GET csrf
- **THEN** 返回200及新访问凭证/刷新Cookie/CSRF，原刷新凭证401；持久化无原始凭证，过期时间按本条策略更新且保留首次登录时间与绝对期限
- **AND** 新Cookie配旧CSRF发起状态变更403，新的CSRF可用；既有访问凭证仅在有效期且未被撤销时继续有效
- **AND** 有效Cookie的重复/并发GET csrf在页面重载、多标签下返回同一个派生值且no-store；旧Cookie的GET为401，日志/存储不含CSRF原值

#### Scenario: IDF-SC-05 Concurrent refresh has exactly one winner
- **GIVEN** 同一个有效刷新凭证与CSRF，并发请求由屏障同时开始
- **WHEN** 两次refresh竞争同一持久状态
- **THEN** 恰有一次200、一次401；真实MySQL只产生一套新凭证，失败者不撤销成功者
- **AND** 重放旧凭证继续401且不写新凭证，成功者的会话仍可用
- **AND** refresh与switch-class使用同一旧Cookie竞争时也只有一个事务赢家；败者401，不覆盖新Cookie或新班级

#### Scenario: IDF-SC-06 Logout revokes both credential kinds
- **GIVEN** 同会话有效Bearer、刷新Cookie、Origin及CSRF
- **WHEN** logout成功
- **THEN** 204且以同Cookie属性清除；所有该会话访问/刷新立即401
- **AND** 再次带旧Cookie登出返回401，不重新创建会话或改变其他会话

#### Scenario: IDF-SC-07 Exact expiry boundary
- **GIVEN** 可控时钟及已知访问/刷新到期时间
- **WHEN** 分别在到期前、恰到期、到期后请求
- **THEN** 仅未过期凭证有效，now>=expires_at拒绝401，过期刷新不签发新会话
- **AND** 不依赖真实等待或前端计时；过期与撤销均由服务端判断

#### Scenario: IDF-SC-08 Password change and security revocation
- **GIVEN** 一个用户有两个有效会话，另一个用户有独立会话
- **WHEN** 调用已授权的内部改密/停用/撤销服务操作，不新增公开HTTP路由
- **THEN** 对应范围的旧访问/刷新立即401，改密事务要么全部成功要么保持原状态，其他用户不受影响
- **AND** 账号或成员关系被撤销后不能靠旧Principal继续访问；验证口令散列而非明文，禁止测试绕过服务端版本检查

#### Scenario: IDF-SC-21 Session policy exact boundaries
- **WHEN** 普通会话达到八小时、保持登录达到七天闲置或三十天绝对期限，或切班/连续刷新试图延长绝对期限
- **THEN** now>=对应期限时访问及刷新均拒绝401，不签发新会话；此前按原授权通过，切班和刷新不重置首次登录时间，重启/恢复不能延长期限。

#### Scenario: IDF-SC-22 Legacy sessions transition
- **WHEN** 迁移已有会话或中断后重复迁移
- **THEN** 旧会话到期为原刷新到期与首次迁移时间加七天的较早值，重试不延长；不修改密码、账号或业务数据，不在升级瞬间强制全部登出。

