## Context

2026-11-23 用户授权恢复 04E 真实模型复验，正式预热后 100 次混合检索采用 p95≤8 秒。模型查询 10 秒、公开搜索 11 秒及其他时限、供应商、模型、排名、质量、权限、出处和 20 元总预算继续按原合同执行。保留 v15 失败、全部费用和未确认占用。下一轮复用 1000 份现存向量，采用新执行标记。两种检索各 100 次与 6 次预热共最多 206 次调用，失败样本纳入统计，禁止自动重试或据正式题调参。历史记录按当次标准保留。 [本轮评测合同](../../../docs/contracts/semantic-v1/formal-performance-v1.json)

2026-11-22新拒答策略已按用户授权完成免费开发预检：独立policy01780bdd绑定manifest，原embedding profile/0.65/.08/RRF及全部时限/质量/20CNY不改；显式数值需在前10向量证据出现，hybrid原完整literal分支保持。Go/Python40开发行/4新Go/2新Schema及真实拒答红1→恢复0通过，9/10正确无答案、Recall5仍0.64/MRR10仍0.85；原基础40行和19domain/7HTTP/两旧保护全部保持。新100题已冻结为semantic-v3（50换表达/30精确/20无答案，查询字符串与旧正式/开发0重叠），同负责人出题不冒称独立人盲审，未评分/未发模型。formal-runtime-v8绑定原461+8额外应用输入及准确新执行器；下一步新两制品实扫+五同字节复用、免费1000artifact新head/新keyword100，再新206query-only正式复验及最终完整gate。旧v12无答案16/20失败保留，当前36/40/C3.1不勾、不归档。真实charged15322/held102400/available19882278微CNY、13unknown保持，不暂存/提交/远端/持有人旧预览。


2026-11-22用户已明确同意开发集拒答改进+新未见正式题复验。仅用既有338开发段/20开发query向量、零新增模型发送；词项覆盖36组无可行项，数值证据4组选择前10条：开发无答案7→9/10、Recall5仍0.64/MRR10仍0.85，尚非正式质量通过。先冻结refusal-policy-v1：原embedding profile/模型/供应商/0.65与0.08/RRF保持，新增独立检索policy身份并绑定manifest/index版本；显式新job复用1000artifact，旧新head必须互拒，不改SQL9。最终规范数值边界实现/开发复核、新100题及正式200+6查询/最终完整gate仍待，36/40/C3.1不勾、不归档。另当前response-write独立原verify581329ms在600秒内0，源/私有配置/预算前后同；准确8 HTTPS恢复四截图已逐张核对。独立audit两锁0漏洞/secret4536文件0均已过，但原完整gate第三轮仍check575298ms0后audit网络400失败1，绝不拼成整轮通过。真实charged15322/held102400/available19882278微CNY、13unknown全部保留；不暂存/提交/远端或动持有人/旧预览。


2026-11-22 用户明确同意document-wait-v1：仅资料向量构建模型上限8→20秒，Go私有RPC运输兜底21秒；请求自身query10秒与公开11秒、正式预热100次p95≤6秒、连接2/0.5秒、健康3秒、其他5秒、原完整门禁、供应商/模型/profile/排名/质量及20CNY全部保持。calibration_batch仍8秒×输入数。复用550/1000已结算向量、原13笔未确认及费用/标记全部保留；正式题0，新实现/新制品/续验与最终完整gate尚待，不提前勾C3。旧8秒文字为当时冻结历史。


2026-11-21 source-v4在复验原386后TLS准备约2018ms/canceled停止，新增provider发送/费用/held均0，原9unknown与386artifact保持，正式题0。免费60秒TLS-only探针确有先2ready后14个零idle样本，unusable约idle15~17秒，具体远端原因不武断认定。已先冻结tls-preparation-v1：最大3/desired2/idle20/lifetime300及doc连接2秒全部保持，仅用第三备用提前准备、至少2ready才退役合格idle、不触碰active lease。新6组双系统/备用守卫红1→恢复0已过；改后更严格usable探针5个零ready样本、最长约1.25秒，不能记完全无空档或正式性能。原DNS135证据按google_embeddings.py精确同SHA复用，新context851951与formal-runtime-v3当前461+2额外输入已冻结；原62/26/新制品扫描/默认HTTPS/完整gate仍另验。预算7234/86016/19906750微CNY、9unknown、35/40保持，不变模型/profile/质量/8与10与11/3秒/p95仍6，不暂存/提交/远端/持有人旧预览。


