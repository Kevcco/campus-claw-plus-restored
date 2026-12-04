# 本机验收 · 2026-11-25

## 后续视觉修订

按用户最新反馈移除历史栏独立箭头按钮，只保留拖动条，支持左右键和 Enter/空格收放。设置页改为讲解偏好、技能与工具、学习记忆三个分区；保存放在右上角，宽屏提示词与学习资料并排、技能与工具并排，手机单列。切换分区保留尚未提交的编辑。

当前前端更新为 `campus-chat-interaction-v2:frontend`。TypeScript/构建及当前 HTTPS 教师、学生浏览器验证通过，覆盖分区切换草稿保留、保存刷新、无箭头拖动/键盘恢复与桌面/窄屏无溢出。截图新增 `*-settings-preferences.png`、`*-settings-mobile.png`、`*-settings-memory.png`。本次仅前端修订，沿用上一轮后端权限证据，不重复宣称后端复验；无付费调用。

以下为首轮实现记录，按钮相关描述属于修订前历史。

当前课堂入口：https://localhost:32821/app/assistant 。沿用当前课堂的数据与账号；本轮没有新建或升级数据库，没有付费模型调用，没有暂存、提交或远端操作。

## 已实现

- 消息区域独立滚动，输入框留在可用窗口底部；历史栏支持左拖收起、右拖恢复、按钮与键盘左右键。窄屏默认收起。
- 实时回答与历史回答统一支持 Markdown 标题、加粗、列表、引用、表格和代码块。代码可复制，原始 HTML 不执行，不安全链接不可点击，远程图片不自动加载。
- 技能库支持 UTF-8 的 SKILL.md、Markdown、TXT、JSON 与含 SKILL.md 的 ZIP，预览可改名，确认后原子保存。同名、超长、损坏压缩包等拒绝且保留已有技能。ZIP 仅导入说明，不运行附属脚本。
- 助手设置直接勾选本人技能和 MCP 工具，保存后用于后续消息；导入默认未配备。当前助手对应本人在当前班级的个人配置，适用于该范围内的会话。

## 验证结果

1. OpenSpec 严格校验通过，前端 TypeScript 与构建通过，生产依赖审计零漏洞。
2. `node --test frontend/tests/skill-import.test.mjs`：3 组通过，包含五种格式、路径穿越、损坏 ZIP、解压输出上限、无效 UTF-8、重复名称及容量限制。
3. 固定工具链容器内 `go test ./internal/assistant ./internal/httpserver` 通过。
4. `node scripts/verify-assistant-local.mjs`：独立 HTTPS/MySQL 验证通过（63.53 秒），包含大于旧 400 字限制的技能保存、已配备/未配备模型上下文、教师与学生及跨班归属、工具启停；版本 9 独立备份恢复通过，测试容器与网络清理完成。模型使用替身。
5. `scripts/verify-learning-browser.py`：真实 Firefox + 本机接口夹具通过流式加粗、取消、历史读回、出处、原有教师审阅及学生订正流程。同步修正旧测试对“刷新后编辑框自动打开”的过时假设，改为实际打开卡片编辑；保留原值断言。
6. `python scripts/check_assistant_interaction.py`：当前 Docker HTTPS 的教师和学生两种身份均通过。验证导入预览、默认未配备、勾选保存刷新、测试技能删除、拖动/键盘/按钮收放、代码复制与安全 Markdown；1500×950 与 390×844 均无横向溢出，长回答滚动时输入框保持窗口底部。Markdown 恶意文本为浏览器响应夹具，没有写入历史，没有调用模型。

截图位于 `output/classroom-local/interaction/`，包括两种角色的 `equipment`、`markdown-fixture`、`collapsed-fixture`、`mobile`。已逐张抽查桌面 Markdown、手机真实历史及学生配置页面。

## 运行状态与范围

已部署 `campus-chat-interaction-v1:frontend` 与 `campus-chat-interaction-v1:backend`，当前课堂八个服务健康。最终运行摘要见同目录 `local-result.json`。

途中 Docker 引擎返回 500，WSL 停滞，首轮集成检查因此未通过。停止卡住的 Docker Desktop 进程并重新启动后恢复；未重置、删除 Docker 数据或预算账本。首次页面检查还发现旧 `align-items:start` 阻止对话区拉伸，已修正并复验。上述失败不作为通过证据。

本轮为该变更的本机专项验收，不宣称重新执行整站完整门禁、模型质量评测或性能评测。
