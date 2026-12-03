# CampusClawPlus 代码导读

核对日期：2026-12-03；针对当前本机工作区，不把旧 README 阶段说明当成现在的实现。先读根目录 [report.md](../../report.md) 了解项目目标，再用本文找代码。当前能力和限制见 [当前版本](../../docs/current-version.md)。

## 1 先理解系统如何分工

浏览器负责让师生填写、查看和操作；Go 后端负责判断谁能操作、状态能否变化、数据如何写入；MySQL 保存业务事实；Python 服务负责文件处理和模型调用。AI 给出建议，教师确认发布后的结果才是学生读取的成绩。

```mermaid
flowchart TD
    U[师生浏览器 / React] --> F[frontend / HTTPS与静态页面]
    F --> B[backend / Go接口与后台任务]
    B --> D[(MySQL / 账号、资料、作业、会话)]
    B --> P[document-parser / 文档解析]
    B --> O[document-ocr / OCR与页图处理]
    B --> G[model-gateway / 模型适配、超时、费用]
    G --> M[外部对话、视觉、向量模型]
    G --> L[(SQLite预算账本)]
    B --> T[mcp与units / 受控工具服务]
```

本机默认有 **8 个常驻服务**：frontend、backend、mysql、document-parser、document-ocr、model-gateway、mcp、units。`admin` 是离线初始化/迁移工具，不是第九个常驻服务。服务数、代码目录数和镜像扫描对象数不是一回事：两个工具服务可以复用制品，离线工具也可能需要扫描。

新安装使用 `scripts/campus.py`：生成配置和账号，再调用 Docker 构建和启动。`portable_support.py` 控制构建、内存和超时清理；`portable_images.py` 校验并复用官方基础镜像。新安装的 `model-service/personal_main.py` 只处理个人模型凭据，不使用上图中的平台预算账本。操作步骤见 [INSTALL.md](../../INSTALL.md)。

## 2 仓库根目录分别是什么

| 位置 | 内容 | 什么时候看 |
| --- | --- | --- |
| `frontend/` | React 页面、TypeScript 状态与 API 客户端、CSS、前端测试和 Nginx 镜像 | 修改界面、交互、文案、布局 |
| `backend/` | Go HTTP 服务、业务逻辑、SQL、任务处理、命令行工具和测试 | 修改权限、业务状态、数据或接口 |
| `document-parser/` | Python 文档解析、图片/PDF 处理、OCR 服务及其测试 | 排查附件无法识别、页图错误、解析超时 |
| `model-service/` | Python 模型网关、供应商适配、个人配置、预算账本 | 排查模型请求、超时、费用或凭据路由 |
| `openspec/` | 主规约、变更提案、设计、任务及历史归档 | 先确认需求、场景和实施范围 |
| `docs/contracts/` | 机器校验的合同、构建来源、版本和安全约束 | 接口/依赖/镜像/迁移发生变化时 |
| `docs/standards/` | 前端、测试、安全、部署、协作约定 | 确认应遵守的工程规则 |
| `reports/changes/` | 各批次验收、失败、质量和恢复证据 | 核实“做过什么、通过什么、没通过什么” |
| `reports/course/` | 本次课程报告支撑与代码说明 | 交作业、答辩和阅读项目 |
| `scripts/` | Node/Python 检查、构建、部署、扫描和验收编排 | 找 npm 命令实际执行的内容 |
| `deploy/`、`compose.yaml` | 服务定义、镜像构建与部署输入 | 理解服务如何组合、网络和持久化关系 |
| `output/` | 运行时生成文件、隔离验收环境、私有凭据、备份和账本相关资料 | 本机运行排错；不得整体公开或随意清空 |
| `.agents/skills/`、`AGENTS.md` | AI 协作流程与项目已确认规则 | 指导后续自动修改，防止重复询问或越界 |
| `.github/workflows/` | CI 编排定义 | 看远端自动检查怎么配置；文件存在不证明当前远端跑过 |
| `apitest/` | 当前主要是 UI 样例证明脚本 | 不要套用示例里的 `apitest/cases/`，本仓库核心接口测试在 Go 中 |
| `tooling/` | 工具链辅助和兼容实现 | 工具安装、构建或规约校验异常时 |
| `Makefile`、`package.json` | check/audit/verify/gate 等命令入口 | 找可复制执行的检查命令 |
| `backend/vendor/`、`node_modules/` | 第三方依赖 | 不作为本组业务模块逐个修改 |