2026-11-21 C3实际source-v1在12/1000后于DNS阶段2003ms/absent停止，正式题0；原13RPC/费用147微元与私有9检查点保留。免费恢复已精确验证12artifact/13intent/1000来源、200权限拒绝和零自动发送，但独立DoH3冷取2超时，故formal-execution-v2仍未付费执行。按dns-preparation-v1只增加原TTL内后台认证续取，有效快照不受续取锁阻塞，过期仍2秒失败关闭；不延长TTL/换解析源/自动重发模型。当前正式源计划formal-runtime-v2绑定准确新context96044c及原461+新增1输入；旧formal-runtime-v1、旧context/前件/失败和所有质量/模型/10与11/8/3秒/p95仍6/20CNY/八unknown保持。新6组双系统及expiry红1→恢复0已过；原62/26、实际跨TTL免费路径、准确新gateway扫描/默认HTTPS与最终完整gate仍另验，35/40/C3不勾。


2026-11-21 C3实施前按[formal-runtime-v1](../../../docs/contracts/semantic-v1/formal-runtime-v1.json)冻结：先复用原真实HTTPS关键词基线程序准备100份/1000片段、100原件和100关键词查询，零真实模型/不加载真实provider配置；成功后停自有writer一致备份schema9，凭据/备份仅忽略目录。随后同一20CNY/八unknown，以原模型/profile/0.65/0.08在固定4CPU集合/总8GiB上限执行vector与hybrid各100正式题；主hybrid继承原开发合同、vector同阈值完整另报，禁止据正式结果调参。同一预热后100hybrid请求兼作唯一正式性能样本，p95仍6秒；全程逐次核对出处/模型、网络、索引、tokens/原生USD及预算估值，200对抗和停网关30准入/第31次429另验，不清配额、不把依赖失败当成功或空答案。初始只一个source job、最多1000document+206query=1206真实调用/最大预留4939776微CNY，无自动付费重试；任何失败保留费用/unknown/原标记，先审证再冻结精确continuation。query10/公开11/document8/health3/其他5秒及原全门禁保持；宿主20CPU/约7.62GiB可用与旧预览共存如实披露，不改全局资源。控制器尚未实现/执行，当前35/40，C3不勾，不归档或远端。


2026-11-21准确8 HTTPS恢复实施前冻结semantic-https-rollback8-v1：server/admin坚持442521ad留存的原始8镜像/ELF，核对完整tar/OCI/源码ZIP5a19ac，绝不改Target重编或拿HEAD6代8；回退frontend只在原8镜像上应用已冻结libxml2 r3安全补丁，静态资产/nginx.conf字节与mode不变，再严格同轮扫描0HIGH/CRITICAL才服务。MySQL8.4.13复用当前已审六RPM安全制品，解析/OCR复用准确同轮兼容制品，原旧8归档与SQL不改。新独占源8导入固定受控prepared8种子后，用真HTTPS新建旧会话、真实Word/作业pending202与原生浏览器cookie，停写实际备份；当前9 admin升级源库并留post9标记，另独占库恢复8以原8程序/安全8前端HTTPS验证旧session/全部格式/OCR/202，源9保持，无data-down。无真实项目模型调用、预算2894/81920与8unknown保持；原root600/180/300/600、子590/Compose15、RTO60分钟不改，新恢复段300秒更严并接原HTTPS子组，原SQL9四组/12边界与独立8/9恢复保留。当前只冻结尚未执行，33/40/C2/C3不勾；不操作持有人/旧预览/暂存/提交/远端。


2026-11-21用户已明确选择：模型query上限10秒、公开vector/hybrid上限11秒，正式固定资源100次预热查询p95目标仍≤6秒。按[query-latency-v3](../../../docs/contracts/semantic-v1/query-latency-v3.json)冻结；供应商/模型/profile/排名/质量/权限/出处、document8秒/健康3秒/其他业务5秒和原完整gate时限不变。七unknown与原费用/marker保留，不自动重发。下方5/6秒及更早文字为历史快照，不代表新候选已验；当前仍33/40，C2/C3不勾。


