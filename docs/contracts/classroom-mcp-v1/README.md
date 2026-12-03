# 课堂工具的本机接入

本机候选基于 [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 的 JSON 响应模式。独立服务使用 `POST /mcp` 进行初始化、确认、发现和调用，`GET /health` 返回简单健康状态。MCP 端点要求有效 Bearer，未开放服务器推送流的 GET 返回 405。初始工具只接收 `question`，目录、结果和错误按 [MCP 工具合同](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) 封装。

部署叠加 `compose.assistant.yaml` 与 `compose.classroom-tools.yaml`，在已准备 07A、05、08 表的隔离库上由 `--classroom-tools` 启用。其余入口沿用默认装配。私有部署字段如下。

| 键 | 用途 |
| --- | --- |
| `MCP_PRIVATE_DIR` | 包含 `mcp.env` 的私有目录 |
| `MCP_TOKEN` | 私有文件中注入的 32 字节随机值，以 64 位小写十六进制编码 |
| `MCP_NETWORK_SUBNET` | 当前 Compose 项目独占的内部工具网络范围 |
| `MCP_SERVICE_IP` | 网络内 `mcp` 的精确 IPv4 地址。对本机独占 /24 工具网使用末位 .254，避开 Docker 从低位开始的动态地址分配 |
| `MCP_ENABLED_CLASS_ID` | 当前部署启用工具的班级 ID |

09 可在本人会话调用 `POST /api/v1/conversations/{id}/tools/check-arithmetic-step`，请求体只有 `question`。宿主校验会话所有者、当前班级和工具清单，再调用独立服务。结果有一个 `type: "text"` 的内容项和布尔值 `isError`。输入格式错误时返回输入指导，越权、非法请求或工具不可用时返回公共错误。工具服务停止不影响普通会话和资料。

例如输入 `1 ÷ 2 = 2/4` 会核对这一步是否成立。工具无账本、不调用模型、也不会把算式正文写进授权日志。宿主目前记录结构化日志，为 10 的服务观测保留请求标识和可信归属。

`node scripts/verify-assistant-local.mjs --classroom-tools` 在新建的独立工具网络和 MySQL 测试环境验证这些边界。

在上述叠加之后追加 `compose.audited-classroom.yaml`，可用 `--audited-classroom` 同时启用公共审计。候选启动须先离线安装 07A、05、08 和公共审计表。新增审计记录覆盖评分标准创建、成绩读取、人工复核保存、发布、订正读取及保存。审计库不可写时，受保护的写入事务整体回滚，授权读取在持久告警可写时仍可返回。工具授权继续使用专用结构化日志。 [部署演练](../../../reports/changes/10/B/README.md)
