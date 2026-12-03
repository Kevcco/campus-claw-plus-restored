# 本机体验入口

仅设置 `LOCAL_DEMO_ACCOUNTS_FILE` 的本机 HTTPS 安装启用。该绝对路径指向独立只读挂载的私有 JSON 文件，不放进镜像、源码或前端。文件最多 8 KiB，必须恰好四个已存在且启用的账号；角色、当前默认班级及两班配对在启动时核验。不提供配置时两个端点不存在；非本机 Origin 或无效配置导致启动失败。

`GET /api/v1/auth/demo-options` 仅返回固定四个别名。`POST /api/v1/auth/demo-login` 接受别名和显式 remember_device，按现有用户名密码验证、登录限流和会话政策签发。响应沿用 AuthSession 与 Secure/HttpOnly 刷新 Cookie；永不返回账号密码。Host 必须匹配配置，两个端点要求 Sec-Fetch-Site=same-origin 和 X-Demo-Login=1，POST 还要求精确 Origin。无查询参数，JSON 拒绝未知及重复字段；不接受浏览器传入角色、班级或账号密码。响应 no-store。普通登录、密码修改、撤销其他会话保持原规则。

新安装选择 `python scripts/campus.py up --name trial --demo-accounts`；默认安装关闭。生成两班四个随机密码账号，不开放网络监听，不新增常驻服务。重复启动保留凭据；已有普通安装不能用开关原地重置为演示。

此入口允许使用该电脑的人进入演示账号，适合本机课堂演示。已有课堂按持有人本次明确要求接入其种子账号。用户私人部署默认关闭。

关联：fix-classroom-trial-experience，后端 demo_login_test.go、前端 semantic.test.mjs/trial-experience.test.mjs、scripts/test_portable.py；真实 HTTPS 与浏览器记录另列。