2026-11-20用户已明确保留当前模型供应商、允许延长查询等待：按[query-latency-v2](../../../docs/contracts/semantic-v1/query-latency-v2.json)冻结query模型5秒、公开vector/hybrid搜索6秒及固定资源100次预热查询p95≤6秒。模型/profile/阈值、质量/权限/出处、20CNY与六笔unknown、keyword和其他业务5秒/document8秒/健康3秒、原完整gate时限全部保持；旧1.5/2秒失败和历史文字保留当时含义，不算新时限已通过。当前仍33/40，真实新制品和验收另记。

基线main 7f0f32f60e9edf805f4ae548896e330ec8d6e5c3；01/02/04/05及06资料阶段已验收归档，22 current、Target=5，#43小陈实际批准5886559717及main CI43371464541已核对。04旧合同的256KiB TXT、原Citation和关键词语义保持；历史归档不修改。组长2026-11-13要求04E全部由小张负责。

## Goals / Non-Goals

阶段A让教师直接上传常用文本型PDF/`.docx`，本班学生能搜索、核对出处并下载原件。阶段B解决扫描件，C解决换种表达的检索。每阶段单独交付、记录实际结果，均不得以接口/测试样例冒充真实运行。产品仍使用“资料、班级、出处”；API内部Document类型不改变用户术语。旧`.doc`需用户先另存为`.docx`，不接受宏格式或密码，不执行嵌入对象、脚本、外链或文档指令。

## Decisions

### D0 责任、前置与第一批准入

2026-11-19本轮适用用户最新的[仅本机范围](../../../docs/contracts/local-development-scope.json)：当前不执行提交/推送/远端/CI/PR/main工作。小张先本机冻结准确合同与失败规则，前阶段本机真实验收及原完整gate通过后可按顺序进入后续本机实现；本机A已由04:15:43Z四段0及既有真实功能证据满足。A4.3/B3.2/C3.3中远端收口仍留待办，不冒称阶段发布或整体归档；后续恢复远端仍须实际保护和精确主干复验。此处只调整本机实施前置，不减格式/质量/出处/权限/故障/资源/预算/备份恢复要求，下段为原首批准入历史。

本变更规约、合同、前后端、测试、实际验收及问题修正均由小张负责；在collaboration登记仅04E的组长范围例外，不伪造第二成员或独立会话。当前G2/G3保持。首PR是A规约及机器合同冻结：六操作为frozen，22 current与运行Target5不变。该PR须按远端真实保护获批并正常合入、集成复验后，才能apply运行代码。此门禁不因统一负责人而删除；远端需要其他有写权限账号批准时只承担真实PR批准，不转移04E实施责任。

### D1 兼容与六个候选操作

新增独立Document资源承载二进制、异步状态及页/块位置，避免改变已验收Material/Citation、原TXT下载和05 Task含义。新增操作均Bearer，服务端会话提供当前班级，D2顺序仍为认证→动作→资源→业务；教师仅写任教当前班，学生只读ready。外班与不存在统一404；未授权读无存在性差异，无副作用。Origin若存在必须可信同源，不能信任客户端班级、角色或owner字段。

| 操作 | 成功 | 输入与失败 |
| --- | --- | --- |
| POST /api/v1/documents | 202 Document | multipart恰好title/file、必需Idempotency-Key；400/401/403/409/413/429/503/504 |
| GET /api/v1/documents | 200 DocumentPage | page默认1，page_size默认20最大50，ID倒序；400/401/403/503/504 |
| GET /api/v1/documents/{id} | 200 DocumentDetail | 仅path ID，无query/body；400/401/403/404/503/504 |
| GET /api/v1/documents/{id}/download | 200 原二进制 | 授权范围同详情；400/401/403/404/503/504；attachment/no-store/nosniff |
| POST /api/v1/documents/{id}/retry | 202 Document | 无query/body，失败可重试原因且累计attempts<3；400/401/403/404/409/429/503/504 |
| GET /api/v1/document-search | 200 DocumentSearchResponse | q Trim后1..2000码点，mode只keyword，top_k默认4最大10；400/401/403/503/504 |

