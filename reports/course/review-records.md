# 四条审核记录

以下按历史证据整理，不冒充本轮重新执行了全部历史模型调用。前三条为机器发现和验证，第四条为持有人明确确认的需求，确认内容已转为规则和回归。

## 1 手机 JPEG 原件可读，但视觉处理拒绝

- **手段**：真实上传链路诊断、解析器检查与脚本反例。
- **对象**：1440×1080、110444 字节的 JPEG；结束标记后有 24 字节应用数据。上传端 Go 解码接受，视觉严格解析拒绝。
- **判据**：主体合法的图片可以进入视觉副本处理；原件字节保持；不得接受截断、拼接或超过限制的尾部。
- **结果**：在旧镜像跑新增用例退出 1；按 JPEG 标记结构处理副本尾部后，四组原生测试退出 0。0/24/4096 字节尾部接受，4097 拒绝；伪 EOI、截断和拼接反例保留。60 份旧派生图逐字节一致。
- **文件**：`document-parser/test_visual_pages_process.py`，实现为 `document-parser/visual_pages_process.py` 中的 `render` 路径；具体反例为 `test_phone_jpeg_trailer_and_corrupt_boundaries`。
- **原始记录**：[手机图片修复回执](../changes/visual-phone-repair-20261128/README.md)。四份真实视觉调用、历史60份免费重渲染和本轮报告整理是不同活动，不混算模型费用或质量样本。

## 2 助手将自己的错误记作学生薄弱点

- **手段**：真实助手联验发现问题，AI 分析归属逻辑，HTTP/MySQL 脚本强制注入错误模型输出。
- **对象**：助手曾把比例尺说错，之后将该错误写入学习记忆。不是学生本人承认不会。
- **判据**：学习记忆必须具有用户本人表达困难的原话证据；引述、助手自己的错误以及教师描述班级情况不能成为本人的薄弱点。
- **修改**：`backend/internal/httpserver/personal_agent.go` 中 `learnerMemoryEvidence` / `learnerRoleMemoryEvidence` 校验来源；保存回执对应实际持久化结果。
- **结果**：错误输出仍可完成正常回答，但不能产生错误学习记录或虚假的保存回执；正向困难表述保持可保存。
- **用例与复跑**：`backend/internal/httpserver/agent_workspace_mysql_test.go` 中 `assistant_error_memory`；`node scripts/verify-assistant-local.mjs`。纯函数反例还见 `planner_skill_selection_test.go`、`role_memory_test.go`。
- **原始记录**：[师生旅程回执](../changes/user-journeys-20261130/README.md)。本轮该隔离 SQL/HTTPS 套件已通过；不把替身注入称为新真实模型质量评测。

## 3 固定镜像仍被新漏洞库阻断

- **手段**：完整门禁中的制品漏洞扫描。
- **对象**：本轮前端运行镜像中 BusyBox 系列三个包、OpenSSL 两个包；共 5 条 HIGH 包记录，涉及 CVE-2026-140044 和 CVE-2026-107494，不能称为五个不同 CVE。
- **判据**：准确制品 HIGH/CRITICAL 必须为 0；扫描失败直接阻断交付，不复用其他摘要的成功结果。
- **修改**：BusyBox 1.37.0-r31 → r32；OpenSSL 3.5.9-r2 → 3.5.10-r0。四个运行时同步构建输入，保留原归档，修正 Dockerfile 换行与默认构建目录绑定。
- **文件**：`docs/contracts/frontend-system-security-20261202.json`、`docs/contracts/ocr-v2/system-security-20261202.json`；`frontend/Dockerfile`、`document-parser/Dockerfile`、`model-service/Dockerfile`。
- **结果**：gate-v2 的 verify 失败；gate-v3/v4 的合同与构建绑定失败继续保留；最终 gate-v5 同源四阶段通过，七个交付扫描对象 HIGH/CRITICAL 均为 0。
- **证据**：[失败回执](../changes/retire-optional-workspaces-20261202/gate-v2.json)、[最终回执](../changes/retire-optional-workspaces-20261202/gate-v5.json)、[准确制品扫描摘要](../changes/retire-optional-workspaces-20261202/images.json)。修复前完整扫描 JSON 曾被后续工具覆盖，此处保留的是当时读取的发现说明及失败回执，不声称有独立保存的原始完整漏洞报告。

## 4 持有人确认个人模型的失败与归属规则

- **手段**：本次会话中持有人给出的已确认范围；这是需求意图确认，不是假定某位成员审查了全部代码。
- **确认内容**：“启用个人配置后，调用失败必须明确报错，不得偷偷回退平台密钥”；“作业自动批改使用布置作业教师的配置”。
- **判据**：学生本人对话/看图按本人配置，作业批改按布置教师；失败不换平台密钥，不借用另一账号；密钥加密、响应只掩码，向量须兼容既有索引。
- **规则位置**：`openspec/changes/add-personal-model-credentials/specs/personal-model-configuration/spec.md`；本次在 `AGENTS.md` 增加七类清单入口和已确认的两条规则索引，方便后续执行。
- **实现/回归**：`backend/internal/assistant/personal_gateway.go`、`personal_jobs.go`、`personal_models.go`；`backend/internal/httpserver/personal_models_mysql_test.go`。复跑 `node scripts/verify-assistant-local.mjs`，包括凭据路由、撤权与用量场景。
- **已有结果**：[个人配置交付回执](../changes/personal-models-20261201/README.md) 记录真实调用归属与失败不回退；本轮隔离 SQL/HTTPS 回归通过。未经确认的其他成员分工仍待补，不以该确认代替。
