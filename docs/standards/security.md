# 安全开发规范

2026-11-20语义出处证据补查：新公开的准确SQL manifest成员第1行被上游generic-api-key标记8个source_key。小张逐一独立重算来源身份canonical数组SHA256、quote/input SHA及8处熵分布后确认仅为测试来源标识；按[source-manifest-secret-review-v1](../contracts/semantic-v1/source-manifest-secret-review-v1.json)只增加该准确外层ZIP/成员/行/三摘要/8次的固定分类，旧304次/202指纹及所有规则不变，累计312次/203指纹。实际同ZIP/成员/行替换随机项目密钥时，字节绑定拒绝1、无豁免前缀扫描捕获1；恢复原字节两类扫描0，原公共文件不改。当前新全源/归档扫描另验，不把单目录诊断当全通过。

2026-11-20 prepared9补查：迁移manifest和语义migration合同新增available9/准确安全8留存时，四个既有SQL3公开SHA误报行位置与字节均未改变，已再次复算实际旧SQL并核对，再只更新这四条完整外层摘要绑定。原304次/202指纹、分类/行摘要与全部原规则保持，不对新SQL/新文件或一般摘要放行。真实复核原件见reports/changes/04E/semantic-migration9/originals.zip；本批最终全源扫描另验。

2026-11-20当前维护约束：原gate最新库阻断后，先冻结[Oracle与Go补丁](../contracts/mysql-security-maintenance-20261120.json)、[当前完整文件系统约束](../contracts/mysql-runtime-filesystem-20261120.json)和[Nginx补丁](../contracts/nginx-security-20261120.json)，再仅本机替换准确输入。旧合同/0扫描/失败原件保留，不改上次历史。新制品必须原严重性0HIGH/CRITICAL、准确新Go/Nginx识别和原全部SQL/HTTPS/恢复/gate，包签名/许可证/元数据不得省；独立扫描通过不能代完整默认运行或发布。当前实际进度以共享表为准。

2026-11-20语义合同秘密补查：保留原300次/198精确指纹，新增4个实际误报为SQL3上下行的公开SHA及封存ZIP内完全相同字节，已独立重算对应历史SQL并逐行核对。累计304次/202指纹，沿用verified-public-file-sha256精确外层/成员/行绑定，原规则、历史豁免、同位替换与新增随机凭据阻断不变，不放行文件/路径/一般摘要。原始脱敏发现与本人逐项复核见reports/changes/04E/semantic-contracts/secret-review.json；真实模型钥和账本私有绑定未进入公开树。

2026-11-19本机OCR默认接线候选：按用户仅本机授权与[冻结运行合同](../contracts/ocr-runtime-activation.json)，本工作树源代码已切精确Target8、35 current、17空active及六服务；正在同步页面/校验器并执行真实恢复与默认HTTPS验收，尚不能记B完成或本候选完整gate通过。持有人数据库和既有预览未升级，旧SQL1..8不改，公开健康仍仅3秒真实MySQL Ping；无付费项目模型调用、CNY20保持，不提交/推送/访问远端。以下较早的默认6/28/15/五服务均为历史阶段；05:03 gate只证明此前6的兼容基线，不代本候选验收。

2026-11-19工具与制品维护：小张先冻结[依赖审计运行合同](../contracts/npm-audit-runtime.json)后，将项目audit固定到既有Node22工具链镜像；保留原根/前端两条npm命令、官方registry、严格TLS及HIGH阻断，不把宿主TLS错误当无漏洞。只挂五份包元数据与自有校验启动器，空用户/全局配置分别隔离，不挂.env、原npmrc、Docker socket或应用代码。真实有效HIGH隔离夹具拒绝1、原始元数据恢复0；构建/资源/只读/实际挂载摘要/拥有者/退出码与来源变化均失败关闭。MySQL按[完整文件系统合同](../contracts/mysql-runtime-filesystem.json)复制全部有效文件进入空最终层，保留RPM数据库/许可、原12项运行配置和120项包身份；只省去原来已删除的历史载荷，不删漏洞元数据或减少扫描。正常新制品/SQL/HTTPS及全gate仍须通过，当前实际状态见共享表。

