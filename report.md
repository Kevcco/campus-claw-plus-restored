# 项目报告 · CampusClawPlus · 第【待补】组

- 成员与分工：张文豪，本机实现与集成（`backend/`、`frontend/`、`scripts/`；授权分工见 `docs/standards/collaboration.md`）。其他成员及实际分工待补。
- 仓库：[Kevcco/campus-claw-plus-restored](https://github.com/Kevcco/campus-claw-plus-restored)。历史开发记录中的旧仓库链接保留。
- 演示视频下载地址：**待补百度网盘或北大网盘链接**。
- 使用工具：Codex 桌面端；本轮代理基于 GPT-6。支撑记录：`reports/course/`、`reports/changes/`。日期：2026-12-03。

## 1 功能

CampusClawPlus 供教师和学生使用：学生交作业，AI 给出批改建议，教师核对后发布成绩，学生查看反馈、订正和复测；答疑时可以查找本班资料并回看原文。

## 2 用 AI 写了什么，怎么检查

代码和规约由 AI 编写，全组历史产出的归属还需成员最后核对。代码、规约之外的产出如下。

| 产出 | 内容及位置 |
| --- | --- |
| 工作规则 | `AGENTS.md`、`.agents/skills/`：修改范围、测试要求、部署和资源限制 |
| 检查用例 | `backend/internal/integration/`、`frontend/tests/`：正常请求、重复提交、非法输入、越权和故障注入 |
| 审核与三查记录 | `reports/course/review-records.md`、`risk-checks.md`：查什么、判据、发现的问题和结果；原始交付记录在 `reports/changes/` |
| 压测工具与结果 | `scripts/campus.py check`、`scripts/verify_risk.py`；`reports/course/risk-results.json`、`load-results.md` |
| 检查命令编排 | `package.json`、`scripts/gate.mjs`：自动运行检查、扫描和容器验证，失败返回非零退出码 |
| 使用与交接说明 | `INSTALL.md`、`README.md`、`docs/current-version.md`、`reports/course/code-guide.md`：如何使用、当前限制和代码各部分的用途 |

七类检查的文件、命令和断言列在 `reports/course/ai-checklist.md`。无需 Node.js 时用 `python scripts/campus.py check`，与 `verify:risk` 执行同一套检查。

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

详细依据见 `reports/course/review-records.md`。前三条由程序诊断或测试发现，最后一条由持有人确认需求，再写入规则和测试。

| 手段 | 查了什么 | 判据 | 结果 |
| --- | --- | --- | --- |
| 解析器与测试 | 手机 JPEG 上传成功，但视觉处理失败 | 合法主体可读，原件不变，损坏文件拒绝 | 原因是末尾多了24字节；旧镜像新用例失败，修复后四组通过，60份历史派生图相同 |
| 助手联验与故障注入 | 助手把自己的比例尺错误记为学生薄弱点 | 记忆必须有学生本人原话作依据 | 补充来源检查；错误输出不再产生误记或虚假保存提示，正常困难表述仍可保存 |
| 漏洞扫描 | 固定镜像中的系统包 | 高危或严重漏洞非零就阻断 | 一轮扫描失败；更新受影响包后，七个扫描对象均为0，失败记录保留 |
| 持有人确认 | 个人模型失败是否切回平台密钥 | 明确报错；作业批改使用布置教师的配置 | 写入个人配置规约和 `AGENTS.md`，账号归属、失败不回退纳入回归 |

## 4 高并发、越权和事务检查

仓库根目录执行 **`python scripts/campus.py check`** 即可完成（也支持 `npm run verify:risk`）。脚本先检查本机容量，再创建隔离 MySQL 和测试容器，结束后清理；无需手动启动另一套课堂。越权场景要求同班其他学生、外班师生读不到私有提交；事务场景在四个写入点中断，要求无部分写入，同键重试可成功。两项本轮均通过。

压测运行真实 HTTPS、鉴权和 MySQL。每档预热2秒、计量15秒，持续请求各约四分之一为提交读取、任务读取、外班拒绝和同键重放；每档另做一次并发首次提交，检查四张关联表各只增加一行。

<!-- risk-load-table:start -->
| 并发 | 计量请求数 | 请求/秒 | p95（ms） | p99（ms） | 错误数 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | 9202 | 611.8 | 76 | 93 | 0 |
| 50 | 9286 | 616.4 | 164 | 222 | 0 |
| 100 | 8534 | 564.0 | 388 | 525 | 0 |
| 200 | 9124 | 599.0 | 750 | 1038 | 0 |
<!-- risk-load-table:end -->

<!-- risk-load-summary:start -->
命令总耗时139.824秒（镜像准备好后的运行），计量阶段共36146次请求，错误为0。MySQL与测试容器的内存硬限额分别为1024、1536MiB，采样峰值约291、127MiB；无OOM，结束后原课堂8个运行容器及123个停止容器状态不变。此轮吞吐约564—616请求/秒，不据此推断最大容量。
<!-- risk-load-summary:end -->

这是本机小数据集的闭环压测，客户端和服务共用受限容器。200并发指同时发请求的执行单元，不是200个独立账号；未测试模型生成、OCR、文件上传或公网链路，也没有测出系统的最大容量。方法、每档判据与完整结果见 `reports/course/load-results.md`。

## 5 门禁与演示

`.github/workflows/check.yml` 在拉取请求和推送到 `main` 时触发。Ubuntu 上的 `check` 作业安装依赖后执行 `make gate`，由 `Makefile` 调用 `npm run gate`，再由 `scripts/gate.mjs` 依次运行 `check`、`audit`、`secret-scan`、`verify`。任一阶段失败，作业失败。`main` 的分支保护要求 PR 分支包含最新主干、必需的 `check` 作业通过，并获得至少一位有写权限的审查者批准，管理员也受约束。PR #4 的初次检查失败，修订并同步主干后通过，随后合入 `229f026e`。 [失败记录](https://github.com/Kevcco/campus-claw-plus-restored/actions/runs/47252686125) · [合并前通过记录](https://github.com/Kevcco/campus-claw-plus-restored/actions/runs/47288703916)

原课堂最近一次完整检查使用 `npm run gate`：check、audit、secret-scan、verify 全部退出0，耗时658.648、13.109、146.922、691.324秒；依据为 `reports/changes/trial-experience-20261203/final-gate.json`，前两轮失败保留。上节三风险数据来自独立安装批次，不能代替整站门禁。自动选择批改方式仍关闭，新正式AI质量评测尚未完成。

三分钟录屏按 `reports/course/demo-plan.md`：简短介绍，实际运行命令并快进等待，再展示学生提交、教师核对发布和学生查看反馈。页面入口 `https://localhost:32821/app`，更新后按 Ctrl + F5。视频尚未上传，课堂派第11课尚未提交。

## 6 复盘

手机图片处理曾出现“上传成功，下一步却失败”：上传端能解码，视觉端拒绝结束标记后的24字节。修复时只处理视觉副本的合法尾部，并保留原件。旧镜像新用例退出1；修复后四组测试退出0，60份旧派生图逐字节相同。以后遇到跨服务的格式问题，应沿实际输入走完整流程，再用损坏、截断和超限文件验证边界。记录见 `reports/changes/visual-phone-repair-20261128/README.md`。