`openspec/changes/` 中仍有目录，不等于功能未实现；本项目存在本机已交付但按要求不归档的变更。判断状态应同时读任务、最近交付记录和当前代码。历史失败也不会因为后来成功就删除。

## 3 前端：用户看到的页面

技术是 **React + TypeScript + esbuild**。构建入口为 `frontend/build.mjs`，不是 Vite。页面入口依次看 `frontend/src/main.tsx`、`frontend/src/pages/App.tsx`。`CAMPUS_LEARNING_UI` 控制课堂界面的构建选择，随意采用默认构建可能得到不同入口；本机课堂应使用既有部署流程。

| 目录/文件（相对 `frontend/src/`） | 职责 |
| --- | --- |
| `pages/App.tsx`、`pages/WorkspaceHome.tsx` | 路由、角色导航、学习/教学工作台 |
| `auth/` | 登录 API、登录保持策略；`SessionSettings.tsx` 显示当前有效期和退出其他设备，不再列历史设备 |
| `components/ExperienceAccounts.tsx` | 可选本机四账号入口，向后端提交固定别名，不持有账号密码 |
| `learning/math.ts`、`learning/Answer.tsx` | 数学分隔符兼容、安全 Markdown/公式渲染及本地字体，保留代码内容 |
| `api/`、`shared/`、`components/` | 通用请求、共享类型/工具及复用控件 |
| `materials/` | 资料列表、目录、搜索入口及资料客户端合同 |
| `documents/`、`ocr/` | 文档解析结果、OCR 草稿及相关查看交互 |
| `semantic/` | 语义检索客户端和教师索引维护；`IndexPanel.tsx` 是维护界面 |
| `assignments/Pages.tsx`、`Files.tsx`、`Transcription.tsx` | 作业页面、附件、转录展示/编辑；`client.ts` 发请求 |
| `learning/Assistant.tsx`、`HistoryPanel.tsx`、`stream.ts` | 助手聊天、会话历史、逐步显示的响应事件 |
| `learning/AnswerEvidence.tsx`、`evidence.ts` | 回答引用、原文版本和依据提示 |
| `learning/Feedback.tsx`、`FeedbackQueue.tsx`、`batchReview.ts` | 教师批阅、发布队列和批量操作结果 |
| `learning/VisualGrading.tsx`、`GradingReliability.tsx` | 原图批改建议、风险和分数对照；展示提醒不代表模型质量通过 |
| `learning/Review.tsx`、`RecheckPanel.tsx`、`rechecks.ts` | 学生跨作业复习、同类题作答和复测结果 |
| `learning/PersonalSettings.tsx`、`PersonalModels.tsx` | 助手设置、三类个人模型保存/测试/启停/删除；页面只拿掩码 |
| `learning/SkillImport.tsx`、`SkillDetails.tsx`、`AssistantEquipment.tsx` | 技能导入、版本、查看、装备和试用 |
| `learning/ExternalConnections.tsx` | 外部工具连接及发送确认相关交互 |
| `learning/TeachingActivity.tsx` | 教师授权范围内的活动统计和明细；成功率是任务完成率 |
| `learning/client.ts`、`workspace.ts` | 上述课堂页面共用的请求与数据结构 |
| `workspace-a.css`、`components/role-copy.ts` | A“极简效率”视觉规则及师生用语 |
| `samples/` | 样例内容；由构建/测试检查与生产包隔离 |

前端隐藏一个按钮不是权限控制。真正的用户归属、班级范围和状态判断仍由后端执行。前端也不能根据本地显示值直接决定最终成绩。

## 4 Go 后端：接口、规则和存储

### 启动与命令

`backend/cmd/server/main.go` 读取配置、建立日志和生命周期，选择对应运行模式。`internal/runtimeapp/app.go` 组装课堂服务及后台任务；`internal/identityapp/app.go` 负责身份运行路径。正常服务启动不应代替专用迁移流程执行结构变更。