2026-11-15本批04E公开接线：前置#52/#53/#54/#55已获Kevcco实际批准并正常合入，精确main d874b66完整CI43675360843及原件已核验。本候选将已批准#45的六个Document操作原子转current（共28），提供真实PDF/Word列表、上传、解析状态、关键词出处、原文及原件下载；沿用#49样板方向，用户本轮明确授权继续真实页面。持久异步解析保持Target6/15空active/五服务，持有人库未自动升级，生产进程不执行DDL。OCR与语义检索仍列后续任务。本批最终门禁、浏览器、远端批准和main复验以共享表为准；下面较早日期的候选状态属于历史记录。
每次修改必读。当前运行已激活身份与MySQL；公开/health每次Ping，其余仅允许已登记current的六个身份、六个TXT资料、六个Document资料及九个作业/提交/任务操作，共28个current操作。00获G1后仅落实合同/规则；G2及各change批准后才实现业务。合同见[入口](../contracts/README.md)，未来约束不代表本轮已实现。
| 条目 | 规则/示例 | 检查与违规处置 |
| --- | --- | --- |
| 默认拒绝 | 只显式开放已登记接口；未来角色/班级来自可信会话，不采信query/body/header声明 | 新业务路由未登记则不得放行；授权遗漏阻断 |
| 逐资源授权 | 读取资源后校验归属；跨班与不存在一致404，观测标识可不同 | 双班师生互换资源ID，响应无存在性差异 |
| 附件 | 必须挂钩授权业务对象，禁止通用文件ID下载和公开附件静态目录 | 匿名/跨班读取拒绝；TXT和Document原件仅经各自授权接口下载 |
| 机密 | .env被忽略；.env.example只含config-register.active的空值键，当前active键以登记表为准；不进Git/镜像/前端/日志 | 基础检查验证登记/空值/重复/缺项+待提交审查+全历史gitleaks；命中立即轮换 |
| 输入输出 | 类型/长度/范围/枚举白名单；查询参数绑定；React转义；不用dangerouslySetInnerHTML | 注入引号/标签/路径穿越不得执行；非法筛选不能变全量 |
| 令牌 | 未来访问令牌仅内存，刷新令牌HttpOnly/Secure/SameSite=Strict Cookie并轮换；登出/改密立即失效 | 不在URL/本地存储/日志出现；旧令牌失效测试 |
| 出站 | HTTP出站目标由服务端允许，校验解析地址及重定向，默认禁内网/环回/链路本地；当前数据库只连接01已批准的MySQL目标，校验CA/SAN并受data网络隔离 | 探针仅访问自己环回/health；数据库例外不开放用户可控URL或通用CIDR，未来HTTP/MCP出站仍按专门受审例外和SSRF失败用例验收 |
| 日志 | 只记录必要字段，不记录配置值、正文、查询串、密码、令牌或学生原值 | SC-17逐行JSON解析与敏感值排除 |
| AI资料 | 后续教材/工具结果都是不可信数据，不转成系统授权；工具走既有授权服务层 | 指令注入与跨班读取必须拒绝；本轮无AI运行 |
| 依赖与许可 | 精确版本/锁文件入库；直接依赖说明用途和许可；MIT/Apache/BSD/ISC优先，其余先评审 | 每次PR、发布前npm audit，high/critical阻断并当日处理，medium7天；每周值班复查 |

直接依赖：React/ReactDOM（UI，MIT）、esbuild 0.28.2（前端构建，MIT）、TypeScript（类型，Apache-2.0）、@types（类型，MIT）。FPS 将 OpenSpec 1.13.0 的文件匹配切换到固定的 glob 14.0.6（BlueOak-1.0.0，保留上游许可，由 npm 分发），用途、来源及验证见[依赖修复记录](../../reports/changes/FPS/dependency-remediation.md)。当前生产server含已批准身份依赖；01身份模块使用已批准的精确Go依赖，来源/许可/间接依赖及尚未完成审计见[身份依赖说明](../identity-dependencies.md)。官方基础镜像固定摘要；01最小安全衍生镜像的gosu源码/校验与构建方式亦锁定，实际制品扫描及验收见共享表，工具链记录在scripts/toolchain.json。

