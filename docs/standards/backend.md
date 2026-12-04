# 后端开发规范

2026-11-19本机OCR默认接线候选：按用户仅本机授权与[冻结运行合同](../contracts/ocr-runtime-activation.json)，本工作树源代码已切精确Target8、35 current、17空active及六服务；正在同步页面/校验器并执行真实恢复与默认HTTPS验收，尚不能记B完成或本候选完整gate通过。持有人数据库和既有预览未升级，旧SQL1..8不改，公开健康仍仅3秒真实MySQL Ping；无付费项目模型调用、CNY20保持，不提交/推送/访问远端。以下较早的默认6/28/15/五服务均为历史阶段；05:03 gate只证明此前6的兼容基线，不代本候选验收。

2026-11-15本批04E公开接线：前置#52/#53/#54/#55已获Kevcco实际批准并正常合入，精确main d874b66完整CI43675360843及原件已核验。本候选将已批准#45的六个Document操作原子转current（共28），提供真实PDF/Word列表、上传、解析状态、关键词出处、原文及原件下载；沿用#49样板方向，用户本轮明确授权继续真实页面。持久异步解析保持Target6/15空active/五服务，持有人库未自动升级，生产进程不执行DDL。OCR与语义检索仍列后续任务。本批最终门禁、浏览器、远端批准和main复验以共享表为准；下面较早日期的候选状态属于历史记录。
当前运行已接入MySQL、六个身份、六个TXT资料、六个Document资料、九个作业/提交/任务操作及健康，共28个current操作；不引入模型或成绩。00只落实[公共合同](../contracts/README.md)与检查；G2及自身规约批准后，各业务按OpenAPI3.1和唯一2020-12 Schema实施。health仅采用MySQL up/down合同；planned操作禁止假实现。
| 条目 | 规则/示例 | 检查 |
| --- | --- | --- |
| 分层 | backend/cmd/server装配；internal/config读取配置；internal/httpserver处理HTTP；未来service业务、repository接口、adapter实现 | 当前import单向，入口不写HTTP业务；后续service不依赖transport/adapter，SQL只在存储适配器 |
| 当前接口 | GET /health免认证，200、application/json、{"status":"ok","dependencies":{"mysql":"up"}}；失败503/mysql=down；X-Request-ID为服务端32位十六进制 | SC-02/03/16；严格解析字段，不用B旧草稿code/message外层 |
| HTTP错误 | 未知路由404，错误方法405；健康无业务码外层，身份错误按Error合同，以HTTP及具体契约判定 | Go表驱动测试，错误不能返回200 |
| 配置 | HTTP_PORT从环境读取，Trim后仅十进制1..65535；缺失/空白/非法/占用非零退出，无8080默认 | SC-04..07单元及真实可执行文件退出码 |
| 参数 | HTTP边界校验类型/范围，service只做业务规则校验 | 错误类型/缺字段/范围边界；不把非法筛选当未筛选 |
| 分页 | 未来page≥1、page_size默认20上限50；筛选/排序白名单，不合法400；非唯一排序追加id | 同排序键跨页不重不漏，非法筛选不返回全量 |
| 事务 | 仓储接口管理事务，业务确定边界；不夹HTTP、消息、文件、模型调用 | 事务闭包评审与失败回滚；外部事件用Outbox并定义重试 |
| 幂等 | 每个未来写接口声明幂等与否，必要时幂等键+存储唯一约束 | 重复、并发、同键异载荷用例，不靠先查再写去重 |

## 未来业务接口登记（PB-09，当前不实现）
资源路径/api/v1/小写复数，GET读/POST创建或动作/PUT替换/PATCH局改/DELETE删除。00冻结的成功资源直接返回，错误为Error Schema；列表必须具体Page<T>，无任意object。按D9区分current/frozen/planned，不倒逼当前探针使用业务外层。详细操作失败集合以OpenAPI为准，未冻结操作先修订合同再实现。
| 情况 | HTTP | 当前范围 |
| --- | --- | --- |
| 参数非法 | 400 | HTTP_PORT在启动边界失败，非HTTP接口；业务见SC-20 |
| 未认证/功能无权限 | 401/403 | 后续SC-21，不生成登录 |
| 不存在/跨班 | 404（业务体除观测字段外一致） | 后续SC-22 |
| 必需依赖不可达 | 503，健康依赖标down | 后续SC-23；当前必需依赖为真实MySQL |
| 并发/终态冲突 | 409 | 后续业务规约明确 |
| 限流 | 429并给重试建议 | 后续业务规约明确 |
新接口先登记授权、契约、错误和幂等，再实现。违反须同步修复规约/实现/测试；例外注明范围、理由、检查与移除条件。