| `backend/cmd/` 子目录 | 用途 |
| --- | --- |
| `server` | 在线 HTTP 服务及后台任务入口 |
| `identity-admin` | 离线初始化、迁移等管理操作 |
| `mcp` | 工具服务进程入口 |
| `raglab` | 检索与回答质量评测工具 |
| `lexicallab` | 关键词检索实验工具 |
| `grading-route-check` | 批改路线与质量检查工具；有工具不表示自动路线已获准上线 |

### 所有 internal 包按职责分组

项目使用 Go 标准 `net/http` 与显式 SQL；不是 Gin + GORM。HTTP、业务规则和存储分开，便于在数据库或供应商故障时验证状态不被破坏。

| 包（相对 `backend/internal/`） | 职责与边界 |
| --- | --- |
| `httpserver` | 路由、参数、会话、角色检查和响应；`*_mysql_test.go` 验证真实数据库/HTTP 链路 |
| `identity`、`identityapp` | 账号、密码、会话、身份服务及装配 |
| `materials` | 资料元信息与访问规则 |
| `documents`、`documentparser`、`documentqueue` | 文档实体、调用解析服务、解析任务调度 |
| `ocrreview`、`privateocr` | OCR 草稿核对及受限结果处理，不能将 OCR 文本当作绝对正确答案 |
| `semantic`、`semanticclient` | 语义索引、检索和向量网关客户端；来源版本与权限必须匹配 |
| `assignments` | 作业、提交、附件、转录及后台任务；`worker.go` 是工作进程逻辑 |
| `assignmentgrading` | 结构化批改建议、文字/视觉方式相关规则 |
| `gradereview` | 教师复核、分数、反馈与发布版本 |
| `assistant` | 会话、个人记忆、配置、技能版本/试用、引用与活动等课堂持久化服务；并非单个模型函数 |
| `teachingskills` | 供助手使用的教学技能逻辑与约束 |
| `classroommcp`、`externalmcp` | 内置及外部工具调用协议、权限与网络边界 |
| `mysqlstore` | SQL 查询、事务、版本并发检查和存储实现；复杂写入的重要排查入口 |
| `migrations` | 版本化数据库迁移与兼容规则 |
| `config`、`runtimeapp` | 配置校验及在线服务装配 |
| `observability`、`probe`、`publicaudit` | 日志、健康探针、公开审计输出；日志应去除敏感字段 |
| `strictjson`、`sourceepoch` | 严格 JSON 边界、来源版本约束 |
| `integration` | 带构建标签的真实 MySQL/TLS、并发、中断和恢复测试 |
| `classscope` | 保留的范围相关底层/历史兼容代码；不能仅凭包存在判断页面能力开放 |

仓库中仍保留部分历史 SQL 和兼容存储代码，避免破坏旧库恢复与已有记录。当前撤回的扩展没有页面与公开调用入口，不应把保留文件解读为仍然提供该功能。

### 关键文件怎么读

以作业为例：`httpserver/assignments.go` 接请求 → `assignments/assignments.go` 表达业务 → `mysqlstore/assignments.go` 进行实际读写。要排查“点击成功但状态不对”，沿这三层看，而不是只修改页面上的提示文字。

个人模型重点看 `assistant/personal_models.go`（配置）、`personal_gateway.go`（调用路由）、`personal_jobs.go`（后台任务归属）、`personal_embedding.go`（向量接线），再看 `httpserver/personal_models_mysql_test.go` 的跨账号反例。账号从已验证的会话和任务归属取得，不能信任浏览器提交一个用户 ID。

## 5 两组 Python 服务

### `document-parser/`：把文件变成可使用的内容

- `server.py`、`runner.py`、`worker.py`、`core.py`：文档解析入口、执行及核心处理；依赖锁定在 `requirements.lock`。
- `ocr_server.py`、`ocr_v2_server.py`、`ocr_process.py`、`ocr_pdf.py`、`ocr_image.py`：OCR 服务与图片/PDF 处理，配合固定的原生运行时。
- `assignment_document_process.py`、`assignment_line_process.py`、`assignment_ocr_service.py`、`assignment_ocr_server.py`：作业附件专用处理，处理作业与资料默认解析在时限和容错上的差异。
- `visual_pages_process.py`：将允许的原件转为受控视觉页图，检查页数、尺寸和格式；不是直接给作业评分。

