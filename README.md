# CampusClawPlus

源码仓库：[Kevcco/campus-claw-plus-restored](https://github.com/Kevcco/campus-claw-plus-restored)。

面向高中学生与任课教师的作业批阅和学习辅助系统。学生提交作业、查看反馈并订正；教师核对 AI 建议后发布成绩。学习助手支持资料检索、图片讲解、会话历史和个人模型配置。

## 安装与打开

准备 Python 3.11+ 和已启动的 Docker，进入源码根目录运行：

```sh
python scripts/campus.py up
```

首次运行会构建镜像、生成账号和密码，并打印网页地址与账号文件位置。需要登录页的四个班级/角色体验入口时，首次创建使用：

```sh
python scripts/campus.py up --name trial --demo-accounts
```

完整环境要求、证书说明和故障处理见 [INSTALL.md](INSTALL.md)。更新页面后按 **Ctrl + F5**。

旧课堂的 `upgrade-assistant-materials` 仅更新管理程序、后端和前端，会继续使用旧模型网关。要试用知识点复练的 AI 出题，可用一个未使用的安装名启动本次前后端和模型网关，例如 `python scripts/campus.py up --name practice-trial --demo-accounts`。新课堂有独立的数据卷。

新安装不附带平台模型密钥。使用 AI 前，在“个人模型”中填写自己的服务地址、模型名称和 API Key，测试后启用；测试和实际调用可能产生供应商费用。

## 师生怎么用

- 教师：上传教学资料 → 布置作业与评分标准 → 查看提交及 AI 建议 → 核对分数和点评 → 发布给学生。
- 学生：阅读要求并提交文字或附件 → 查看已发布反馈 → 订正 → 按需要进行同类题复测。
- 助手：对话时可检索本班资料并查看引用原文，也可选择技能和工具。外部工具需要发送数据时先确认具体内容。

个人配置按账号隔离。启用后调用失败会报错，不会偷偷切换平台密钥；作业批改使用布置作业教师的配置。资料向量模型必须与现有索引匹配。

## 日常管理与检查

```sh
python scripts/campus.py status --name trial
python scripts/campus.py stop --name trial
python scripts/campus.py check
```

不带 `--name` 的默认安装名为 `demo`，管理时使用实际安装名。`stop` 保留数据。不要删除安装私有目录或用删除数据库卷的方式重启。

`check` 在受限的独立容器内检查高并发、越权、事务与幂等，结束后清理测试资源；不调用付费模型。开发者也可运行 `npm run verify:risk`。完整工程门禁为 `npm run gate`，包含代码检查、依赖审计、密钥扫描与容器集成验证，不能用风险专项代替。

开发者运行完整门禁前，使用包含历史的 Git 克隆，安装 Node.js 22、Python 3.11+ 和 Docker，再执行 `npm ci`、`npm run setup`。验证入口会重建旧版本恢复测试的公开输入并核对原始 SHA256；准备过程不会连接已有课堂数据库。浅克隆先执行 `git fetch --unshallow`。这些旧制品仅用于隔离恢复测试，不用于新安装。

## 当前状态与限制

- 原课堂入口：[https://localhost:32821/app](https://localhost:32821/app)。这是项目持有人的现有安装；新电脑使用安装脚本打印的地址。
- 默认常驻8个服务；`admin`是离线工具。历史测试环境不默认启动。
- AI 输出是建议，成绩需要教师核对后发布；自动选择批改方式尚未开放，正式质量评测仍有未完成项。
- 独立安装已在 Windows 上的 Docker Linux/amd64 环境验证；不声称其他实体电脑、macOS 或 ARM 均已实装通过。
- 部署记录和质量边界见 [当前版本](docs/current-version.md)、[项目进度](docs/project-status.md)；本机部署与 GitHub 提交分别留证。

## 代码、规约与报告

| 入口 | 内容 |
| --- | --- |
| [代码导读](reports/course/code-guide.md) | 前端、后端、数据库、文档处理、模型网关和脚本的职责 |
| [OpenSpec](openspec/) | 主规约、变更提案、设计、任务和归档 |
| [工程规范](docs/standards/) | [暖陶书页界面规范](docs/standards/frontend-visual.md)、测试、安全与部署约定 |
| [项目报告](report.md) | 课程要求的六节报告及证据入口，另附[课堂汇报 PPT](reports/course/presentation/classroom-talk.pptx) 和[三人逐页演讲稿](reports/course/presentation/speaker-notes.docx) |
| [验收记录](reports/changes/) | 实测、失败、恢复和部署记录 |
| [历史 README](README.history-20261203.md) | 整理前原文，保留历史阶段和原相对链接，不代表当前状态 |

不要公开 `output/`、本机环境文件、账号文件或 API Key。分享源码使用已检查的公开文件包；数据库和个人凭据由各自安装独立管理。