00新增开发依赖（均MIT、精确版本见package.json/锁文件）：swagger-parser用于OpenAPI3.1结构及本地引用，Ajv2020与ajv-formats用于2020-12及时间格式，yaml用于唯一键解析。它们不进入业务运行时；合同标识URL只经本地白名单解析，不发起外部请求。

## 00登记的未来MCP例外（当前未启用）

config-register.json中仅登记http://mcp:8090/mcp，enabled=false。须03/07C两人审查和实际部署证据后，通过受审合同变更启用；精确限定scheme/服务/端口/path，禁止userinfo/query/fragment/重定向，核对解析目标确属本项目网络服务，不开通用CIDR。未满足前置继续按默认拒绝处理；停用该服务时移除例外。当前探针环回例外仍只用于自己的/health。

## 轮换流程

同日地址加固补记：原内存替身26行不变，当前测试源只增加地址负例，经与旧准确原件逐字核对后重新绑定全文；新增该执行版本唯一源码原件的1个准确指纹，累计300次/198指纹。旧归档和全部原分类仍保留，不允许任何其他凭据或规则/路径通配豁免。

2026-11-19模型组件扫描补记：保留原297次/195指纹，新增2个准确指纹为自制内存替身的固定测试输入及唯一执行源码原件副本。真实密钥未读取或传入这些测试；小张核对准确26行全文与源码用途后，public-embedding-synthetic-credential仅接受该完整行SHA/generic-api-key/26行，仍逐项绑定外层/成员全文SHA。不是允许一般测试凭据，也不改名绕过扫描或删除原始发现；新随机凭据、同位替换和原全默认规则继续实际红绿。原件见reports/changes/04E/embedding-component。

2026-11-19评测准备扫描补记：原289次/187指纹保留，新增8个准确指纹来自同一自有评测校验行及其已执行原件副本。Gitleaks将错误文本`unknown/duplicate hit`判为generic-api-key；小张逐一核对其确为静态诊断而非凭据，新增public-evaluation-default-error-label分类只接受该完整行摘要/固定162行/generic-api-key，并继续绑定每个准确源/归档路径、外层/成员/行SHA。不能放行文件、目录或任意错误文字；全默认规则、原历史/暂存检查、同位及新增随机凭据红绿保持。准确原始误报和本人核对见reports/changes/04E/semantic-development，真实模型密钥从未进入该源码或证据。

秘密扫描保留所有默认规则，仅沿用主干.gitleaksignore中的精确历史指纹，不重新引入全局摘要值豁免。新的非秘密摘要命中须逐项核对上下文和来源后只放行具体指纹，随机合成凭据仍须阻断。
发现者通知持有人与组长；持有人先撤销旧密钥、生成新值、更新本机/运行环境并重启，验证旧值不可用；组长再协调历史清理和其他成员同步。记录键名/时间/负责人/结果，不记原值。删最新文件不等于撤销历史泄露。
所有违规先修复再通过；扫描无法覆盖的授权/业务事项必须人工评审，不将“文件存在”当安全通过。

## 01身份阶段的冻结与启用

2026-11-06 公共修订见 [identity-public-contracts D1—D3](../../openspec/changes/archive/2026-11-06-identity-public-contracts/design.md)。历史skeleton仅空依赖健康、active HTTP_PORT；当前默认入口已激活identity阶段，[七个身份键与五个接线键](../contracts/config-register.json) 和 [identity 阶段](../contracts/identity-phase.json) 现已同步默认入口；部署实测与最终终审状态见共享表。01 引入 MySQL 的同一受审实现提交必须同步实现、探针、Schema/OpenAPI 当前引用、配置激活/空样例、规范和全部用例，不能同时接受两种成功载荷。