q的Schema复用KeywordSearchParameters.properties.q：原值URL解码后先Unicode White_Space TrimSpace，再校验规范化q的字符串/1..2000码点/无控制字符；原值边界空白不计规范化长度。page必须整数、minimum=1、default=1，合同守卫精确断言这两个实际参数Schema，不能只检查x说明。所有未知/重复输入400，ID为1..9223372036854775807十进制字符串；空/负/溢出拒绝。HTTP数据库预算仍5秒，健康每请求真实MySQL Ping/3秒/原载荷；解析不放进HTTP事务或这个5秒预算。读取失败503/504，禁止降为200空结果。写配额与原04上传/重试按同一用户共享12次/Unix分钟，切班或幂等重放不重置；429有Retry-After。00既有Error错误码集合不增加；解析失败是Document.failure_reason，不把已接受202追改成400。

### D2 A阶段输入、状态与幂等

title先TrimSpace后1..200码点且无控制字符。文件原始字节1..10485760，整个multipart最多10551296；声明和流式实际大小都校验，超限413。文件扩展名只`.pdf`/`.docx`（不分大小写），签名须分别为PDF或ZIP；content-type仅为提示，不能只信任它或扩展名。非法格式400，扫描件不提前假报可检索。复杂结构、密码和损坏可在异步解析发现后落failed，GET如实显示原因。原始上传文件名不进路径/日志/响应，不跨资料复用下载令牌。

状态为queued→processing→ready/needs_ocr/failed。ready之前body=null、locations空，学生列表和搜索不可见；任一非空白PDF页只有图像且无可提取文字时，整个资料进入needs_ocr（不把其余页部分文字冒充完整ready），教师可下载原件、页面说明等OCR阶段，不能算A成功文字样本。空白无内容、损坏、加密或资源超限为failed。不得为了凑ready返回乱码/空文本。

幂等键ASCII `[A-Za-z0-9_-]{16,64}`，范围用户/当前班级/键，摘要覆盖格式、Trim后title及原始字节并使用长度前缀。事务内原子写Document、原件、queued解析作业和原202快照；并发20同键只建一份，同键异载荷409；提交后丢HTTP回执可重新授权再重放原202，GET查询后续真实状态。没有模型调用或解析进程处于DB事务内。

### D3 PDF / DOCX提取与出处

解析输出格式固定且所有对象闭合；以保留原始字节的独立文件版本为权威。PDF逐页提取，页码从1起；DOCX按正文XML顺序提取段落及表格单元格段落，逻辑块从1起，明确不伪造Word排版页码。页眉页脚、脚注/批注、图片、公式和复杂版式不保证首版完整还原，语料清单须逐项声明覆盖/不覆盖；发现正文缺失不能笼统声称该文件成功。

正文仅移除一个开头BOM，统一CRLF/CR为LF，不做NFKC改写，保留Unicode正文；页/逻辑块以两个LF分隔，空白块不产生引用。DocumentLocation为kind=pdf_page/docx_paragraph/docx_table_cell、unit>=1、全局Unicode码点半开区间char_start/end；区间不能含其他块或越界。PDF页单元可含换行，DOCX块类型区分普通段落与单元格。DocumentCitation的quote必须逐字等于当前持久正文的这个区间，并与文档版本、页/块一致；URL是受保护站内API路径。

关键词片段最大2000码点，重叠200，不能跨页或DOCX逻辑块；按document id倒序、location unit及片段序号稳定排序。引用最多2000码点。查询和total/列表在同一请求读快照，跨请求不许诺offset分页快照。先按当前班级/ready过滤，再回读同版本持久正文检查quote、位置及授权；损坏503，外班候选永不返回。Document/Citation不复用旧Material ID空间来掩盖类型差异。

### D4 解析隔离与资源失败

生产候选为私有解析服务，仅backend与该服务加入独立internal解析网络，无主机端口、无ingress/data网络、无数据库或模型凭据、无互联网出站。解析器仅接收本次有界字节及format，不能接收路径或URL。每次工作使用临时目录，读取固定文件，不解析宏、嵌入程序或外部资源；成功失败都删除本作业临时文件。服务非root、read_only、cap_drop=ALL、no-new-privileges、tmpfs<=64MiB、memory<=512MiB、cpus<=1、pids_limit<=32；并发上限1。每作业子进程墙钟30秒，超时/OOM需终止并回收子进程，状态失败而非无限processing。

