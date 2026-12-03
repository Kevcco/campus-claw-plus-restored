# 07A 本机会话与生成

视觉完整合同见[视觉扩展](../visual-grading-v1/README.md)。`VISION_APPROVED_PROFILE_SHA256`须与镜像内`vision-profile.json`字节一致，缺失或限额/价格漂移均拒绝启动。助手设置的`visual_mode=vision`只对本人会话附件生效，与作业方式分别保存。

视觉能力为单独可选扩展，见 [Qwen3-VL-Plus 配置](qwen3-vl-plus.profile.json)。仅网关注入私有 `VISION_API_KEY`、`VISION_BASE_URL` 和 `VISION_ENABLED=true`；后端通过 `VISUAL_GRADING_ENABLED=true` 启用已追加迁移的作业功能。原文字与向量配置不变。私有视觉请求携带授权页图的 file_id/page/SHA256/base64，最多12页，每页200万像素，累计60秒。发送前重新检查学生、教师、班级和任务租约权限；响应页码必须来自本次输入。系统DNS配合固定百炼主机TLS已通过Docker内官方最简请求验证，不接收用户上游URL、不跟随重定向、不自动重发未知计费请求。自动模式仅在 `VISUAL_GRADING_AUTO_APPROVED=true` 且完成质量对照后开放。

[OpenAPI](openapi.json)和[JSON Schema](assistant.schema.json)定义了四个可选操作。先用空请求体调用 `POST /api/v1/conversations`，服务端将新会话绑定到当前账号和班级。提交消息需要同一个会话 ID 和由客户端生成的消息编号。中断时按已有轮次 ID 查询已保存的结果。首期引用走 04 已验的关键词资料检索和原文回查。

使用隔离项目时，先准备并验证现有版本 9 数据库。显式运行 `identity-admin assistant-install` 安装会话和轮次两张附加表。服务端以 `--assistant` 启用四个接口。普通入口沿用原版本 9 安装流程。

本机替身验收使用以下入口。

```text
node scripts/check-assistant-contract.mjs
node scripts/verify-assistant-local.mjs
python -B -m unittest test_generation test_budget
```

Python 命令在 `model-service` 目录内执行。HTTPS 与 MySQL 测试只连接脚本创建的独立网络和临时数据库。备份从测试库 `idf_test_0` 恢复到单独的 `idf_test_1`。

生成制品在已有七服务环境上叠加 `compose.assistant.yaml`。用 `node scripts/prepare-assistant-gateway.mjs` 得到 `ASSISTANT_GATEWAY_CONTEXT`。 `ASSISTANT_PRIVATE_DIR` 指向运行时私有目录，包含 `generation.env` 和 `profile.json`。在开通前核对指定模型、供应商、价格和许可的输入输出容量。

| 配置 | 约束 |
| --- | --- |
| `GENERATION_API_KEY` | 仅注入网关。使用生成配置自己的运行时密钥 |
| `GENERATION_APPROVED_PROFILE_SHA256` | `profile.json` 的精确 SHA-256。网关验证摘要后读取配置 |
| `model` | 本机已有生成配置的 `deepseek-flash` |
| `max_input`、`max_output` | 每次生成的预留输入和输出 token 上界 |
| `input_units_per_million`、`output_units_per_million`、`cache_hit_units_per_million` | 每百万 tokens 的峰值估算，单位为微元 |

网关经项目已有的受信 DNS 连接解析 DeepSeek，校验固定域名的地址链及公网地址，并验证 `https://api.deepseek.com/chat/completions` 的 TLS 主机身份。转发前在共享的 20 元账本中持久预留。结算按真实用量和峰值价格保守估算，美元按 10 元预算折算。没有完整用量时保留预留。联验前核对当前供应商单价。[DeepSeek 配置](deepseek-flash.profile.json) · [官方价格](https://api-docs.deepseek.com/quick_start/pricing/) · [流式接口](https://api-docs.deepseek.com/api/create-chat-completion/)

教学生成在主 DNS 的连接失败或超时后可以访问固定备用 `223.5.5.5`，并验证 `dns.alidns.com` 证书和同一 DeepSeek 域名的公网地址链。证书验证错误与无效 DNS 答案直接拒绝。每个 DNS 连接最多 2 秒，沿用原单轮生成总期限。资料向量网关使用原解析路径。
