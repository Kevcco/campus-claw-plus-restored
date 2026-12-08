# 成员分工与仓库证据

核对日期：2026年12月8日。范围：恢复仓库主干 `a271fc3e00f58eaaa927b35fc246abf7a9dbfc78` 及其保留的历史提交。以下是可定位的代表交付，不以提交数量计算个人工作量，也不把提交作者等同于手写代码者。本项目使用 Codex 辅助实现与检查。

## 张文豪

提交署名包括“张文豪”和“WenHao Zhang”，恢复仓库 PR 账号为 `zwh9617`。

| 负责内容 | 路径与代表提交 | 支撑记录 |
| --- | --- | --- |
| 身份后端、数据库迁移及作业持久任务 | `backend/internal/identity/service.go`（[637986f](https://github.com/Kevcco/campus-claw-plus-restored/commit/637986f)）、`backend/internal/assignments/worker.go`（[0857354](https://github.com/Kevcco/campus-claw-plus-restored/commit/0857354)） | [身份实现](../changes/01/implementation.md)、[任务调度与租约](../changes/05/worker-2026-11-12.md) |
| PDF/Word 解析、图片/OCR 与资料检索扩展 | `document-parser/core.py`（[36f1d1e](https://github.com/Kevcco/campus-claw-plus-restored/commit/36f1d1e)）；扫描 PDF 开发见 [fd61d48](https://github.com/Kevcco/campus-claw-plus-restored/commit/fd61d48)，后续检索接线随 [5575b9d](https://github.com/Kevcco/campus-claw-plus-restored/commit/5575b9d) 交付 | [解析组件](../changes/04E/parser-core-2026-11-13.md)、[OCR 开发](../changes/04E/ocr-pdf-development/README.md)、[RAG 检索与质量记录](../changes/rag-quality-20261201/README.md)，保留未达质量标准的结果 |
| 制定师生场景、权限、功能边界与失败处理规约及验收标准 | `openspec/changes/add-personal-model-credentials/`；[5575b9d](https://github.com/Kevcco/campus-claw-plus-restored/commit/5575b9d) 汇总个人模型规约与实现 | [早期资料规约起草与评审分工](../changes/04/spec-review-2026-11-10.md)、[个人模型交付](../changes/personal-models-20261201/README.md) |
| 学习助手与作业批阅功能开发、前后端接线 | `frontend/src/learning/Assistant.tsx`、`frontend/src/assignments/Pages.tsx`、`backend/internal/teachingskills/grading.go`；[5575b9d](https://github.com/Kevcco/campus-claw-plus-restored/commit/5575b9d)，经 [PR #3](https://github.com/Kevcco/campus-claw-plus-restored/pull/3) 交付 | [源码交付](../changes/github-delivery-20261203/README.md)、[师生实际使用流程验证](../changes/user-journeys-20261130/README.md) |
| 个人模型配置开发、账号隔离与调用接线、Docker 安装部署 | `backend/internal/assistant/personal_models.go`、`backend/internal/httpserver/personal_models.go`、`scripts/campus.py`；[5575b9d](https://github.com/Kevcco/campus-claw-plus-restored/commit/5575b9d) | [个人模型交付](../changes/personal-models-20261201/README.md)、[可移植 Docker 安装](../changes/portable-docker-20261203/README.md) |
| 有资源上限的并发、越权与事务检查 | `scripts/verify_risk.py`；[5575b9d](https://github.com/Kevcco/campus-claw-plus-restored/commit/5575b9d) | [三风险压测记录](../changes/bounded-risk-load-20261203/README.md) |
| 学生复习与同类题复测、教师活动、登录设备管理、页面样式与体验修复 | `frontend/src/learning/Review.tsx`、`frontend/src/learning/TeachingActivity.tsx`；[5575b9d](https://github.com/Kevcco/campus-claw-plus-restored/commit/5575b9d) | [师生工作流程](../changes/classroom-journeys-20261130/README.md)、[复测及活动交付](../changes/ai-reliability-20261202/README.md)、[A 方案样式](../changes/ui-a-20261201/README.md)、[课堂体验修复](../changes/trial-experience-20261203/README.md)；葛军靖后续新增的错题学情统计另列 |

## 陈云龙

提交署名为 `kevco`，恢复仓库账号为 `Kevcco`；交付记录使用“小陈 / Kevcco”。

| 负责内容 | 路径与代表提交 | 支撑记录 |
| --- | --- | --- |
| 身份基础及作业持久任务规约起草、接口与迁移边界审查 | [dcbd605](https://github.com/Kevcco/campus-claw-plus-restored/commit/dcbd605)、[e5806a9](https://github.com/Kevcco/campus-claw-plus-restored/commit/e5806a9) 中的 `openspec/changes/` 历史规约；对应准备与交接记录见右列 | [身份准备](../changes/01/preparation.md)、[作业规约交接](../changes/05/spec-review-ready-2026-11-12.md) |
| MySQL/TLS 与 HTTPS 容器接线、生产入口及镜像安全复核 | `scripts/identity-compose.mjs`、`scripts/verify-identity-wiring.mjs`；[c87d29e](https://github.com/Kevcco/campus-claw-plus-restored/commit/c87d29e) | [身份接线与验证](../changes/01/wiring-handoff-2026-11-07.md)；身份核心实现由张文豪负责，二者分别记录 |
| 统一门禁与隔离验证编排、真实作业批次证据检查 | `scripts/gate.mjs`（[e51a1ba](https://github.com/Kevcco/campus-claw-plus-restored/commit/e51a1ba)）、`scripts/verify-service-batches.mjs`（[5797173](https://github.com/Kevcco/campus-claw-plus-restored/commit/5797173)） | [统一门禁交付](../changes/10/A/README.md)、[作业批次核查](../changes/10/B/assignment-batch-2026-11-13.md) |
| 按规约衔接服务与数据库，实现资料上传、检索、原文回查与班级隔离；前端衔接和修订见下一项 | `backend/internal/materials/materials.go`、`backend/internal/mysqlstore/materials.go`、`backend/internal/httpserver/materials.go`；[636f0a4](https://github.com/Kevcco/campus-claw-plus-restored/commit/636f0a4) | [04 后端实现与联验](../changes/04/backend/implementation.md) |
| 个人资料选择的交付审查、安装升级与前端修复 | `scripts/campus.py`、`frontend/src/learning/Assistant.tsx`、`frontend/src/learning/MaterialPicker.tsx`；[f0fa368](https://github.com/Kevcco/campus-claw-plus-restored/commit/f0fa368)，属于 [PR #4](https://github.com/Kevcco/campus-claw-plus-restored/pull/4) 的后续修订 | [首轮审查与修复](../changes/assistant-material-selection-review-20261204/README.md)、[逐 PR 交付复核](../changes/project-review-20261204/README.md) |
| 报告补充 CI 执行链与主干保护说明 | `report.md`；[ab6491f](https://github.com/Kevcco/campus-claw-plus-restored/commit/ab6491f)，[PR #5](https://github.com/Kevcco/campus-claw-plus-restored/pull/5) | 对照实际 `.github/workflows/check.yml`、`Makefile`、`scripts/gate.mjs`；该项是报告补充，不据此认定其独立实现全部 CI |

## 葛军靖

提交署名为 `gjj`，恢复仓库账号为 `gjj6666`；早期终审记录明确列出该审查账号。

| 负责内容 | 路径与代表提交 | 支撑记录 |
| --- | --- | --- |
| 公共业务契约与分阶段交付、观测规约起草 | [93c5431](https://github.com/Kevcco/campus-claw-plus-restored/commit/93c5431)、[f1052f0](https://github.com/Kevcco/campus-claw-plus-restored/commit/f1052f0) 中的 `openspec/changes/` 历史规约 | [公共契约交接](../changes/00/spec-review-handoff.md)、[交付规约交接](../changes/10/spec-handoff.md)；起草、实现与终审职责分别核对 |
| 登录、班级与资料页面开发，浏览器交互和布局验证 | `frontend/src/pages/App.tsx`（[253cdf8](https://github.com/Kevcco/campus-claw-plus-restored/commit/253cdf8)）、`frontend/src/materials/Pages.tsx`（[2ff02b9](https://github.com/Kevcco/campus-claw-plus-restored/commit/2ff02b9)） | [登录页面接线](../changes/02/auth-implementation-handoff.md)、[资料页面实现](../changes/06/implementation-2026-11-11.md)、[原生缩放验证](../changes/02/final-visual-2026-11-08.md)；后续由张文豪完成的界面调整另列 |
| 复核规约与实现、检查失败路径并跟踪修复 | `reports/changes/00/ge-final-review-2026-11-05.md`；[f1052f0](https://github.com/Kevcco/campus-claw-plus-restored/commit/f1052f0) | [终审记录](../changes/00/ge-final-review-2026-11-05.md)保留审查账号、提交版本、受控失败与复测结论，区分本地失败和远端结果；后续 CI 修复见下项 |
| 可复用个人笔记与提问时选择资料 | `backend/internal/assistant/personal_materials.go`、`frontend/src/learning/MaterialPicker.tsx`；[6954d6e](https://github.com/Kevcco/campus-claw-plus-restored/commit/6954d6e)，[PR #4](https://github.com/Kevcco/campus-claw-plus-restored/pull/4) | [后续审查记录](../changes/assistant-material-selection-review-20261204/README.md)注明原始候选；该审查和后续修复由陈云龙负责 |
| 错题本、个人学情与教师学科概览 | `backend/internal/assistant/learning_insights.go`、`frontend/src/learning/Review.tsx`、`frontend/src/learning/InsightsPage.tsx`；[be8be42](https://github.com/Kevcco/campus-claw-plus-restored/commit/be8be42)，[PR #6](https://github.com/Kevcco/campus-claw-plus-restored/pull/6) | [功能与验证记录](../changes/learning-insights-20261204/README.md) |
| 第11课报告整理与依赖门禁修复 | `report.md`、`reports/course/` 见 [d995801](https://github.com/Kevcco/campus-claw-plus-restored/commit/d995801)；`package.json`、`package-lock.json` 见 [a30cde3](https://github.com/Kevcco/campus-claw-plus-restored/commit/a30cde3)；均属于 [PR #7](https://github.com/Kevcco/campus-claw-plus-restored/pull/7) | [依赖审计修复](dependency-audit-20261208.md)、[课程材料索引](README.md)；原始测试由各历史批次产生，整理报告不等于重新执行所有测试 |

## 核对方法与边界

在仓库根目录执行 `git show --format=fuller --stat <提交号>` 查看作者和文件范围，再用 `git show <提交号> -- <路径>` 阅读具体修改。以上短提交号均可在当前仓库解析，表中具体代码路径均包含在对应代表提交中；已归档的早期规约按提交中的历史位置核对。核对覆盖主干保留的三人提交历史，正文按功能和职责合并表述，不逐条罗列重复修订或交接提交。

PR #4 同时包含葛军靖的功能实现和陈云龙的审查修复，不能只按 PR 发起人归属全部改动。其他条目也按具体提交和记录拆分。早期记录中的原仓库 PR 编号保留其历史含义，本表 PR 链接均指向恢复仓库。未提交的 AI 质量改动不计为主干已交付成果。
