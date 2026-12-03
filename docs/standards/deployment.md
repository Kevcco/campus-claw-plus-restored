# 部署运维规范

2026-11-29 当前整轮等待按持有人授权更新：[gate-wait-v2](../contracts/gate-wait-v2.json) 的 check/verify 各900秒，audit180秒和secret-scan300秒不变；所有子项、恢复、业务、模型、质量与费用约束保持。下文及旧回执中的600秒属于历史总等待，不追改历史结论。

2026-11-19本机OCR默认接线候选：按用户仅本机授权与[冻结运行合同](../contracts/ocr-runtime-activation.json)，本工作树源代码已切精确Target8、35 current、17空active及六服务；正在同步页面/校验器并执行真实恢复与默认HTTPS验收，尚不能记B完成或本候选完整gate通过。持有人数据库和既有预览未升级，旧SQL1..8不改，公开健康仍仅3秒真实MySQL Ping；无付费项目模型调用、CNY20保持，不提交/推送/访问远端。以下较早的默认6/28/15/五服务均为历史阶段；05:03 gate只证明此前6的兼容基线，不代本候选验收。

2026-11-19解析器停机维护：按[停机合同](../contracts/document-parser-shutdown.json)先冻结后实现。默认私有解析器显式处理SIGTERM/SIGINT并停止接收新连接，内部取消监督仍等待自有进程组和非daemon请求线程，保留原Compose15秒宽限、解析30秒及完整gate600秒。新PID1/慢输入/真实子进程取消守卫必需；Docker命令0不能代替进程退出0。共享OCR候选须准确新版本和实际重新验证，旧原件保留。该维护不放行OCR/模型/新配置或阶段完成；实际结果见[停机证据](../../reports/changes/04E/parser-shutdown/README.md)。

2026-11-19真实制品约定：依赖audit使用现有固定Node22工具链镜像执行两原命令，不改变180秒外层门禁或HIGH阈值；只读公共包元数据与自有启动器、临时缓存、非root/512MiB/1CPU/32PIDs/无host凭据，实际配置与文件摘要核验后才审计，拥有者标签清理。MySQL原固定来源/验签/版本/RPM/许可保持，最终以scratch空基底复制完整有效文件系统，精确保留原环境/entrypoint/CMD/卷/端口等12项配置，实际包身份和单层制品必须重验；不改SQL、Target6或持有人数据。两项合同均先由小张冻结，原实验与失败保留，详见[制品修复](../../reports/changes/10/runtime-artifact-remediation-20261119/README.md)，不凭原型或扫描单项声明已完整验收。

2026-11-19准备合同revision2缓存补记：实际一次性独立库下载/扫描77603ms，原600秒有界verify仍超时。独立解析器改用单独工作区持久公开漏洞库，与生产库分离；两库各持独占PID锁，`prepare:scan-db`可按原每项15分钟并行准备两库。实际扫描仍正常检查新鲜度/必要更新、逐制品重扫并保留元数据，无skip-update和漏洞忽略。公开工具缓存有意保留，随机容器/镜像及私有夹具的清理要求保持；这不是新增业务服务、配置或部署，也不宣称冷缓存/完整门禁已通过。

2026-11-19运行准备调度revision4由小张先冻结[准确合同](../contracts/runtime-preparation-schedule.json)：生产制品与独立组件先并行；制品通过且独立核心/RPC/健康/Go互通全部通过后，由受控Node子进程私有IPC通知，才允许优先启动HTTPS，下一空闲时隙启动SQL。HTTPS可与后续独立镜像扫描重叠，最高两组；最终扫描仍必须通过。消息只含本轮标识/镜像/源码摘要，父进程绑定实际子PID和最终报告，缺失/错误/重复不得通过；独立失败等终态后保留运行诊断且整体失败，生产失败阻断两运行组。scan取得独占锁后仅清旧的三个固定JSON输出，不动归档或他人锁。原命令/断言/资源及核心180秒、总600秒不变。旧revision3的558564ms失败及核心单跑87031ms诊断保留，不拼作新完整成功。

