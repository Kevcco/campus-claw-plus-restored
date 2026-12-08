# 知识点定向复练验收

本地分支为 `codex/mistake-notebook-insights`，基线提交为 `be8be4215948872fbbf034e9a763540bb8b8b761`。以下操作在隔离的测试班级和临时数据库中执行。

候选工作树包含 45 个相对基线有变动的源码、契约和测试文件，合计 SHA-256 为 `70e75a0429740ed6eba356f8ead69c8567b6fad85016168c3f0990a26bd39075`。计算时合并 `git diff --name-only HEAD` 与 Git 未忽略的新文件，排除 `openspec/`、`reports/`，按相对路径排序。逐文件将路径、一个 NUL 字节、文件 SHA-256 小写十六进制及 LF 拼接，再对整体取 SHA-256。

## 从教师布置到学生回看

1. 教师打开「教学活动 → 学科概览」，选择最近 7 天或 30 天、学科和已标注的知识点，点击「为该知识点安排复练」。测试样本有 21 名候选人，分两页显示，其中一名学生的两条扣分依据归在同一人名下。
2. 勾选学生，手写一至两道题及评分标准，填写截止时间。也可选择本班已就绪的讲义生成建议，查看所用摘录后再编辑。在名单或扣分依据发生变化时，系统拒绝发布并提示需要复核的学生，题目保留在编辑页。
3. 被选学生从作业列表或本人原错题进入练习并提交。教师在作业详情看到进度变为「已提交待发布反馈」。教师保存评分草稿后，学生读取反馈仍得到 404。教师发布后，学生能看到自己的作答、分数和反馈，进度变为「已有发布反馈」。
4. 使用同班未选学生和外班身份直接访问同一资源，验证作业、关联记录和反馈的 404。撤回原题反馈后，原错题入口不再展示旧内容，已发布的复练反馈仍可打开。

## 可复跑的验证

| 检查 | 证据 |
| --- | --- |
| OpenSpec 与接口契约 | `npm run check:spec` 对 43 项规约进行了严格校验。`npm run check:contracts` 执行了 64 项测试，包括复练字段、角色、幂等和错误示例。均退出 0。 |
| 真实 HTTPS、MySQL 与恢复 | 从仓库根目录运行 `node scripts/verify-assistant-local.mjs`，退出 0。重点子项为 `targeted_practice`、`targeted_practice_HTTP_lifecycle` 和 `targeted_assignment_visibility_and_replay`。原脚本还把临时库恢复到独立库，按字段比较草稿、作业范围、接收人、扣分来源和生成请求五张表。日志为 `output/practice-integration/mysql-acceptance.log`。 |
| 发布事务 | 在七个写入点分别制造中断，确认没有留下已发布作业。两次并发发布得到同一作业编号，只生成一套评分标准和一份名单。同键改版本被拒绝。 |
| 模型输入与故障 | HTTPS 测试使用可记录请求的模型替身。输入包含出题指令、知识点与已选择的讲义摘录。测试核对字段，并验证来源过期、并发编辑、模型不可用和结果未知时的行为。模型消息构造另在 `model-service` 下运行 `python -m unittest test_answer_reliability`，6 项通过。未调用付费模型。 |
| 浏览器交互 | `frontend/tests/practice-browser.mjs` 使用 Chromium 加载实际前端，HTTP 响应使用合成数据。1440 和 360 像素视口均验证空草稿恢复、生成后编辑、409 后保留输入、原题和复练互相跳转，以及原反馈撤回后打开复练反馈。截图和结果位于本地 `output/practice-browser/`。 |
| 前端与来源绑定 | `npm run check:frontend-auth` 通过 135 项测试；启用 `CAMPUS_LEARNING_UI=1` 的生产构建通过。`npm run check:identity-wiring` 通过 76 项。 |

两题评分、已过截止时间、第二题缺少评分标准、同班其他教师访问和草稿作者切班均已在同一隔离库验证。复练前后逐列比对原反馈和接收学生的自主复测记录，结果一致。

## 发布前仍需处理的检查

`npm run gate` 在现有模型预算目录权限测试中退出 1。日志中的 `normal-0` 未能在 Windows 设置测试目录的私有 ACL。整仓门禁按规则终止，未进入后续 `verify` 阶段。将同一组 12 个原始文件按 SHA-256 核对后，在允许设置 ACL 的用户临时目录重跑该组件，10 项通过；移除校验的反例退出 1，恢复后退出 0。两次结果分别在 `output/practice-integration/gate-release.log` 和 `output/practice-integration/budget-acl-host.log`。

单独运行 `npm run audit` 退出 1。固定的 Node 审计环境报告现有根依赖树有 2 项高危和 1 项低危，涉及 `cross-spawn`、`@fission-ai/openspec` 和 `minimatch`。本次变更没有调整依赖清单或锁文件。发布前应单独评估依赖升级，在具备所需文件权限的环境重跑整仓门禁。

数据库和浏览器原始输出位于受 Git 忽略的 `output/`。本目录下的 `before/` 与 `historical-current-bindings.json` 供既有来源指纹回归使用。

最终工作树的数据库与恢复输出见 `output/practice-integration/mysql-verified.log`。固定 SHA-256 校验的 Gitleaks 检查使用原命令 `npm run secret-scan`，最终输出见 `output/practice-integration/scan-acceptance.log`。
