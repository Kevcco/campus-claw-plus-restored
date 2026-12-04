# 安装和使用

所有服务都运行在 Docker 中。Python 只负责构建、生成配置和启动容器，电脑上不用安装 Go、Node.js 或 MySQL。

## 准备

- 安装 Python 3.11 或更新版本。
- 安装并启动 Docker Desktop（Windows 选择 Linux 容器），或 Linux Docker Engine。需包含 Compose 2.33.1 或更新版本及 Buildx（使用 [`gw_priority`](https://docs.docker.com/reference/compose-file/container-spec/#gw_priority) 选择出站网络）。
- 当前镜像使用 `linux/amd64`，适用于 Intel/AMD 电脑。ARM 原生运行未验证。
- 建议电脑有 16 GB 内存，Docker 分配 8 GB。首次安装要求 Docker 至少空闲 4 GB、宿主至少空闲 1.5 GB；统一检查要求分别空闲 3.5 GB、2 GB。空间不足会退出，不会替你停止其他项目。
- 首次构建需要联网下载固定版本的镜像、依赖和字体。网络失败会保留日志，可以重试。独立构建器沿用 Docker 已配置的代理与 HTTPS 镜像源，不修改 Docker 的全局配置。

从[源码仓库](https://github.com/Kevcco/campus-claw-plus-restored)获取包含 `scripts/campus.py` 的版本，解压后打开终端进入仓库根目录。安装时使用同一提交的完整文件，不要混用旧版本脚本。

## 启动

```sh
python scripts/campus.py up
```

Linux/macOS 如果没有 `python` 命令，以下命令中的 `python` 换成 `python3`。

首次运行会串行构建镜像，生成独立数据库和随机密码。完成后终端给出网页地址，以及 `output/portable/demo/accounts.txt` 的绝对路径。打开这个文件，分别使用教师、学生账号登录。**打开页面后按 Ctrl + F5 刷新。**

地址为 `https://localhost:随机端口/app`，只允许本机访问。证书由本次安装的独立 CA 签发；浏览器首次会提示不受信任。如需去掉提示，可自行把 `output/portable/demo/credentials/ca.pem` 导入当前用户的浏览器证书信任库。脚本不会修改系统信任库。

登录后，教师可布置作业、批阅并发布成绩；学生提交作业、查看反馈和订正。AI 功能需先在“设置”中填写本人的模型地址、模型名称和 API Key，并测试、启用。未配置时模型调用会报错；安装包不附带项目持有人的 Key。向量配置仍须匹配当前 4096 维索引。

项目持有人的已有课堂另外配置了平台模型，所以没有填写个人 Key 也可能使用 AI。新电脑按本文安装不会继承这份配置；四个体验按钮也不会附送模型凭据。

重复执行 `up` 会启动同一套安装，保留密码和数据，不自动升级它。需要另开一套时指定新名字；可在首次创建时指定空闲端口：

```sh
python scripts/campus.py up --name classroom --port 34443
python scripts/campus.py status --name classroom
python scripts/campus.py stop --name classroom
```

若要在登录页显示“一班学生、二班学生、一班教师、二班教师”四个体验按钮，首次创建时选择：

```sh
python scripts/campus.py up --name trial --demo-accounts
```

四个入口直接进入各自班级；只用于本机演示，能使用这台电脑的人均能进入这些演示账号。默认安装不启用；已有安装不会因该开关被重置。密码保存在安装私有目录，页面不显示密码。

不带 `--name` 时名字是 `demo`。`stop` 只停这一套容器，保留数据库卷。请保管 `output/portable/<名字>/` 和对应 Docker 数据卷；不要只删配置目录，也不要执行 `docker compose down -v` 来“重启”，否则会丢失数据库或解密密钥。

### 已装课堂添加个人笔记与资料选择

从同一源码目录更新到包含该功能的版本，使用原安装名运行以下命令。默认安装使用 `demo`。

```sh
python scripts/campus.py upgrade-assistant-materials --name demo
```

命令只构建管理、后端和前端镜像，先在现有数据库增建个人笔记表，再更新服务。原数据库卷、账号、证书、端口和模型配置继续使用。启动未通过时会尝试启动原镜像，增建的表保留以便重试。执行成功后刷新页面，常规启停继续使用 `up` 和 `stop`。第一步是备份该站点的数据库和安装目录。

## 一条命令检查并发、越权和事务

```sh
python scripts/campus.py check
```

不用先启动网页。脚本自行构建测试数据库，在独立网络中跑真实 HTTPS/MySQL 检查：25、50、100、200 并发，跨账号访问反例，重复提交，以及多表写入中断后的事务回滚。测试不会读取安装账号、修改现有数据库或调用模型。

Go 容器上限 1.5 GB、数据库上限 1 GB；两者分阶段运行。内存降到停止线或容器达到连续高占用时终止。结束返回退出码，打印结果文件位置：`output/risk-verification/<本轮编号>/results.json`。首次准备镜像较慢，后续复用公开制品。测试容器、网络、数据库和编译缓存在结束时清理。

已装 Node.js 的开发者仍可用 `npm run verify:risk`，执行的是同一套检查。完整工程门禁仍按仓库开发说明执行，三类风险检查不代表所有质量评测都通过。

## 出错时

- **内存不足**：关闭不用的软件，或调整 Docker 的内存后重试。脚本不会降低并发判据来凑通过。
- **端口占用**：首次安装用另一个 `--port`；已有安装保留原端口和证书配置，先处理占用进程。
- **下载或构建失败**：看安装目录中的 `build-*.log`，解决网络问题后重跑 `up`。已完成的镜像会保留，失败构建只保留该安装的一份公开构建缓存，重试继续使用；成功后删除构建器及其缓存。
- **服务启动失败**：看 `start.log`、`mysql-start.log` 及对应初始化日志。用 `status` 查看状态，不要删除数据卷来重试。
- **提示 operation.lock**：先确认同目录的安装/停止命令没有运行；仅在原进程已退出后删除该文件，再重试。

安装目录含密码和密钥，不要上传、提交或发给别人。分享源码时排除 `.git/`、`output/`、`.env`、`node_modules/` 和本机日志。旧 `启动课堂.cmd` 与 `scripts/classroom-local.mjs` 用于已有课堂；新电脑使用本文入口。