2026-11-15本批04E公开接线：前置#52/#53/#54/#55已获Kevcco实际批准并正常合入，精确main d874b66完整CI43675360843及原件已核验。本候选将已批准#45的六个Document操作原子转current（共28），提供真实PDF/Word列表、上传、解析状态、关键词出处、原文及原件下载；沿用#49样板方向，用户本轮明确授权继续真实页面。持久异步解析保持Target6/15空active/五服务，持有人库未自动升级，生产进程不执行DDL。OCR与语义检索仍列后续任务。本批最终门禁、浏览器、远端批准和main复验以共享表为准；下面较早日期的候选状态属于历史记录。
当前默认运行frontend/backend/MySQL/document-parser，离线admin为tools profile；MySQL命名卷持久化，无模型服务。00只落合同和阶段规则，不加容器。后续依赖必须G2及自身规约批准后引入，同时更新接口、探针、测试及规则；违反本文件须修复并重新验证。
| 条目 | 规则/示例 | 检查 |
| --- | --- | --- |
| 构建 | Docker分阶段；依赖精确锁定，基础镜像固定摘要；Go静态程序仅复制运行产物，前端仅复制dist | 干净目录同提交构建；禁止COPY .env与使用latest标签 |
| 环境配置 | 开发/测试/生产隔离，同制品换运行配置；config-register.active登记键/所有者/必需性/缺失行为/超时，当前active键以登记表为准 | 样例空值且与active精确一致；HTTP_PORT原失败/恢复断言保留，新增键须新场景 |
| 端口 | 后端/MySQL不发布主机端口；前端仅127.0.0.1:IDENTITY_HTTPS_PORT→443，同源HTTPS | 8080是示例，可用空闲端口写入.env并记录；不得停止无关项目来抢端口 |
| 主机入口 | 仅frontend加入Compose自管ingress bridge；proxy/data内部网络及可信代理精确/32保持，backend/MySQL/admin不得加入ingress | verify必须从实际主机访问发布端口验证可信CA/SAN与健康、匿名拒绝、停机及重建；容器内443成功不能替代主机入口或真实浏览器 |
| 健康 | /health免认证，200与status=ok、dependencies.mysql=up；失败503/status=error/mysql=down；镜像内/server --healthcheck检查真实状态/类型/载荷/标识 | 容器healthy而非仅running；不依赖镜像有curl |
| 停机 | SIGTERM/SIGINT停止接新请求、10秒内排空；Compose停止宽限15秒 | 单元验证在途请求完成；实际容器停止后不再提供本项目响应 |
| 日志 | stdout每行JSON，ts UTC RFC3339/level/module/message/request_id；请求加method/path/status/duration_ms | 启动request_id=null；HTTP标识非空、同X-Request-ID，禁止敏感值 |
| 发布留痕 | docs/lesson-07/记录实际运行及批准的范围调整；docs/verification.md仅索引；本轮由C按调整范围在B分支归档，合并和标签另行处理 | 不跳过自动门禁、不冒称未执行结果或他人批准 |
| 回滚 | 仅本项目compose down，再用上一已验收提交及其配置构建启动 | 没有上一可运行版本时明确未演练，不用停机当回滚成功 |

## 后续运维约束
- 新运行证据写reports/changes/<编号>/。00/10按G1/G2/G3分阶段交付，所有业务合并需G3；旧骨架归档例外不能自动扩展到新change。
- 新增必需依赖down时按受审合同响应503并阻断依赖它的流量；LLM暂时失败不等于所有资料浏览不可用。当前health真实检查MySQL，禁止回退空依赖。
- 观测至少请求量、错误率、p95耗时、依赖状态；错误率5分钟>5%、p95>500ms或依赖连续失败3次通知当周负责人，C主责排查恢复。本轮未接告警系统，不宣称已运行。
- 数据迁移先加字段→双写→切读→最后删旧；已发布迁移不修改；旧版本须兼容，有备份和回滚/补偿。
- 有持久数据后每日MySQL备份/Qdrant快照保留7天，RPO24小时、RTO60分钟；C在隔离实例恢复演练并记录实际耗时。本轮无数据备份任务。
- 后续写接口/AI按主体限流并在对应规约规定配额；超过配额429且给重试建议。当前无这些业务。
发布相关变更按campus-release-check执行；用户实际授权决定远端操作范围，技能不额外授予权限。