PDF最多200页、解压内容流累计32MiB、规范化正文UTF-8最多2MiB。DOCX ZIP最多2000项、正文逻辑块最多20000、展开总量32MiB、压缩比<=100、XML拒绝DTD/实体，拒绝路径穿越、重复项、加密ZIP及缺失document.xml；实体/外链不访问。文件上限不能替代展开/CPU/内存限制。候选PDF库pypdf7.0.1（BSD-3-Clause）；DOCX先用标准ZIP/XML读取，依赖最终轮子SHA、Python固定镜像摘要、离线安装/许可/漏洞审计须在A实现前锁定并留证。来源见[选型证据](research.md)。

解析服务连接/令牌等只登记planned；精确键、超时、失败路径和镜像清单须与A实现原子激活，当前.env.example不新增非active键。已ready资料、旧TXT、身份及健康不依赖解析服务可用性；解析服务不可用的新上传在原事务前503，不留半份资料。解析中故障按失败状态/可重试语义处理，禁止伪造成功或把错误写入原文。

D4实施顺序补记（2026-11-13）：#45已按远端实际批准正常合入并完成main复验，首个apply子包仅提供离线stdin解析核心及隔离镜像实测，不提供监听端口/网络RPC/数据库/队列/页面。命令仅接格式及有界字节，输出私有结果字段和冻结失败原因；具体协议/限制见[组件说明](../../../document-parser/README.md)。check执行40份固定语料、25类负例与边界；verify在原四生产镜像验收之外另扫候选解析镜像。Compose默认服务、current操作和Target5不变，不把候选镜像或CLI验收计成A全链路交付。私有RPC/active配置及准确DDL仍须先冻结再进行持久集成。

### D5 持久作业、迁移与恢复

2026-11-19 D4停机修复补记：按[有界停机合同](../../../docs/contracts/document-parser-shutdown.json)先冻结后修复默认私有解析器SIGTERM/SIGINT与内部取消监督，保留非daemon请求线程等待、自有进程组kill/wait及原15秒宽限/30秒解析/600秒门禁。共享server/runner改变后OCR候选须准确新版本/新实际原件，旧合同/包/结果保留；不借此次维护激活OCR、模型或后续阶段。真实测试与完整gate状态见共享表。

A1后半精确冻结候选见[integration-contract](integration-contract.md)、[机器配置/预算/迁移合同](../../../docs/contracts/document-integration.json)及独立私有OpenAPI。仅冻结DOCUMENT_PARSER_URL/TOKEN和两个内部操作，不加入公开OpenAPI/current或空样例；当前解析CLI及22 current/Target5不改。候选五表SQL位于docs合同目录而非backend embed，原SQL/manifest/服务清单保持。只有本候选实际获审合入后，后续实施才可按准确合同接线，不能把合同检查或隔离SQL探针称为真实迁移6/持久RPC验收。

预留候选000006（不等于已发布SQL或Target6）：documents、document_locations/chunks、document_parse_jobs及document_idempotency的准确DDL、摘要、结构漂移及隔离恢复5方案，另在A实现前核对。不能修改000001..000005或现有表语义；server/admin届时同提交精确切6。持有人升级须停写/一致备份、离线迁移；失败前向修复，保留新库，在隔离环境恢复5备份验证旧制品。空down仅测试，不用于生产回退。

解析作业独立于05批改Task，不让05开始claim生产任务。轮询1秒、并发1，claim生成owner与递增epoch，lease60秒，20秒heartbeat；写入须完整校验owner/epoch/processing/未过期租约。进程在原件写入、claim及解析结果提交前后真实kill/restart，旧owner不得发布；原子提交正文/locations/chunks/ready，失败回滚。累计尝试最多3次；崩溃后可接管，最终耗尽failed。retry仅允许failed且原因parse_timeout/worker_interrupted/internal_failure、attempts<3，并发只生效一次；ready/needs_ocr/终态不合法重试409。身份切班/退出后旧凭证仍拒绝，日志不写字节/正文/文件名/路径/令牌。

### D6 A阶段页面及真实验收