启用后健康每请求真实 Ping、3 秒总预算，up 为200、down/超时为503，保留服务端标识和日志且不泄露连接信息；业务数据库5秒预算/503与504边界另按01规约。HTTPS和DB均验证可信证书，后台不读取离线迁移凭据；七键按使用进程验证必填/空白/非法，失败非零。MySQL初始化/卷/TLS接线输入随01子包先登记后使用，真实值不入Git/镜像/日志。真实数据库、证书和迁移恢复仍需01执行验收，合同用例不能替代。

## 2026-11-07 主干秘密扫描精确误报恢复

全历史扫描包括尚未合入的远端分支。身份候选637986f的迁移manifest中两个公开SQL SHA-256被generic-api-key误判。`.gitleaksignore`仅采用#15已经记录的两条完整历史指纹（提交+文件+规则+行号），并独立重算该提交六个SQL文件确认全部与manifest一致；不允许整个文件/目录/规则，不缩小--all，不取消暂存扫描。新提交或行号不会沿用此历史豁免；同一配置下随机合成api_key仍退出1。详见reports/changes/10/A/main-secret-scan-recovery-2026-11-07.md及JSON。此处不是身份公共合同、生产激活或G3批准。

01生产接线补记：R7五个输入已经小张接受并在同一实施提交激活；本机状态文件、数据库初始化SQL、凭据env文件和TLS私钥仅置于忽略的运行目录，均不进入构建上下文/镜像/日志。backend只挂CA并取得DML连接，admin只在离线tools读取DDL连接；默认启动不自动迁移或初始化。原骨架健康回归已迁移到唯一MySQL健康合同，历史archive不追改。

## 04资料已验收基线（历史目标4，当前目标见05）

04按已批准规约及#25机器合同启用六个资料操作，04当时共13个current操作；当前05已启用后为22个current操作，实际终审/合入/部署见共享表。资料只信任01服务端会话的当前班级；教师写、学生只读本班ready，拒绝伪造身份头，外班与不存在同构404。原文与幂等记录事务提交，索引另事务全写并ready；失败回滚片段，显式重试。引用同快照复查持久原文/班级/版本/码点，损坏503，业务预算5秒超时504；写按用户共享12次/分钟配额，客户端Origin出现时必须同源。

000004只追加三张资料表，离线admin/server精确目标4；已有版本3先停写备份再升级，dirty/摘要/结构漂移阻断，不自动force/down。旧程序拒绝4，回退在隔离库恢复升级前备份并实际验证，升级后库保留；不保证升级后写入随旧版恢复。配置键、服务、可信TLS、健康3秒真实Ping及01六个SQL不变；不引入模型/外部索引。测试与真实证据见reports/changes/04，CI不代替搭档独立终审。

## 05已验收的作业与持久任务基础

#35公共冻结及#38迁移、#40 HTTP、#41 worker均已由对应负责人批准并合入，main d06198d完整CI43362518043通过；当前追加000005五表与真实摘要，server/admin共用精确Target=5，旧01..04 SQL字节不改。已有4须停写、保存一致备份后离线升级5；dirty/摘要/结构/复合FK或二进制原键漂移阻断，只有显式前向repair5校验一致后清dirty。隔离恢复4备份并使用实际已验收旧制品复验，保留升级后5库；down只允许完全空的可丢弃测试库，不能用于持有人回退。

九个05操作已随#40与实际运行装配、登记及检查原子切为current，连同六个身份、六个资料和健康共22个current操作；提供真实授权、同事务submission/task/outbox/原202快照及重试/取消HTTP规则。生产无执行器，始终真实pending；无新配置/服务/假批改开关，不代表持有人数据库已升级。原健康/TLS/账号权限保持；真实本机、CI及搭档终审见共享进度表。

