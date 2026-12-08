# 课程报告支撑记录

2026 年 12 月 8 日更新。仓库根目录的[项目报告](../../report.md)列出小组分工、各项证据和[演示视频](https://pan.baidu.com/s/1vUheZGYGDmRvajFed830hA?pwd=8888)（提取码 8888）。课堂派提交与视频时长、内容由小组确认。

## 阅读入口

| 文件 | 用途 |
| --- | --- |
| [contributions.md](contributions.md) | 成员职责、代码路径、代表提交及历史记录的逐项对应 |
| [ai-checklist.md](ai-checklist.md) | 七类核查问题、方法、命令及证据 |
| [review-records.md](review-records.md) | 三条机器发现与一条真实需求确认 |
| [并发](../risk-concurrency.md)、[事务](../risk-transaction.md)、[权限](../risk-authz.md) | 三份独立记录；[共同环境与复跑入口](risk-checks.md) |
| [load-results.md](load-results.md) | 25/50/100/200并发实测、方法、内存保护与限制 |
| [writing-references.md](writing-references.md) | 本次重写参考的公开课程报告与系统评测 |
| [code-guide.md](code-guide.md) | 目录、服务、数据流、数据库与修改入口说明 |
| [demo-plan.md](demo-plan.md) | 三分钟录屏脚本及提交前待办 |
| [report-preview.pdf](report-preview.pdf) | 同一正文的两页 A4 预览，提交文件仍为根目录 Markdown |
| [validation.json](validation.json) | 本批正文和 PDF 的摘要、页数及交付范围 |

## AI 产出索引

此表列当前可定位的产物类别；不把 Git 作者名当作代码由人手写的证据，也不凭本轮经历断言全部历史产物的生成来源。

| 产物 | 位置 | 内容 |
| --- | --- | --- |
| 需求与变更 | `openspec/specs/`、`openspec/changes/` | Requirement、Scenario、设计、任务及实施状态 |
| 执行规则 | `AGENTS.md`、`.agents/skills/`、`docs/standards/` | 本机范围、前端规范、测试、安全、部署及资源约束 |
| 机器合同 | `docs/contracts/` | API、版本兼容、构建输入、安全升级、门禁时限 |
| 服务与页面 | `backend/`、`frontend/`、`model-service/`、`document-parser/` | 业务实现、界面、模型适配和文档处理 |
| 数据库与迁移 | `backend/internal/migrations/`、`mysqlstore/`、`assistant/*.sql` | 数据结构、迁移、事务和查询；后两项位于 `backend/internal/` 下 |
| 测试与反例 | `backend/internal/integration/`、`backend/internal/httpserver/*_test.go`、`frontend/tests/`、`scripts/*.test.mjs` | 幂等、越权、故障、边界、前端状态与合同漂移 |
| 评测工具 | `backend/cmd/raglab/`、`backend/cmd/grading-route-check/`、`reports/changes/` | 检索、答案依据、批改效果及开发/正式批次记录 |
| 发布与检查编排 | `scripts/`、`Makefile`、`compose.yaml`、`deploy/` | 构建、依赖与密钥检查、容器、恢复及扫描 |
| 交付记录 | `reports/changes/` | 成功与失败回执、指标、恢复时间、费用边界 |
| 使用与本次说明 | `README.md`、`docs/current-version.md`、`report.md`、本目录 | 当前能力、入口、课程报告及代码导读 |

## 验收来源与时间

- 12 月 8 日本地完整门禁四个阶段均退出 0，适用于当时的本机工作树。[本机回执](gate-results-20261208.json)。PR #4 的[失败运行](https://github.com/Kevcco/campus-claw-plus-restored/actions/runs/47252686125)和[修正后通过运行](https://github.com/Kevcco/campus-claw-plus-restored/actions/runs/47288703916)保留了先红后绿的记录。报告提交版本的检查结果以其 GitHub Actions 运行为准。

- 本次三风险检查：`python scripts/campus.py check`（兼容 `npm run verify:risk`），最终139.824秒退出0；25/50/100/200并发、越权、事务通过，原容器状态不变。详见 [load-results.md](load-results.md)。

- 原课堂部署对应的完整门禁：[gate-v5](../changes/retire-optional-workspaces-20261202/gate-v5.json)，源文件 1804 个，执行前后未变，四阶段退出 0；北京时间 12 月 3 日完成，目录仍用 12 月 2 日启动批次名。
- 部署及资源：[summary.json](../changes/retire-optional-workspaces-20261202/summary.json)、[deployment.json](../changes/retire-optional-workspaces-20261202/deployment.json)、[resources.json](../changes/retire-optional-workspaces-20261202/resources.json)。81 张表、两个原会话保持；123 个无关容器停止状态不变。
- 制品：[images.json](../changes/retire-optional-workspaces-20261202/images.json)。七个扫描对象包括离线 admin；不等于只有七个运行服务，也不等于全网漏洞永远为零。
- 页面：[pages.json](../changes/retire-optional-workspaces-20261202/pages.json)，20 页、80 组布局；117 项前端回归通过。
- 真实模型历史验收：[个人配置](../changes/personal-models-20261201/README.md)、[师生旅程](../changes/user-journeys-20261130/README.md)。本次功能精简和报告整理没有新增模型调用。
- 质量限制：[RAG 正式记录](../changes/rag-quality-20261201/README.md)、[当前质量续办](../changes/ai-reliability-20261202/README.md)。旧 RAG 163/190 证据支持与新开发批改 69/80 格不是同一批次、不能相加或当作新正式通过。

## 提交口径

汇报当天将仓库根目录的 `report.md` 原文提交课堂派。报告中记录了三人的角色与可查证据，视频通过正文开头的网盘链接交付。

不要将 `output/` 整体上传：其中包含私有配置、会话、备份及模型记录。公开证据使用本目录和 `reports/changes/` 已整理的脱敏文件。

在安装了 Edge、markdown-it-py、Playwright 和 PyMuPDF 的 Windows 机器上，运行 `python -X utf8 reports/course/render-preview.py` 可从根目录正文生成预览。PDF 中的仓库链接默认指向报告提交分支。指定其他版本时，将环境变量 `COURSE_REPORT_GIT_REF` 设为包含正文及支撑文件的提交 SHA 或分支名。

独立 Docker 安装入口见 [INSTALL.md](../../INSTALL.md)，无私有配置的源码副本实装、重启和资源清理证据见 [安装验收](../changes/portable-docker-20261203/README.md)。