复用06主题、资料术语和身份客户端，在“资料”内提供“文本资料 / PDF与Word资料”两个明确入口；新列表、上传、详情、原件下载、失败重试和出处页/块定位走Document合同，旧TXT链路不变。路由候选/app/materials/documents、其upload和/{id}，不在current前启用；先制作同版本四态/长内容/360与1440/键盘/原生200%样板，由小张实际核对，再接真实服务。只显示解析后的转义正文，不运行原PDF脚本或Office内容，不把链接当成公开附件。

完整验收须真实HTTPS双班教师/学生、原字节下载、40份清晰文档核心正文、出处逐字/页/块、扫描件needs_ocr及20类负例、真实超时/进程kill/OOM/重试/DB重建、原01/04/05回归及原完整gate、五个生产镜像实扫/同轮运行ID与清理。具体样本和阈值见[验收表](acceptance.md)，目标尚未测量。

### D7 B阶段OCR（正式排期，A真实验收后进入）

2026-11-19本机B完整接线按[冻结运行合同](../../../docs/contracts/ocr-runtime-activation.json)实施：默认最终为精确Target8、独立OCR令牌/网络、镜像内服务入口、七操作和图片原件、监督worker及真实恢复/六制品/HTTPS验收。本轮先实现镜像入口和显式NewOCR候选，默认运行仍保持6直到同一工作树中的配置/接口/部署/检查原子切换；不把构造器或隔离夹具当实际默认交付。SDK/核心/模型与旧证据保留，新入口/取消代码形成准确新镜像与真实回归，不再用已暴露集选参。进度与限制见[本轮报告](../../../reports/changes/04E/ocr-service/README.md)。

B1冻结PDF扫描页/PNG/JPEG的格式、像素/页数/总量与任务预算、语言包、识别引擎/版本/许可、bbox坐标和quality规则；不得直接放开图片上传。B2实现文字层优先、无文字页OCR和中英方向校正；存原页、bbox、识别文本与来源，识别低质进needs_review，不能计ready或充当模型置信结论。B3实现教师核对/修正文并增加版本，旧出处不能漂移；重新生成索引并使旧会话/版本引用失效规则明确。B4执行冻结50页集CER/定位、模糊页拒绝、真实限时/中断恢复/班级隔离与全门禁。此阶段开工前冻结状态、校对写接口、迁移及配置，不能只把A的needs_ocr文案改成ready。

2026-11-19 B显式候选验证补记：小张先冻结[source-pipeline合同](../../../docs/contracts/ocr-v2/source-pipeline.json)，再扩展独占prepared7验收驱动的`--source-runtime`模式；只验证准确源码镜像内代码与原持久链路，不挂宿主识别代码。旧`--selected`候选守卫保留，默认运行与A/B/C依赖顺序不变；真实结果不足不得勾B2/B3或推定远端/main完成。

同日B输入准备：小张先冻结[runtime-bundle合同](../../../docs/contracts/ocr-v2/runtime-bundle.json)，将既有准确原生构建上下文107个公开输入封装为本机离线验证包。恢复只写workspace/output内新目录，全部大小/成员/类型/SHA先验证、拒绝覆盖与路径/链接攻击；新目录无缓存构建及镜像内实际探针单独留证。不引入默认服务/配置、模型调用或阶段提前验收；正式分发与精确新制品质检仍待。

### D8 C阶段语义/混合检索（A可用语料，B验收后进入）

2026-11-20 C2持久构建组件：管理意图/原202、按班级的显式失败重试、同源完整head复用和force新generation已实现。后台并发1/60秒lease/20秒heartbeat/1秒监督，每来源先持久planned再持久dispatched，事务外单段RPC；未发送planned在新owner/epoch下沿用原ID，旧owner不能获发送许可。已dispatched或settled却缺artifact的恢复只持久失败worker_interrupted，不能自动换ID重付；显式教师重试创建关联新job，可靠artifact按本班/profile/source/input严格复用。结果状态/向量/item/progress同事务，源/模型身份/完整数量/当前租约在发布事务复核后才原子complete、切head和任务成功，失败不删旧head/旧费用。组件采用合成模型+真实SQL，尚不作为项目真实模型或实际kill/心跳/活动停机/公开HTTP/页面完成。source-input-v2已将显式document精确对齐既有最长来源17185 UTF8字节，query和旧/校准12288、原预留/价格/时间及封存profile不改；原OCR必需url补齐并用实际SQL输出双路径验证。证据见reports/changes/04E/semantic-management、semantic-build-worker和source-input-guards-v2，默认8未激活。

