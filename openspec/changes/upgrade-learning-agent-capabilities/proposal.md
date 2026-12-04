## Why

当前个人技能主要是注入提示文本，MCP 新服务仅支持课堂内网规定地址，助手每轮最多选择一个工具；已有入口容易让人误以为具备完整技能包、外部服务和多步执行能力。需要把技能、工具和助手组织成可理解、可试用、可追溯的同一条使用流程，同时保留师生个人空间隔离。

## What Changes

- P0：技能库与工具库继续分开，卡片显示用途、例题、权限及可用状态；助手设置只管理当前助手装备，提供“测试这个能力”。保留学生 S1/S2/S3、教师加 S6 和 M1/M2 默认配置。
- P0：技能由纯文本升级为版本化技能包：说明、适用场景、步骤、输出要求、示例及受限参考资料。兼容旧文本、Markdown、JSON 和 ZIP，导入前预览，不执行包内任意脚本。
- P1：接入外部 HTTPS MCP 服务，首期支持无认证和服务端保存的 API Key/Bearer；发现工具、连接测试、逐项启用、失效修复形成完整向导。保留现有课堂内网服务，明确不支持的协议及认证方式。
- P1：助手按需选择技能，允许在有界执行中连续调用多个只读工具，展示实际调用、引用和失败原因；普通问题直接回答，课程问题优先使用授权资料。预算、取消、撤权和失败占用保护逐步生效。
- P1：把对话与已发布错题反馈形成的薄弱点关联到可查看、纠正、遗忘的记忆；明确来源、版本和“不等于已掌握”。
- P0/P1：统一宽屏布局、输入框、表单、卡片和工具状态；会话仍是助手主界面，设置独立页面。**BREAKING（规约层）**：更新旧前端规约中最大 1120px 正文和旧品牌样式限制，以当前课堂主题为基础，按任务布局使用宽屏。

## Capabilities

### New Capabilities
- `skill-packages`: 在已有个人技能之上增加结构化包、版本、导入资源和试运行，不重建个人空间能力。
- `external-mcp-connections`: 在已有课堂 MCP 之上增加外部连接生命周期与凭据隔离。
- `agent-execution`: 在已有个人助手之上增加多步执行、能力快照与证据化记忆联动。

### Modified Capabilities
- `frontend-foundation`: 更新 FEF-07 的视觉约束，沿用已有加载、错误、可达性及凭据边界。

## Impact

主要涉及 `frontend/src/learning/`、`backend/internal/assistant/`、`backend/internal/classroommcp/`、`backend/internal/httpserver/personal_agent.go` 和个人工作空间存储；新增版本化接口、增量迁移与连接秘密存储。实现以现有 `personalize-learning-workspace`、`extend-personal-classroom-agent`、`improve-assistant-interaction-and-skill-import` 的已交付能力为基线，新增需求不重复宣称它们尚未实现；这些未归档能力应在同步主规约时一起核对。

检索算法及正式 RAG 质量改进仍归 `evaluate-and-improve-rag-quality`；本变更负责助手如何调用及展示结果，不替它宣称达标。仅本机提案，课程报告、代码 apply、部署和付费调用均未执行。整体次序见 [审阅总览](review-plan.md)。