业务实施必须遵循D2认证→动作→资源→业务校验顺序。D5的已提交幂等快照在重新授权后重放，不被新的截止/版本否定；新请求才校验当前版本/截止。任务结果写入检查epoch、执行者、running与未过期租约，取消与成功原子裁决。05已实现并通过独立终审及main验收；08仍为后续范围，00只验证字段和样例。模型/消息网络不得在数据库事务内。

## 01身份阶段的冻结与启用

2026-11-06 公共修订见 [identity-public-contracts D1—D3](../../openspec/changes/archive/2026-11-06-identity-public-contracts/design.md)。历史skeleton仅空依赖健康、active HTTP_PORT；当前默认入口已激活identity阶段，[七个身份键与五个接线键](../contracts/config-register.json) 和 [identity 阶段](../contracts/identity-phase.json) 现已同步默认入口；部署实测与最终终审状态见共享表。01 引入 MySQL 的同一受审实现提交必须同步实现、探针、Schema/OpenAPI 当前引用、配置激活/空样例、规范和全部用例，不能同时接受两种成功载荷。

启用后健康每请求真实 Ping、3 秒总预算，up 为200、down/超时为503，保留服务端标识和日志且不泄露连接信息；业务数据库5秒预算/503与504边界另按01规约。HTTPS和DB均验证可信证书，后台不读取离线迁移凭据；七键按使用进程验证必填/空白/非法，失败非零。MySQL初始化/卷/TLS接线输入随01子包先登记后使用，真实值不入Git/镜像/日志。真实数据库、证书和迁移恢复仍需01执行验收，合同用例不能替代。

01生产接线补记：R7五个输入已经小张接受并在同一实施提交激活；本机状态文件、数据库初始化SQL、凭据env文件和TLS私钥仅置于忽略的运行目录，均不进入构建上下文/镜像/日志。backend只挂CA并取得DML连接，admin只在离线tools读取DDL连接；默认启动不自动迁移或初始化。原骨架健康回归已迁移到唯一MySQL健康合同，历史archive不追改。

## 04资料已验收基线（历史目标4，当前目标见05）

04按已批准规约及#25机器合同启用六个资料操作，04当时共13个current操作；当前05已启用后为22个current操作，实际终审/合入/部署见共享表。资料只信任01服务端会话的当前班级；教师写、学生只读本班ready，拒绝伪造身份头，外班与不存在同构404。原文与幂等记录事务提交，索引另事务全写并ready；失败回滚片段，显式重试。引用同快照复查持久原文/班级/版本/码点，损坏503，业务预算5秒超时504；写按用户共享12次/分钟配额，客户端Origin出现时必须同源。

000004只追加三张资料表，离线admin/server精确目标4；已有版本3先停写备份再升级，dirty/摘要/结构漂移阻断，不自动force/down。旧程序拒绝4，回退在隔离库恢复升级前备份并实际验证，升级后库保留；不保证升级后写入随旧版恢复。配置键、服务、可信TLS、健康3秒真实Ping及01六个SQL不变；不引入模型/外部索引。测试与真实证据见reports/changes/04，CI不代替搭档独立终审。

## 05已验收的作业与持久任务基础

#35公共冻结及#38迁移、#40 HTTP、#41 worker均已由对应负责人批准并合入，main d06198d完整CI43362518043通过；当前追加000005五表与真实摘要，server/admin共用精确Target=5，旧01..04 SQL字节不改。已有4须停写、保存一致备份后离线升级5；dirty/摘要/结构/复合FK或二进制原键漂移阻断，只有显式前向repair5校验一致后清dirty。隔离恢复4备份并使用实际已验收旧制品复验，保留升级后5库；down只允许完全空的可丢弃测试库，不能用于持有人回退。

九个05操作已随#40与实际运行装配、登记及检查原子切为current，连同六个身份、六个资料和健康共22个current操作；提供真实授权、同事务submission/task/outbox/原202快照及重试/取消HTTP规则。生产无执行器，始终真实pending；无新配置/服务/假批改开关，不代表持有人数据库已升级。原健康/TLS/账号权限保持；真实本机、CI及搭档终审见共享进度表。

05已验收的worker机制提供持久调度/60秒租约/20秒心跳/完整owner-epoch-running-未到期条件、三次总上限及原子结果适配器。生产仍不绑定执行器/结果适配器，不claim且真实pending，无新HTTP/配置/服务/SQL；测试执行器及回执表仅在测试二进制/隔离库。完整21场景、真实验证、最终gate及独立终审以共享表和reports/changes/05/archive-review-2026-11-13.md为准，不视为AI/成绩/页面交付。

## 04E冻结合同与后续实现

[04E](../../openspec/changes/2026-11-13-materials-document-intelligence/design.md)候选新增六个frozen Document操作，与旧Material/Citation和05 Task分开。仅合同获审合入后apply，当前22 current/Target5/原5秒DB与3秒健康预算不变。PDF/DOCX解析走有界异步隔离作业，不在HTTP/DB事务内执行；202不表示解析成功。DOCX逻辑块不伪造页码，返回出处必须回查同版本持久正文；资源预算、状态、重放、lease/CAS及失败/恢复按D1—D5验收。

