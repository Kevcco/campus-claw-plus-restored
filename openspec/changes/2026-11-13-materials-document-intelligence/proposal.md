# 04E 资料文件解析、OCR与语义检索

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

2026-11-19执行范围更新：用户明确先在本机开发/验收、不提交、不处理GitHub。按[本机范围合同](../../../docs/contracts/local-development-scope.json)由小张先本机冻结、前阶段真实本机验收和原完整gate通过后推进A→B→C；功能/质量/安全/恢复目标保持。远端CI/合入/main及发布收口另留待办，不把本机通过写成远端完成。以下首PR及22 current/Target5描述保留起草时历史范围，当前实际状态见共享表。

## Why

04/06首版已完成本班UTF-8文本和字面关键词闭环，但教师常用PDF、Word及扫描资料仍不能直接进入系统，学生换一种表达也难以检索。2026-11-13组长明确将这些能力列入下一阶段，先推进PDF、Word解析，并要求OCR和语义检索有明确任务与验收标准；本变更需求、规约、实现、测试和收口统一由小张/zwh9616负责。该安排只覆盖04E，不变更其他成员既有变更责任。

## What Changes

- A优先实施：文本型PDF及`.docx`，提供本班授权上传、异步解析状态、原文件下载、规范化正文、页码/逻辑段落出处、关键词搜索及真实资料页面。
- B接续实施：扫描PDF与PNG/JPEG的中文/英文OCR，保留页码、坐标、识别质量及人工核对入口，按冻结样本计算CER。
- C随后实施：向量/混合检索，冻结嵌入模型与索引版本，按标注问题集验收Recall@5、MRR@10、出处准确性、班级隔离、故障和时延。
- 当前提交冻结A的六个`frozen`机器合同及正反例，22个`current`、原TXT路径、配置active键、运行镜像和数据库目标5保持。B/C任务和验收明确，但其输入/模型/配置/迁移在各阶段实施前另冻结，不提前接线。
- 登记小张统一负责的范围例外；GitHub至少一个有写权限账号批准、公共合同先合入再apply、G2/G3及真实验证要求保留，不虚构独立审查。

## Non-goals

本次不恢复07教学助手/批改或08成绩业务，不支持旧二进制`.doc`、`.docm`、密码文档、手写识别或公式结构化。OCR和语义检索是正式后续任务，当前不冒称已经实现；第一阶段不会把扫描件空正文标为ready。

## Impact

涉及04/06资料范围、公共合同、候选迁移000006、解析隔离服务及后续10-B真实服务登记。首个PR只提交规约、冻结合同与合同测试，不装配新业务。阶段依赖、失败处理、资源边界和验收见[design](design.md)、[验收表](acceptance.md)及[tasks](tasks.md)。