原件、OCR 草稿、模型转录是不同数据。识别失败应保留原件；学生可能核对或修改转录；真正视觉批改把授权原图发送给模型，不能因为本地 OCR 成功就说模型看过原卷。

### `model-service/`：模型网关与费用边界

使用 Python 服务入口和标准库 HTTP 实现，不是 FastAPI。默认向量网关与课堂扩展网关的打包文件不同；课堂构建准备见 `scripts/prepare-assistant-gateway.mjs`。

| 文件 | 用途 |
| --- | --- |
| `gateway_main.py`、`gateway_http.py`、`gateway_core.py` | 网关启动、HTTP 协议和请求分派 |
| `generation_main.py`、`generation.py` | 生成类调用，包括对话和批改相关输出 |
| `vision.py` | 带图片的模型请求与响应处理 |
| `personal_models.py` | 个人服务地址、模型与请求适配，校验网络访问边界 |
| `embeddings.py`、`google_embeddings.py` | 向量接口与供应商适配 |
| `transport_pool.py` | 有界连接复用、TLS 与调用等待 |
| `budget.py`、`runtime_wallet.py`、`project_ledger_volume.py` | 预算预留、结算、未知用量与持久账本 |

MySQL 业务库和 SQLite 费用账本不是同一个存储。请求已发送但没有可核验 usage 时，不能把它记成免费或自动释放占用；也不能为了让测试通过而重置账本。

## 6 四条主流程：从点击到结果

### A. 学生提交 → 教师发布 → 学生反馈

1. `assignments/` 页面保存文字和附件，必要时展示转录供核对。
2. 后端检查会话、班级、作业状态、截止时间、版本和幂等键。
3. 事务写入提交、任务及相关投递/幂等记录；同键重试返回既有回执。
4. 后台处理按已选择的方式取得文本或视觉建议；作业批改使用布置教师的配置。
5. 教师在 `Feedback.tsx` 查看原件、AI 建议、风险与分数，可以修改并发布。
6. 学生读取已发布版本，在“我的复习”订正；同类题复测单独记录，不覆盖原成绩。

“自动执行已指定的批改任务”与“自动选择批改路线”不同：前者已可用，后者因质量尚未达标保持关闭。

### B. 上传资料 → 建索引 → 带出处答疑

1. 资料先保存和授权，再由解析/OCR 形成可核对文本与版本。
2. 检索模块建立关键词/向量索引；个人向量配置必须匹配既有模型配置与 4096 维索引，不能只填另一个模型名称就混用。
3. 问题检索受用户和班级权限约束，返回候选片段与来源。
4. 助手按候选证据回答，保存引用快照；用户可回查原文及版本。
5. 没有足够资料时应说明不足；有引用外观不代表答案被引用内容支持，语义质量仍需正式评测。

### C. 助手对话 → 技能/工具 → 记忆

1. 页面读取当前会话、装备的技能和允许的工具。
2. 后端验证本人会话和工具范围，处理模型规划与响应事件。
3. 工具调用受控执行；外部连接具备接入能力不代表任意第三方服务都已实测。
4. 回答与实际保存结果分别记录；只有存在本人原话证据时才保存对应学习记忆。
5. 会话切换、删除、遗忘和失败重试必须保持归属；教师描述学生情况不能误存为教师本人弱点。

### D. 设置个人模型 → 测试 → 实际使用

页面提供服务地址、模型名、API Key，后台做格式/协议/地址访问校验并加密保存。读回只返回掩码，测试失败不表示配置已经可用。启用后，对话/视觉按本人、作业批改按教师路由；调用失败明确报错，不回退平台密钥。向量额外检查索引兼容，不允许用不同的向量空间查询旧索引。

## 7 数据库与后台任务为什么不能随便改

当前部署保留 81 张表；不是每张表都是一个用户可见功能。大致分为账号/会话/班级、资料/解析/OCR/索引、作业/提交/任务、批改建议/教师发布、助手会话/记忆/引用/技能/个人配置，以及复测等记录。SQL 定义主要在 `backend/internal/mysqlstore/`、`assistant/` 和迁移相关目录。