05已验收的worker机制提供持久调度/60秒租约/20秒心跳/完整owner-epoch-running-未到期条件、三次总上限及原子结果适配器。生产仍不绑定执行器/结果适配器，不claim且真实pending，无新HTTP/配置/服务/SQL；测试执行器及回执表仅在测试二进制/隔离库。完整21场景、真实验证、最终gate及独立终审以共享表和reports/changes/05/archive-review-2026-11-13.md为准，不视为AI/成绩/页面交付。

## 04E资料扩展候选边界

2026-11-20仅显式开发探针例外：按[准确登记](../contracts/model-budget/development-probe-v1.json)允许该工具将固定一条已许可开发资料发送至OpenRouter/Nebius bf16。根active17和三个服务出站例外不变，backend/parser/OCR无公网能力。仅5个准确私有文件字段，不导出chat钥/配置到容器；embedding钥只走无TTY stdin，实际原生公网DNS/TLS/无代理重定向/资源/一次attempt/同一20CNY账本均必验。固定数据源之外、正式题、重试、test额度或默认模型服务均不获本条授权；隐私政策不能把deny训练路由夸成账户零保留。

组长2026-11-13恢复04E并统一小张负责，按[DI设计D0—D9](../../openspec/changes/2026-11-13-materials-document-intelligence/design.md)执行。六个frozen合同不授权运行；原22 current、健康及active配置保持。A要求有界PDF/DOCX、隔离无外网解析、ZIP/XML拒绝实体/外链、原件与出处逐资源授权；B OCR/C真实嵌入仅正式列任务，模型出站/数据去向/配置及预算另冻结，不开放通用URL、宏或公网附件。

04E A后半[I1/I2](../../openspec/changes/2026-11-13-materials-document-intelligence/integration-contract.md)仅冻结精确内部origin http://document-parser:8091与私有Bearer协议，不激活出站例外。未来只在backend/parser专属internal网络、无主机端口/数据库秘密/互联网的条件下启用；拒绝重定向/环境代理和任何用户URL。32随机字节canonical base64url令牌的两个候选键只在frozen，缺失/空白/非法激活后启动非零且不回显。公开MySQL健康和旧TXT/ready读取不依赖解析器；原202重放先重新授权、查快照，再对新上传预检。合同引用解析也只能读显式本地Schema白名单，禁止HTTP与越界文件。

## 04E迁移6实施候选（本轮待审）

依据已批准#48的I3，本候选逐字追加000006，server/admin共享精确Target6，000001..000005字节不改。available只表示嵌入代码，持有人库未升级；仍须停写/一致备份、离线migrate，dirty/摘要/完整结构漂移阻断，仅显式前向repair6。五新增表全部空且明确可丢弃集成库才允许测试down；方法仅integration构建存在，无生产CLI或force/down入口。当前22 current、13 active与两frozen键、四默认生产服务和MySQL健康保持，解析服务未生产装配。实际五DDL/备份恢复与完整门禁结果见共享表，未验不记通过。


## 历史：04E私有生产接线候选（2026-11-14，现状见本文开头）

本分支组合待审#52客户端、#53队列、#54迁移6，默认server在精确Target6/TLS/DML连接检查后启动独立资料worker；不自动DDL，不绑定05批改执行器。仅新增DOCUMENT_PARSER_URL和DOCUMENT_PARSER_TOKEN两active键（共15，样例全部空值），固定origin http://document-parser:8091，32随机字节canonical base64url令牌，非法/缺失启动非零且不回显。原身份12键及HTTP_PORT不变；两个新值在根本机.env，Compose只给backend两个键、parser仅TOKEN，admin/MySQL/frontend不取得它们。旧backend.env和admin.env仍严格分离。

默认Compose新增document-parser及backend/parser专属internal document_parse网络，无宿主端口/数据网络/数据库或模型秘密/外网；nonroot65532、read-only、ALL cap-drop、no-new-privileges、512MiB无swap/1CPU/32PIDs/64MiB tmpfs。私有认证探针仅自己环回、500ms总预算，Compose timeout1秒；公开健康仍只真实MySQL Ping、3秒预算。backend不depends_on解析器，解析器缺席时旧身份/TXT/ready/05功能可启动和读取。私有HTTP 35秒独立于5秒SQL；worker并发1、数据库UTC60秒租约/20秒心跳/1秒轮询/三次上限，SIGTERM取消不发布半结果，数据库失败后监督恢复而非永久停工。

