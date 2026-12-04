# 本人登录会话管理

对应 SM-01/02、IDF-02 新期限。课堂安装 session_policies 并设置 LOGIN_SESSION_MANAGEMENT=1 后启用四个独立端点；原 login 字段与 AuthSession 响应不变。所有响应 no-store，未知/重复查询参数拒绝。

- 新 login-with-options 必须明确 remember_device 布尔值。false 为首次登录后最多8小时，会话 Cookie 不设置 Max-Age；true 与原 login 新会话均为7天闲置、30天绝对上限，Max-Age 不超过剩余期限。访问凭证原签发900秒形状保持，服务端使用时同时检查会话期限。
- 仅成功刷新和切班轮换延长闲置期，永不延长绝对期。业务读取不续期。到期时 now>=期限统一拒绝。
- session-policy 返回本人当前一行；sessions 按 page（默认1，最多10000）稳定分页，每页20条，返回 page/page_size/total、as_of 和始终可见的 current 会话。当前会话排在第一页首位，其余按最近续期和ID排序；越界页返回空items但保留total/current，不因历史会话超过100条而拒绝，也不悄悄截断。设备仅已知浏览器/操作系统名称；历史未知时间为 null。不返回 IP、原 User-Agent、凭据或摘要。
- revoke-other-sessions 需当前同会话 Bearer/Cookie、Origin/CSRF 和当前密码；与两种登录入口共享用户名和来源限流。密码错误403，无撤销副作用；成功204，当前及其他用户不受影响，写入不自动重发。

离线安装第一次为旧会话固定 min(原刷新到期,首次迁移+7天)，重复安装不延期；历史首次登录/续期时间保持 null。期限表存在而运行时未启用新校验时拒绝启动。回退只能使用仍支持期限校验的兼容制品。关闭浏览器不是退出保证；公用设备须明确退出。