## 记录单位例外
JSON日志正式验收对象为Go应用输出，HTTP完成日志使用duration_ms；Nginx仅提供辅助JSON访问日志，其原生request_time记录为duration_seconds，不冒充毫秒。Nginx内部诊断按原生错误日志处理，不将其作为Go应用JSON证据。

## 本轮归档范围例外（2026-10-29）
请求人明确取消B本人独立复现、SC-19完整本地门禁补证和其余成员评审记录作为归档前置，采用C真实运行/页面/新会话证据及完整CI结果。取消项不勾成执行成功，历史失败记录保留；CI步骤与失败阻断机制不变。本次只在B现有来源分支归档、同步主规约并严格校验，不包含远端合并或发布标签。此例外优先于发布检查技能中的旧跨机器/逐人验收流程，仅适用于本次变更，详见[归档记录](../lesson-07/archive-record.md)。

## 01身份阶段的冻结与启用

2026-11-06 公共修订见 [identity-public-contracts D1—D3](../../openspec/changes/archive/2026-11-06-identity-public-contracts/design.md)。历史skeleton仅空依赖健康、active HTTP_PORT；当前默认入口已激活identity阶段，[七个身份键与五个接线键](../contracts/config-register.json) 和 [identity 阶段](../contracts/identity-phase.json) 现已同步默认入口；部署实测与最终终审状态见共享表。01 引入 MySQL 的同一受审实现提交必须同步实现、探针、Schema/OpenAPI 当前引用、配置激活/空样例、规范和全部用例，不能同时接受两种成功载荷。

启用后健康每请求真实 Ping、3 秒总预算，up 为200、down/超时为503，保留服务端标识和日志且不泄露连接信息；业务数据库5秒预算/503与504边界另按01规约。HTTPS和DB均验证可信证书，后台不读取离线迁移凭据；七键按使用进程验证必填/空白/非法，失败非零。MySQL初始化/卷/TLS接线输入随01子包先登记后使用，真实值不入Git/镜像/日志。真实数据库、证书和迁移恢复仍需01执行验收，合同用例不能替代。

01生产接线补记：R7五个输入已经小张接受并在同一实施提交激活；本机状态文件、数据库初始化SQL、凭据env文件和TLS私钥仅置于忽略的运行目录，均不进入构建上下文/镜像/日志。backend只挂CA并取得DML连接，admin只在离线tools读取DDL连接；默认启动不自动迁移或初始化。原骨架健康回归已迁移到唯一MySQL健康合同，历史archive不追改。

## 04资料已验收基线（历史目标4，当前目标见05）

04按已批准规约及#25机器合同启用六个资料操作，04当时共13个current操作；当前05已启用后为22个current操作，实际终审/合入/部署见共享表。资料只信任01服务端会话的当前班级；教师写、学生只读本班ready，拒绝伪造身份头，外班与不存在同构404。原文与幂等记录事务提交，索引另事务全写并ready；失败回滚片段，显式重试。引用同快照复查持久原文/班级/版本/码点，损坏503，业务预算5秒超时504；写按用户共享12次/分钟配额，客户端Origin出现时必须同源。

000004只追加三张资料表，离线admin/server精确目标4；已有版本3先停写备份再升级，dirty/摘要/结构漂移阻断，不自动force/down。旧程序拒绝4，回退在隔离库恢复升级前备份并实际验证，升级后库保留；不保证升级后写入随旧版恢复。配置键、服务、可信TLS、健康3秒真实Ping及01六个SQL不变；不引入模型/外部索引。测试与真实证据见reports/changes/04，CI不代替搭档独立终审。

## 06已确认的有界网关例外

06 design D2a/D5经用户2026-11-11明确确认，仅在默认Nginx http上下文设置`large_client_header_buffers 2 32k`，容纳2000码点查询最坏约24KB的百分号编码请求行；大缓冲合计64KiB且按需分配，不新增环境键，不改认证、代理信任、日志、数据库或应用查询上限。真实默认HTTPS须验证合法2000非BMP查询200、2001码点应用400、超过32KiB请求行仍414，受控红绿和原完整gate/四镜像必须保留；断言已加入原容器回归入口。具体版本及本人/独立终审状态见共享表，不能据CI推定长期部署或他人批准。