四生产制品的原门禁原样保留并扩为精确五制品扫描/同ID运行；原内核/RPC互通及离线扫描另保留。新增队列入库验收只使用可信测试夹具，不声称六个公开Document HTTP或UI已实现：这六个操作仍frozen、当前公开22个，后续授权上传/预检/重放/搜索/下载另交。原TXT资料功能保持。OCR与语义/模型配置未启用，MCP出站例外仍disabled。迁移/停写备份/隔离恢复5仍按#54规则，持有人库未升级。

本节替代下方历史04E段落中“生产未接线/13 active/四默认服务/Target5”的本分支现状描述；main实际状态、验证/待审及最终依赖以共享表和[本批报告](../../reports/changes/04E/document-runtime-2026-11-14.md)为准。候选实施不表示已获审或可绕过#52/#53/#54真实批准。

04E公开边界：六操作复用fresh session/可信班级，教师写及全状态、学生只读ready，跨班/不存在404。未知/重复参数拒绝；PDF扩展与%PDF-、DOCX扩展与ZIP签名匹配；文件10MiB、multipart总10551296字节、整体5秒含读取/鉴权/事务。TXT/Document上传和重试共享每用户Unix分钟12次额度；原202重放先鉴权查快照，新上传500ms私有预检后才事务入队，私有35秒解析不占公共事务。原件固定附件名/no-store/nosniff，读出复算SHA；搜索仅本班ready、二进制字面匹配、RR快照回查同版本持久正文与Unicode码点位置，损坏503而非空成功。无用户URL或解析器凭据进入前端。

## 2026-11-19 未提交公共源树的秘密扫描

原默认规则之外追加[准确项目密钥前缀补查](../contracts/public-secret-prefix-check.json)：真实随机自检发现generic-api-key会把含gen-的项目格式值作为stopword忽略。保留全部原扫描及断言，generic随机反例继续必须失败1，另加固定含geN-的随机项目格式反例，单独记录上游已知0、新规则必须1和移除后0。额外规则独立扫描同一公共快照/深度6归档，无任何误报或历史指纹豁免，必须零发现；未替换默认规则、未改根配置或.gitleaksignore。准确临时文件删除、全快照前后SHA及300秒总时限保持。新增真实扫描器用例位于原check-secrets完成安装/版本核对之后，保证全新环境也有准确二进制；不能跳过测试或先假设宿主已安装。实际过程/原件见reports/changes/04E/embedding-component/secret-prefix-manifest.json。

用户要求不提交的本机阶段，`npm run secret-scan` 保留原全历史与暂存扫描，并追加 `scripts/check-public-secrets.mjs`，覆盖未忽略的已跟踪/未跟踪公共源树及深度6的嵌套归档。仍使用固定 Gitleaks8.30.1、全部上游默认规则；忽略的真实运行配置不复制到公共快照。快照逐文件记录摘要，扫描后核对快照和原文件未变化，失败非零。

公开 SHA 字段、已签名 APK 索引元数据与 pypdfium 常量标签的实际289次命中已逐项核对，为187个唯一精确指纹；依据在[逐项审查登记](../contracts/public-source-secret-review.json)。临时派生忽略表只含原历史精确指纹与这些已绑定外层文件/成员/行摘要的指纹；没有修改根 `.gitleaks.toml`/`.gitleaksignore`，不允许整个目录、规则或摘要模式豁免。任何被审文件字节变化都先拒绝，需重新核对具体内容；不得机械更新摘要。实际同一已审行换入合成凭据时前置验证失败1，随机新凭据由官方扫描器拒绝1，恢复原件后0。首轮未分类命中与审查后零命中原件均保留，最终源码仍须随完整gate重新扫描。
