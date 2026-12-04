# 独立 Docker 安装验证

状态：独立 Docker 安装与统一风险检查实跑通过。原课堂未更新；这是安装和风险专项，不是新一轮整站门禁。

新入口是 `python scripts/campus.py up`，统一风险检查是 `python scripts/campus.py check`。安装步骤见根目录 `INSTALL.md`。旧课堂入口保留，没有读取它的私有 Compose 来生成新安装。

本轮先复制公开源码到一个包含空格、没有 `.git` 和私有 `output` 的目录，再从该目录执行命令。首次复制 1,807 个文件；后续新增脚本随修正同步。生成的账号、证书、数据库密码和密钥均是这次安装自己的数据，不进入公开记录。

已发现并处理的问题：

- Windows 只剩 1,414 MiB 时被 1,536 MiB 的安装启动线拒绝，没有开始构建。内存回升后继续，未降低阈值。
- Docker 的 host/none 网络没有 IPAM 配置，最初遍历空值失败。已修正，并加入反例。
- 个人模型适配器对无效输入使用既有 `state=unsupported` 载荷；新测试最初误以为总是 HTTP 400。已按原合同修正测试，没有修改既有适配器行为。
- 首次下载 BuildKit 超过 240 秒，另一次 Docker Hub 认证请求返回 EOF。失败保留；只清理了本轮的构建器，随后让独立构建器沿用 Docker 已配置的代理和 HTTPS 镜像源。
- 安装中断时只结束 Python 进程，会留下 Docker CLI 的子进程。已补进程树终止，并用真实子进程延迟写文件反例验证：超时后子进程未继续写入。
- OCR 中文字体下载增加总时限、文件长度和 SHA-256 校验。构建失败只保留同一安装的一份公开缓存，成功后删除自有构建器和缓存。

后续运行还发现三处启动配置问题：离线初始化缺少用于目标一致性检查的 MYSQL_DSN；Windows 挂载的 MySQL 客户端配置权限过宽被忽略；已有设备会话表要求启动时启用对应功能开关。分别补齐环境、在容器 tmpfs 内复制成 600 权限、启用开关后，完整安装通过。HTTPS 用例的一次截止时间未带毫秒而被拒绝，测试按实际接口合同改正；未放宽业务校验。

## 实际验收

在上述源码副本运行以下命令，没有使用原课堂的 Compose、账号、卷或镜像标签：

```sh
python scripts/campus.py up --name acceptance
python scripts/verify_portable_install.py --name acceptance
python scripts/campus.py up --name acceptance
python scripts/campus.py status --name acceptance
python scripts/campus.py stop --name acceptance
python scripts/campus.py check
```

- 安装：从源码构建，8个服务健康；主机端校验 CA 和主机名的 HTTPS 请求通过，前端页面正常返回。
- 业务：师生登录、会话策略和设置回读；个人模型配置不回显 Key、其他账号不能读取；教师布置、学生提交、教师读取答案通过。无平台凭据的调用明确拒绝。本轮模型调用为0，没有把拒绝测试说成真实模型效果验收。
- 持久化：完整停止再启动后账号、数据库、设置及重启前会话保留；重复 up 不改私有文件，stop 保留数据卷。详见 [installation-result.json](installation-result.json)。
- 风险：并发25/50/100/200、越权、四写入点回滚与幂等均通过；共36146次计量请求，错误0。200档599.0请求/秒、p95 750ms、p99 1038ms；总139.824秒，不含首次镜像构建。完整 [risk-results.json](risk-results.json)，方法和限制见 [load-results.md](../../course/load-results.md)。
- 脚本：Windows 安装/进程边界9项、OCI输入2项、风险守卫5项、个人网关及适配器11项，共27项通过；其中16项脚本测试也在真实 Linux Python 容器通过。规约严格校验通过。

测试记录没有替代另一台实体电脑的实装。当前实装环境是 Windows 的 Docker Linux/amd64；Linux 容器只验证了脚本单测，不声称 macOS、ARM 或所有网络环境已验收。页面只做 HTTP 和真实接口检查，本轮没有浏览器视觉回归、整站门禁或新制品漏洞扫描。

## 内存和环境保持

构建使用独立 BuildKit，硬限额2GiB、2CPU、串行编译；每个服务有硬限额。统一检查的 MySQL/执行容器分别限1024/1536MiB，编译先单独完成。运行中同时监测宿主、Docker可用内存和容器高水位，低于停止线会退出。

风险检查第一轮在公开镜像导出后触发宿主内存停止线，110.841秒退出1，没有开始业务测试，也没有OOM；保留 [risk-memory-stop.json](risk-memory-stop.json)。内存恢复后重跑才得到上述通过结果，阈值未降低。最终编译/MySQL/测试容器采样峰值439.36/290.80/126.66MiB，宿主最低可用1660MiB，Docker最低5624MiB；无OOM。

安装验收完成后，移除了本轮8个服务容器、8个网络、测试数据库卷、9个镜像标签，以及自有随机密码和密钥。成功构建的自有构建器和缓存已清理；公开基础镜像、内容寻址的检查数据库镜像保留作工具缓存，不是常驻容器。原8个运行容器、123个停止容器的ID/状态/镜像/健康信息保持一致，原206个私有文件摘要一致。见 [preservation-and-cleanup.json](preservation-and-cleanup.json)。没有重启原课堂，没有改全局 Docker 配置或证书信任，没有模型费用、迁移原数据库、暂存、提交、推送或归档。

公开记录只含结果和资源摘要。原始日志、状态快照在忽略目录 `output/portable-verification/`，不随源码发给别人。安装使用步骤见根目录 `INSTALL.md`；拿到源码后使用新的 Python 入口，旧本机课堂脚本保留供已有环境使用。