## 05已验收的作业与持久任务基础

#35公共冻结及#38迁移、#40 HTTP、#41 worker均已由对应负责人批准并合入，main d06198d完整CI43362518043通过；当前追加000005五表与真实摘要，server/admin共用精确Target=5，旧01..04 SQL字节不改。已有4须停写、保存一致备份后离线升级5；dirty/摘要/结构/复合FK或二进制原键漂移阻断，只有显式前向repair5校验一致后清dirty。隔离恢复4备份并使用实际已验收旧制品复验，保留升级后5库；down只允许完全空的可丢弃测试库，不能用于持有人回退。

九个05操作已随#40与实际运行装配、登记及检查原子切为current，连同六个身份、六个资料和健康共22个current操作；提供真实授权、同事务submission/task/outbox/原202快照及重试/取消HTTP规则。生产无执行器，始终真实pending；无新配置/服务/假批改开关，不代表持有人数据库已升级。原健康/TLS/账号权限保持；真实本机、CI及搭档终审见共享进度表。

05已验收的worker机制提供持久调度/60秒租约/20秒心跳/完整owner-epoch-running-未到期条件、三次总上限及原子结果适配器。生产仍不绑定执行器/结果适配器，不claim且真实pending，无新HTTP/配置/服务/SQL；测试执行器及回执表仅在测试二进制/隔离库。完整21场景、真实验证、最终gate及独立终审以共享表和reports/changes/05/archive-review-2026-11-13.md为准，不视为AI/成绩/页面交付。

## 04E新解析服务仍为候选

[04E D4/D5](../../openspec/changes/2026-11-13-materials-document-intelligence/design.md)计划引入私有解析服务和候选迁移6；本次不改Compose、镜像、active配置、探针或Target5。A实现前锁定精确依赖/轮子与基础镜像摘要、无外网/无数据库秘密/只读/CPU内存进程时限和健康失败规则，同提交激活配置及真实五镜像实扫/运行清理。OCR、嵌入和向量存储在各阶段独立冻结，旧TXT/ready读取及MySQL健康不得被解析依赖拖垮。

04E首组件补记：#45获审合入并经main复验后，新增document-parser离线候选镜像，不加入默认Compose或服务批次。check实际应用network=none/read-only/nonroot/cap_drop/no-new-privileges/512MiB无swap/1CPU/32PIDs/64MiB tmpfs，内部子进程384MiB/30秒并回收进程组；verify保留原四镜像和运行验收，结束后另外扫描此候选的实际不可变镜像与pypdf包并清理自身资源。该候选扫描与未来五生产镜像/真实RPC健康/持久恢复验收分列，不能据此启用active配置或Target6。见[组件边界及命令](../../document-parser/README.md)。

04E本批只冻结[I1—I4](../../openspec/changes/2026-11-13-materials-document-intelligence/integration-contract.md)和两个候选键，默认Compose/active配置不变；私有健康不替代公开MySQL健康。check追加独占临时MySQL候选DDL探针，使用已锁定同源MySQL镜像、network=none/不发布端口、临时内存数据盘和随机本机临时秘密，结束只清理自身容器/tag/秘密文件；不接持有人库、不写runtime schema_migrations，不冒称目标6/dirty/修复/隔离恢复完成。正式升级仍须真实5备份、五DDL中断、前向repair6及隔离恢复5后再验收。

## 04E迁移6实施候选（本轮待审）

依据已批准#48的I3，本候选逐字追加000006，server/admin共享精确Target6，000001..000005字节不改。available只表示嵌入代码，持有人库未升级；仍须停写/一致备份、离线migrate，dirty/摘要/完整结构漂移阻断，仅显式前向repair6。五新增表全部空且明确可丢弃集成库才允许测试down；方法仅integration构建存在，无生产CLI或force/down入口。当前22 current、13 active与两frozen键、四默认生产服务和MySQL健康保持，解析服务未生产装配。实际五DDL/备份恢复与完整门禁结果见共享表，未验不记通过。


