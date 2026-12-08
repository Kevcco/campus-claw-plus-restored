# 小组项目报告 · CampusClawPlus

- 项目：CampusClawPlus——面向高中师生的资料答疑、作业批阅与错题复习系统。
- 仓库：[Kevcco/campus-claw-plus-restored](https://github.com/Kevcco/campus-claw-plus-restored)。
- 演示视频：[12月8日.mp4（百度网盘）](https://pan.baidu.com/s/1vUheZGYGDmRvajFed830hA?pwd=8888)，提取码 **8888**。
- 工具与日期：Codex 桌面端，2026年12月8日。验证材料见 `reports/course/` 和 `reports/changes/`。

| 成员 | 分工与主要路径 | 提交与记录 |
| --- | --- | --- |
| 张文豪 | 开发身份后端、文档/OCR与检索、学习助手、作业批阅与复习、个人模型；负责规约、前后端接线、界面优化、风险测试及 Docker 交付。`backend/`、`document-parser/`、`scripts/campus.py`。 | [5575b9d](https://github.com/Kevcco/campus-claw-plus-restored/commit/5575b9d) · [规约分工](reports/changes/04/spec-review-2026-11-10.md)、[交付记录](reports/changes/github-delivery-20261203/README.md) |
| 陈云龙 | 编写身份与作业规约；开发资料上传、检索、原文回查与班级隔离，完成 MySQL/HTTPS 接线及统一检查脚本；负责交付复核、升级修复与 CI 说明。`backend/internal/materials/`、`scripts/gate.mjs`。 | [636f0a4](https://github.com/Kevcco/campus-claw-plus-restored/commit/636f0a4)、[e51a1ba](https://github.com/Kevcco/campus-claw-plus-restored/commit/e51a1ba) · [资料实现](reports/changes/04/backend/implementation.md)、[门禁交付](reports/changes/10/A/README.md) |
| 葛军靖 | 起草公共契约与交付规约；开发登录和资料页面、个人笔记与资料选择、错题与师生学情；负责验收、失败复查、浏览器布局测试、报告及 CI 修复。`frontend/src/`、`backend/internal/assistant/`、`reports/course/`。 | [2ff02b9](https://github.com/Kevcco/campus-claw-plus-restored/commit/2ff02b9)、[be8be42](https://github.com/Kevcco/campus-claw-plus-restored/commit/be8be42) · [资料页面](reports/changes/06/implementation-2026-11-11.md)、[学情验证](reports/changes/learning-insights-20261204/README.md) |

完整对应关系见[分工核对表](reports/course/contributions.md)。

## 1 功能

CampusClawPlus 帮助高中师生连起答疑、作业和复习。学生提问时可选用班级资料、个人笔记和学习技能，助手支持提示词配置、技能导入和 MCP 工具。教师核对 AI 建议并发布反馈后，学生可从错题查看原作答、提交订正，再按学科回顾薄弱点。[资料选择](openspec/changes/add-assistant-material-selection/proposal.md) · [助手功能](reports/course/code-guide.md) · [错题与学情](openspec/changes/add-mistake-notebook-and-subject-analytics/proposal.md)

## 2 用 AI 写了什么，怎么检查

项目使用 Codex 辅助编写代码、规约、测试和文档。成员按上述分工组织需求、检查结果与验收；具体执行以提交和回执为准。其他产出如下。

| 产出 | 内容及位置 |
| --- | --- |
| 规则与规约 | `AGENTS.md`、`.agents/skills/`、`openspec/`，约定修改范围、需求、权限与验收场景。 |
| 用例与证据 | `backend/internal/integration/`、`frontend/tests/`、`reports/changes/`，保留正反例、故障注入、审核记录及实际结果。 |
| 工具与说明 | `scripts/`、`INSTALL.md`、`reports/course/code-guide.md`，提供检查编排、压测、安装和代码导读。 |

各类检查的完整命令、断言和证据见[七类核查清单](reports/course/ai-checklist.md)。三项风险检查也可用 `python scripts/campus.py check` 执行。

| 类别 | 检查内容 | 手段 / 命令 |
| --- | --- | --- |
| 接口 | 参数、方法、错误码 | HTTP 正反例；`npm run verify:risk` |
| 业务 | 幂等、发布版本、记忆归属 | 对照规约；`node scripts/verify-assistant-local.mjs` |
| 数据库 | 写入是否完整、失败能否回滚 | 四个写入点注入失败；`npm run verify:risk` |
| 公共函数 | 空值、编码、文件边界 | 单元和解析测试；`npm run check:backend`、`check:document-parser` |
| 错误处理 | 超时、重试、模型失败 | 事务超时反例、个人模型回归；`verify:risk` 和上述助手脚本 |
| 安全 | 越权、密钥、依赖和镜像漏洞 | `verify:risk`、`npm run audit`、`secret-scan`、`verify` |
| 性能 | 吞吐、尾延迟、错误和内存 | 25/50/100/200 并发实测；`npm run verify:risk` |

## 3 审核记录

以下四份记录分别列出检查手段、对象、通过判据和实际结果，附原始回执或用例。前三份来自程序诊断、联验或脚本扫描，第四份是持有人确认后的规则与回归。[完整汇总](reports/course/review-records.md)

| 独立记录 | 审核手段 | 问题与结果 |
| --- | --- | --- |
| [01 手机 JPEG 批改失败](reports/review-01.md) | 脚本（解析边界用例） | 定位到结束标记后的 24 字节，修复后四组原生测试通过，60 份历史派生图逐字节一致。 |
| [02 助手误记学生薄弱点](reports/review-02.md) | AI 自审与脚本（联验发现后查代码并注入故障） | 补上学生本人原话校验，故障注入后的错误输出无记忆写入，正向场景仍可保存。 |
| [03 交付镜像漏洞](reports/review-03.md) | 脚本（门禁镜像扫描） | 扫描失败阻断交付，更新受影响的包后七个交付扫描对象高危和严重项均为 0。 |
| [04 个人模型配置归属](reports/review-04.md) | 人工确认与脚本回归 | 持有人确认按账号使用模型配置及失败处理规则，结论已进入规约、工程规则与回归。 |

## 4 高并发、越权和事务检查

在仓库根目录执行 **`python scripts/campus.py check`**，可一次复跑三项：同键并发提交只写一份、四个写入点中断后完整回滚、同班其他学生及外班师生访问私有提交均返回 404。三项分别给出了用例、判据与实测结果。[并发记录](reports/risk-concurrency.md) · [事务记录](reports/risk-transaction.md) · [权限记录](reports/risk-authz.md)

以下为 2026年12月3日独立安装验收数据。测试运行真实 HTTPS、鉴权和 MySQL，每档预热2秒、计量15秒，混合执行提交读取、任务读取、跨班拒绝及同键重放。[原始回执](reports/course/risk-results.json)

<!-- risk-load-table:start -->
| 并发 | 计量请求数 | 请求/秒 | p95（ms） | p99（ms） | 错误数 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 9202 | 611.8 | 76 | 93 | 0 |
| 50 | 9286 | 616.4 | 164 | 222 | 0 |
| 100 | 8534 | 564.0 | 388 | 525 | 0 |
| 200 | 9124 | 599.0 | 750 | 1038 | 0 |
<!-- risk-load-table:end -->

<!-- risk-load-summary:start -->
运行耗时139.824秒（不含首次镜像准备），计量阶段共36146次请求，错误0。MySQL与测试容器内存硬限额为1024、1536MiB，采样峰值约291、127MiB，无OOM；原有容器状态保持。
<!-- risk-load-summary:end -->

该批次采用本机小数据集与闭环负载，200并发表示200个请求执行单元。模型生成、OCR、上传及公网链路的容量仍需另测。方法与边界见 `reports/course/load-results.md`。

## 5 门禁与演示

`.github/workflows/check.yml` 在拉取请求和推送到 `main` 时触发。Ubuntu 上的 `check` 作业安装依赖后执行 `make gate`，由 `Makefile` 调用 `npm run gate`，再由 `scripts/gate.mjs` 依次运行 `check`、`audit`、`secret-scan`、`verify`。任一阶段失败，作业失败。`main` 的分支保护要求 PR 分支包含最新主干、必需的 `check` 作业通过，并获得至少一位有写权限的审查者批准，管理员也受约束。

在仓库根目录运行 `npm run gate`。2026年12月8日16:39（北京时间）的本地演示工作区中，`check`、`audit`、`secret-scan`、`verify` 四项退出码均为0，无跳过项。该回执对应当时的本地源码和环境，本报告 PR 的检查结果由 GitHub 对该提交另行生成。[本地回执](reports/course/gate-results-20261208.json) · [CI 工作流](.github/workflows/check.yml)

本仓库 PR #4 的必需检查曾失败。修订并同步主干后，同一 PR 的检查通过，随后合入。可以对照两次运行的提交和结论查验。自动批改选路保持关闭，新一轮正式 AI 质量评测仍待验。[失败运行](https://github.com/Kevcco/campus-claw-plus-restored/actions/runs/47252686125) · [通过运行](https://github.com/Kevcco/campus-claw-plus-restored/actions/runs/47288703916) · [合入记录](https://github.com/Kevcco/campus-claw-plus-restored/pull/4)

演示视频由成员提供，网盘链接与提取码列于报告开头。课堂派提交尚待完成。当前演示入口为 `https://localhost:34443/app`。录屏与复跑说明见 `reports/course/demo-plan.md`。

## 6 复盘

手机图片处理曾出现“上传成功，下一步却失败”：上传端能解码，视觉端拒绝结束标记后的24字节。修复时只处理视觉副本的合法尾部，并保留原件。旧镜像新用例退出1；修复后四组测试退出0，60份旧派生图逐字节相同。以后遇到跨服务的格式问题，应沿实际输入走完整流程，再用损坏、截断和超限文件验证边界。记录见 `reports/changes/visual-phone-repair-20261128/README.md`。