2026-11-20 C2内部读取组件：来源清单读取和模型后复查先按既有user→session→membership顺序重新授权，所有epoch/head/manifest/来源均使用同一RR一致读，不把current locking epoch与更旧MVCC来源混用。索引读取先绑定本班完整清单、准确profile identity SHA/complete head/epoch/数量，再按本班generation加载已settled且来源字段/三个摘要/单位向量均正确的artifact。查询准入按user主键串行持久30次滚动60秒，跨会话/班级/进程不重置；SearchService在原2秒总期限内按准入→索引→唯一query attempt→最终新鲜授权/head/全清单执行，合法空完整索引不调模型。内部组件/合成存储向量和真实Go↔Python健康互通不代表实际embedding构建、公开HTTP或C3。构建worker接线前还须对齐既有最长4096码点OCR引用与私有RPC单输入UTF-8字节上界，不能静默截断/遗漏有效来源或变更封存模型/阈值。实际证据见reports/changes/04E/semantic-sources、semantic-index-reader和semantic-gateway-health；默认8不激活。

2026-11-20 prepared9来源发布接线：仅未来schema9装配设置DocumentQueue/OCRStore.SemanticIndex=true；默认8保持false，完全不读取新表。发布事务先按可信class取得source_epoch锁，再取得文档/head锁，索引发布亦须保持epoch在前；解析ready或教师新发布review在同一事务递增，旧回执重放不递增，raw OCR不进入语义源，失败/中断全部回滚。不得将该内部准备开关暴露为用户配置或越过默认9原子激活；不是索引worker/搜索HTTP完成。

2026-11-20 C2先提供available prepared9，默认Target8/current35/active17/六制品保持。精确前缀迁移/repair及真实12中断、实际8与9备份隔离恢复已有组件证据，准确回退基线选用新安全维护通过的schema8留存。prepared阶段新增显式check:semantic-migration，不提前写成默认9或语义可用；默认C2激活须原子纳入新运行门禁、原时限及实际已审制品HTTPS恢复。旧SQL1..8和历史证据不改。见reports/changes/04E/semantic-migration9。

2026-11-20小张本机准确冻结C1.2：[机器合同入口](../../../docs/contracts/semantic-v1/README.md)、公开/私有单源Schema/OpenAPI、模型profile、runtime八候选配置及数据/预算/出站边界、SQL9十表/11步/实际结构和恢复规则一并以contract-lock绑定。9组合同/语义及真实MySQL约束和关键红绿已通过；此前完整门禁只证明开发校准树，本批新完整门禁另验。候选不改变默认8/35/17/六制品，C2真实服务/索引/页面、C3正式质量与权限/性能仍待；不因单独排名核心匹配40次既有开发结果宣告完整语义已可用。

C1先冻结100份资料/1000片段/100问题的标注集、开发/盲测分离、精确模型/维度/版本、分块/索引版本、供应商出站与密钥/预算和降级策略；未定模型不得声称向量能力可用。C2实现按班级和ready版本过滤的向量索引/删除重建、查询嵌入、keyword/vector/hybrid及明确融合规则；返回前回查持久正文，向量payload绝不作为授权依据。C3真实模型/索引评测Recall@5、MRR@10、换表达增益、无答案和200次越权请求；不把mock嵌入或固定检索结果算真实模型证据。C4固定4vCPU/8GiB测p95、tokens/费用、超时/限流/索引落后/模型不可达；vector/hybrid依赖失败503/504，不静默谎报空命中或偷换keyword；用户可明确选择仍可用keyword。真实embedding与索引许可/数据去向批准后才接线，不恢复07教学生成业务。

### D9 阶段完成与证据

A、B、C在tasks分别勾选；每条场景记录实际版本、命令、环境和正常/失败/边界证据。合成合同测试仅证明声明；PDF解析/OCR质量、真实嵌入及另一会话只能以实际执行记通过。每个提交同步共享表04E及关联06行，旧04/06归档保持历史范围。远端保护仍阻断缺批准/缺检查/冲突，按expected_head正常合并、复验main后才记对应阶段完成；整个change须A/B/C任务和主规约同步全部完成后才整体归档，不在A完成时把未做的B/C一并归档。