本批准确私有RPC/配置/五表DDL候选见[integration-contract](../../openspec/changes/2026-11-13-materials-document-intelligence/integration-contract.md)。当前不装配；未来RPC35秒独立于公共HTTP/DB5秒，预检500ms只用于新上传且在DB事务前，已提交快照先授权重放。私有完成状态200只允许ready/needs_ocr，确定性解析失败422、超时504、中断/内部失败503，与公开Error合同分开。完整结果/原文/位置/当前owner-epoch-processing-未到期租约须在发布事务内检查，SQL CHECK不能代替逐字回查或跨行原子性。Target6/精确结构与repair/down门禁只在获审后的实施提交引入。

## 04E迁移6实施候选（本轮待审）

依据已批准#48的I3，本候选逐字追加000006，server/admin共享精确Target6，000001..000005字节不改。available只表示嵌入代码，持有人库未升级；仍须停写/一致备份、离线migrate，dirty/摘要/完整结构漂移阻断，仅显式前向repair6。五新增表全部空且明确可丢弃集成库才允许测试down；方法仅integration构建存在，无生产CLI或force/down入口。当前22 current、13 active与两frozen键、四默认生产服务和MySQL健康保持，解析服务未生产装配。实际五DDL/备份恢复与完整门禁结果见共享表，未验不记通过。


## 历史：04E私有生产接线候选（2026-11-14，现状见本文开头）

本分支组合待审#52客户端、#53队列、#54迁移6，默认server在精确Target6/TLS/DML连接检查后启动独立资料worker；不自动DDL，不绑定05批改执行器。仅新增DOCUMENT_PARSER_URL和DOCUMENT_PARSER_TOKEN两active键（共15，样例全部空值），固定origin http://document-parser:8091，32随机字节canonical base64url令牌，非法/缺失启动非零且不回显。原身份12键及HTTP_PORT不变；两个新值在根本机.env，Compose只给backend两个键、parser仅TOKEN，admin/MySQL/frontend不取得它们。旧backend.env和admin.env仍严格分离。

默认Compose新增document-parser及backend/parser专属internal document_parse网络，无宿主端口/数据网络/数据库或模型秘密/外网；nonroot65532、read-only、ALL cap-drop、no-new-privileges、512MiB无swap/1CPU/32PIDs/64MiB tmpfs。私有认证探针仅自己环回、500ms总预算，Compose timeout1秒；公开健康仍只真实MySQL Ping、3秒预算。backend不depends_on解析器，解析器缺席时旧身份/TXT/ready/05功能可启动和读取。私有HTTP 35秒独立于5秒SQL；worker并发1、数据库UTC60秒租约/20秒心跳/1秒轮询/三次上限，SIGTERM取消不发布半结果，数据库失败后监督恢复而非永久停工。

四生产制品的原门禁原样保留并扩为精确五制品扫描/同ID运行；原内核/RPC互通及离线扫描另保留。新增队列入库验收只使用可信测试夹具，不声称六个公开Document HTTP或UI已实现：这六个操作仍frozen、当前公开22个，后续授权上传/预检/重放/搜索/下载另交。原TXT资料功能保持。OCR与语义/模型配置未启用，MCP出站例外仍disabled。迁移/停写备份/隔离恢复5仍按#54规则，持有人库未升级。

本节替代下方历史04E段落中“生产未接线/13 active/四默认服务/Target5”的本分支现状描述；main实际状态、验证/待审及最终依赖以共享表和[本批报告](../../reports/changes/04E/document-runtime-2026-11-14.md)为准。候选实施不表示已获审或可绕过#52/#53/#54真实批准。

04E公开边界：六操作复用fresh session/可信班级，教师写及全状态、学生只读ready，跨班/不存在404。未知/重复参数拒绝；PDF扩展与%PDF-、DOCX扩展与ZIP签名匹配；文件10MiB、multipart总10551296字节、整体5秒含读取/鉴权/事务。TXT/Document上传和重试共享每用户Unix分钟12次额度；原202重放先鉴权查快照，新上传500ms私有预检后才事务入队，私有35秒解析不占公共事务。原件固定附件名/no-store/nosniff，读出复算SHA；搜索仅本班ready、二进制字面匹配、RR快照回查同版本持久正文与Unicode码点位置，损坏503而非空成功。无用户URL或解析器凭据进入前端。

2026-11-16读取期限规则：资料HTTP业务5秒必须含认证/body/SQL，控制器读取截止需保留到net/http处理未读body结束，不在handler defer中提前清零；服务器在下一请求重设期限。保持连接且不带Connection: close的慢body必须得到504，不能仅验证主动关闭连接的客户端。原始TLS响应/关闭开销另记录，不改原业务期限或健康3秒。