## 历史：04E私有生产接线候选（2026-11-14，现状见本文开头）

本分支组合待审#52客户端、#53队列、#54迁移6，默认server在精确Target6/TLS/DML连接检查后启动独立资料worker；不自动DDL，不绑定05批改执行器。仅新增DOCUMENT_PARSER_URL和DOCUMENT_PARSER_TOKEN两active键（共15，样例全部空值），固定origin http://document-parser:8091，32随机字节canonical base64url令牌，非法/缺失启动非零且不回显。原身份12键及HTTP_PORT不变；两个新值在根本机.env，Compose只给backend两个键、parser仅TOKEN，admin/MySQL/frontend不取得它们。旧backend.env和admin.env仍严格分离。

默认Compose新增document-parser及backend/parser专属internal document_parse网络，无宿主端口/数据网络/数据库或模型秘密/外网；nonroot65532、read-only、ALL cap-drop、no-new-privileges、512MiB无swap/1CPU/32PIDs/64MiB tmpfs。私有认证探针仅自己环回、500ms总预算，Compose timeout1秒；公开健康仍只真实MySQL Ping、3秒预算。backend不depends_on解析器，解析器缺席时旧身份/TXT/ready/05功能可启动和读取。私有HTTP 35秒独立于5秒SQL；worker并发1、数据库UTC60秒租约/20秒心跳/1秒轮询/三次上限，SIGTERM取消不发布半结果，数据库失败后监督恢复而非永久停工。

四生产制品的原门禁原样保留并扩为精确五制品扫描/同ID运行；原内核/RPC互通及离线扫描另保留。新增队列入库验收只使用可信测试夹具，不声称六个公开Document HTTP或UI已实现：这六个操作仍frozen、当前公开22个，后续授权上传/预检/重放/搜索/下载另交。原TXT资料功能保持。OCR与语义/模型配置未启用，MCP出站例外仍disabled。迁移/停写备份/隔离恢复5仍按#54规则，持有人库未升级。

本节替代下方历史04E段落中“生产未接线/13 active/四默认服务/Target5”的本分支现状描述；main实际状态、验证/待审及最终依赖以共享表和[本批报告](../../reports/changes/04E/document-runtime-2026-11-14.md)为准。候选实施不表示已获审或可绕过#52/#53/#54真实批准。

## 2026-11-16 OCR迁移恢复的结构等价规则

固定MySQL8.4.13的mysqldump/restore会给enum列补写CHARACTER SET utf8mb4，而显式utf8mb4_0900_bin已唯一确定字符集。结构比较只在enum列且排序规则恰为utf8mb4_0900_bin时去除这段冗余声明；latin1/其他排序规则、类型/列序、索引/FK、默认值和CHECK/执行状态等仍逐项严格拒绝。此例外有真实失败/恢复DDL、正反例及结构守卫红绿原件，不将不同数据库含义归为同一结构。OCR迁移7先作为prepared嵌入目录，当前运行Target6与只允许空库的测试逆向保持，持有人升级须另有正式接线和备份流程。


2026-11-16 DI-SC-14运行调度：五制品扫描仍为前置，之后HTTPS/持久worker套件与独立身份/迁移/恢复SQL套件可并行，各自随机项目/可信凭据/数据库/网络/端口/输出目录保持隔离；仅共享只读源码和支持并发的Go缓存。两套全部settled后才能核验同轮证据、源码不变及清理五制品。任一组非零/超时/取消或缺少证据均阻断；制品失败两组均不运行。原gate verify600秒与子段590秒、所有旧断言及门禁不改。真实调度通过须以干净候选完整gate另记，子进程守卫不代替容器集成。

## 2026-11-19 本机未提交源树验收

用户当前不授权提交和远端工作，完整gate仍执行原check/audit/secret/verify；秘密扫描增加未忽略公共源树与深度6归档扫描，并在结束核对源字节不变。逐项公开非秘密审查只允许绑定具体字节的指纹，具体规则见[安全规范](security.md)。本机gate通过不代表CI/main或持有人部署；真实配置继续仅留忽略目录，当前默认8不得自动升级既有6安装。
