# 审核记录 02 · 助手把自己的错误记成学生薄弱点

**证据时间**　2026 年 11 月 30 日。依据真实师生联验、代码分析和故障注入记录整理。

## 审核手段

**类别　AI 自审与脚本**

真实助手联验先发现异常。AI 自审追查记忆归属逻辑，再用隔离的 HTTP 与 MySQL 测试脚本注入同类模型输出，核对回答、数据库学习记录和前端保存回执。

## 审核对象

助手把比例尺说错后，学生指出了错误。系统曾将助手的错误归到学生名下，生成了错误的学习薄弱点。这一审核定位在 `personal_agent.go` 的本人学习证据校验。

## 通过判据

- 保存学习薄弱点时，应有学生本人明确表达困难的原话。
- 助手自己的错误、学生转引他人的话以及教师对班级情况的描述都不能作为该学生的薄弱点。
- 保存提示与实际持久化一致。学生主动说明困难的正常场景仍能保存。

## 实际结果

修复后，注入错误的场景仍完成回答，数据库中没有新增误归因记录，页面也没有显示保存成功。正向困难表述通过回归。复跑入口为仓库根目录的 `node scripts/verify-assistant-local.mjs`，其中 `assistant_error_memory` 校验本项反例。

## 核验证据

- [原始师生联验回执](changes/user-journeys-20261130/README.md)
- [隔离回归结果](changes/user-journeys-20261130/mysql-regressions.json)
- [助手执行回归用例](../backend/internal/httpserver/agent_workspace_mysql_test.go)
- [记忆归属校验实现](../backend/internal/httpserver/personal_agent.go)