幂等键处理的是“同一次操作重发”；事务处理的是“多张表要么都写入、要么都不写入”；版本号处理的是“页面持有旧版本时不能覆盖新结果”。三者解决的问题不同，不能用一个前端禁用按钮代替。

后台任务允许请求先返回回执，再执行耗时处理；数据库记录任务状态和投递信息，重试不得产生第二份业务结果。精确断言与失败注入见 [risk-checks.md](risk-checks.md)。

## 8 修改某项功能时去哪里

| 想改什么 | 首先定位 | 随后验证 |
| --- | --- | --- |
| 页面字体、对齐、师生文案 | `workspace-a.css`、`components/role-copy.ts`、具体组件 | typecheck、前端回归、真实窄屏/200% 页面 |
| 登录到期、退出设备 | `frontend/src/auth/`、`backend/internal/identity/`、相关 HTTP/SQL | 本人/他人、到期、撤销与旧会话兼容 |
| 提交、附件或重复请求 | `assignments/`、`httpserver/assignment*.go`、`mysqlstore/assignment*.go` | 并发幂等、事务失败、跨账号、原件一致 |
| 教师批阅、学生成绩 | `Feedback.tsx`、`gradereview/`、相关 SQL | 草稿/发布、旧版本冲突、学生回读 |
| 助手回答、记忆、工具 | `learning/Assistant.tsx`、`httpserver/personal_agent.go`、`assistant/`、`externalmcp/` | 真实 SQL、错误模型输出、会话归属、撤权 |
| 个人模型设置 | `PersonalModels.tsx`、`assistant/personal_*.go`、`model-service/personal_models.py` | 掩码、加密、归属、失败不回退、索引兼容 |
| 检索质量 | `semantic/`、`semanticclient/`、`cmd/raglab/` | 冻结开发/正式集、成功率、排名、证据支持分别报告 |
| 图片/PDF 失败 | `document-parser/`、作业文件 HTTP 路径 | 合法/损坏/超限反例、原件、超时、历史派生图 |
| 容器、内存与安全更新 | `deploy/`、Dockerfile、`scripts/`、`docs/contracts/` | 容量检查、准确制品扫描、恢复和自有资源清理 |

## 9 常用验证命令及成本

三风险入口为 `scripts/verify-risk.mjs` → `scripts/verify_risk.py` → Go integration 用例。`risk_load_test.go` 负责请求与统计，`test_verify_risk.py` 检查容量保护和失败判定。`npm run verify:risk` 内置容量准入，无需另外手动开环境；本轮约139秒，最多两个临时容器，运行中低内存或监测失败就停止。准确结果见 [load-results.md](load-results.md)。

```powershell
# 仓库根目录；通常先做与修改有关的小范围验证
npm.cmd run typecheck
npm.cmd run check:frontend-auth
npm.cmd run check:backend

# 隔离数据库/容器验收需要先检查容量，串行运行
python scripts/check-local-container-capacity.py
npm.cmd run verify:risk
# 若要完整历史迁移与恢复，再单独执行 npm.cmd run verify:identity
node scripts/verify-assistant-local.mjs

# 正式完整免费门禁，不能用上面的专项代替
npm.cmd run gate
```

完整 gate 实际依次运行 check、audit、secret-scan、verify。本轮总耗时约 19.5 分钟；短视频应快进真实等待，不把录屏三分钟当成系统完成全门禁的耗时。独立脚本会创建和清理自己的环境，不手工并行启动多套数据库、构建和扫描。

付费质量评测与免费门禁分开。报告引用历史模型结果不会触发新调用；要新跑正式评测，必须沿用预算、样本冻结和 unknown 处理约束。

## 10 阅读顺序与当前限制

第一次看代码，建议按此顺序：`docs/current-version.md` → `frontend/src/pages/App.tsx` → 一条具体页面请求 → 对应 `httpserver` → 业务包 → `mysqlstore` → 对应测试。然后再看部署和评测，不要从大量历史报告或 vendor 开始。

本机现有功能链路已部署；远端尚未同步本机未提交变更。工程门禁通过、文件可恢复、页面可操作，与“模型批改正确”是不同结论。自动路线仍关闭，新正式 AI 质量评测未完成，成员最终体验不能由代理代签。其他历史容器保持停止，本机只默认运行原课堂 8 个服务。
