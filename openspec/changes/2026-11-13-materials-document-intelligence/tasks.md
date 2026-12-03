## 0. 阶段安排与责任（全部小张）

2026-11-23，04E v16 真实复验完成。复用 1000 份向量，两种模式各 100 次，另有 6 次预热。向量 86/100、混合 50/100 成功。64 次模型超时全部发生在发送后等待响应头阶段。混合 p95 为 10.283 秒，超过 8 秒，完整质量未能判定。200 次权限检查零泄露，440 个实际响应通过双路径合同校验。新增已确认费用 0.000642 元，64 笔新增待确认和旧 15 笔全部保留。七个审计镜像及隔离测试服务已清理。04E 仍为 35/40，C3.1/C3.2 保持待办。 [正式复验结果](../../../reports/changes/04E/semantic-formal-evaluation/query-v16-manifest.json)

2026-11-23 用户授权恢复 04E 真实模型复验，正式预热后 100 次混合检索采用 p95≤8 秒。模型查询 10 秒、公开搜索 11 秒及其他时限、供应商、模型、排名、质量、权限、出处和 20 元总预算继续按原合同执行。保留 v15 失败、全部费用和未确认占用。下一轮复用 1000 份现存向量，采用新执行标记。两种检索各 100 次与 6 次预热共最多 206 次调用，失败样本纳入统计，禁止自动重试或据正式题调参。历史记录按当次标准保留。 [本轮评测合同](../../../docs/contracts/semantic-v1/formal-performance-v1.json)

第十五轮门禁后补齐本机证据。5.4 在独立七服务环境复验通过，两类读取返回 200，两类写入返回 503，重启后四条持久告警在 7.652 秒内补偿并去重。OCR 的真实内存耗尽、超时、取消和缺语言包均按约定处理，重建制品的 Linux 配置及每层文件系统摘要与门禁候选一致，已复扫。真实模型调用 0 次。提案 10 为 24/29，仍需上游接线和终审。04E 为 35/40，付费评测保持暂停，集成和终审待办。 [本机复验](../../../reports/changes/10/C/local-public-audit-gate/local-acceptance-recheck.json)

2026-11-23，第十五轮本机整站门禁四项同轮通过。`check` 399.181 秒，依赖审计 5.149 秒，密钥扫描 128.350 秒，`verify` 538.493 秒。七项存储、八组后置检查、默认 HTTPS、版本 9 的 12 个迁移中断点及版本 8、9 的独立恢复均通过。版本 8 HTTPS 恢复用时约 36.678 秒，两个旧会话有效。七个当前镜像均通过高危和严重漏洞扫描，专属测试制品已清理。本轮真实模型调用 0 次，04E 继续暂停付费。提案 10 维持 24/29，待其余服务批次和终审。04E 维持 35/40，待正式评测和集成复验。 [验收回执](../../../reports/changes/10/C/local-public-audit-gate/gate15-success.json)

2026-11-22用户最新明确选择“暂不再付费，先完成免费门禁”。当前原完整gate已同轮全0：check586512/audit5178/secret134076/verify577674ms，原600/180/300/600及旧全部场景保持；源a20c187d…/私有配置/真实预算前后同。全源4594文件/280481200字节扫描0，默认HTTPS/全部SQL恢复/准确8恢复四截图逐张核对，专属清理及本轮四个自有审计标签清理0。原件semantic-refusal-development/gate-success-manifest.json已留。此门禁不替代v15正式失败：混合98/100成功、p95=7989.991ms>6000，2模型超时令质量不可完整判定；当前35/40/C3.1+C3.2不勾、不归档，10继续后置。charged16241/held110592/available19873167微CNY及15unknown全部保留；停止新增付费正式测试，后续重跑需新的明确授权。本轮无暂存/提交/远端或持有人/旧预览变更。


2026-11-22正式新题v15全部206尝试收齐但失败：204笔200/settled、8367已知tokens/919微CNY；hybrid另2笔10秒未收到模型响应头的504/unknown完整保留，未知现15笔。vector100实际Recall5=0.8604167/MRR10=0.8334524/无答案19/20，但p95=6625.778ms；主hybrid仅98/100可评分，绝不把2错误当空答案或删样本，正式质量不可完整判定，100次性能p95=7989.991ms/max10303.763ms、98成功，目标仍6000。完整100事件模型阶段p95=7369.409ms、本机index554.479ms，DNS/TLS/send正常的小量观测不能掩盖等待模型回复的长尾。当前新策略C3.2因正式性能不通过撤勾，旧v12通过证据保持历史范围，进度回35/40；C3.1/C3.2均不勾、不归档。源/私有配置同、原1000artifact无重建/新增document、37722714之后的新私有检查点与专属清理0均留，真实预算charged16241/held110592/available19873167微CNY。原件query-v15-failed-manifest.json保持；不调参/不重发/不释放unknown，已请求用户决定是否新一次明确授权完整重跑，先完成当前全部免费gate。


2026-11-22免费v14真实完成：1000artifact/attempt全部指纹保持，新policy索引显式发布3168.159ms、整轮55562ms0（原180/240不变），新100keyword实际Recall5/MRR0.375、换表达0/精确1/无答案20，200权限零泄露/零model，37722714字节一致9私有检查点已留。新Builder全Go和两当前制品0HIGH/CRITICAL，五准确旧字节复用，不称新同轮七扫；源/真实15322/102400/19882278微CNY及13unknown保持，专属清理0。成功原件readiness-v14-success-manifest.json保留。已冻结新query-only v15：用户授权的未见100题×双模式+6预热最多206、document0/重建0/无自动重试，原v12质量失败及所有marker费用保持；新语义正式尚未发送，最终完整gate待，36/40/C3.1不勾、不归档。先原命令全源秘密扫描/新v15免费ready通过再付费；不暂存/提交/远端/持有人旧预览。


2026-11-22免费v13明确失败：180秒仅649/1000已有artifact关联、模型发送0/预算源同/专属清理0，关键词及新正式题0；原件readiness-v13-failed-manifest.json保持。已冻结complete-reuse-v1并仅在全部artifact合法时原5秒事务内完整核验后批量关联，缺项回原逐份，仍经原Complete最终完整核验发布。原7构建/19domain、新2真实MySQL及原epoch/dispatch+新坏末项保护红绿全0；新100题/拒答policy和180/240/原门禁不变。两处ZIP的337+337开发来源key SHA误报已逐一重算338key/原文，旧315/206条对象SHA全保持，仅精确新增2指纹989/208；同ZIP/成员/行换随机项目键实际绑定拒绝、无豁免前缀红→恢复0，默认规则不变，新全源扫描待。formal-runtime-v9冻结新Builder/批量Store及测试；源码变后需新两制品实扫/全Go和免费1000复用，再执行已授权新正式206，不能拿上轮审计当本轮。预算15322/102400/19882278微CNY及13unknown、36/40/C3.1不勾保持，不暂存提交远端/持有人旧预览。


2026-11-22新拒答策略已按用户授权完成免费开发预检：独立policy01780bdd绑定manifest，原embedding profile/0.65/.08/RRF及全部时限/质量/20CNY不改；显式数值需在前10向量证据出现，hybrid原完整literal分支保持。Go/Python40开发行/4新Go/2新Schema及真实拒答红1→恢复0通过，9/10正确无答案、Recall5仍0.64/MRR10仍0.85；原基础40行和19domain/7HTTP/两旧保护全部保持。新100题已冻结为semantic-v3（50换表达/30精确/20无答案，查询字符串与旧正式/开发0重叠），同负责人出题不冒称独立人盲审，未评分/未发模型。formal-runtime-v8绑定原461+8额外应用输入及准确新执行器；下一步新两制品实扫+五同字节复用、免费1000artifact新head/新keyword100，再新206query-only正式复验及最终完整gate。旧v12无答案16/20失败保留，当前36/40/C3.1不勾、不归档。真实charged15322/held102400/available19882278微CNY、13unknown保持，不暂存/提交/远端/持有人旧预览。


2026-11-22用户已明确同意开发集拒答改进+新未见正式题复验。仅用既有338开发段/20开发query向量、零新增模型发送；词项覆盖36组无可行项，数值证据4组选择前10条：开发无答案7→9/10、Recall5仍0.64/MRR10仍0.85，尚非正式质量通过。先冻结refusal-policy-v1：原embedding profile/模型/供应商/0.65与0.08/RRF保持，新增独立检索policy身份并绑定manifest/index版本；显式新job复用1000artifact，旧新head必须互拒，不改SQL9。最终规范数值边界实现/开发复核、新100题及正式200+6查询/最终完整gate仍待，36/40/C3.1不勾、不归档。另当前response-write独立原verify581329ms在600秒内0，源/私有配置/预算前后同；准确8 HTTPS恢复四截图已逐张核对。独立audit两锁0漏洞/secret4536文件0均已过，但原完整gate第三轮仍check575298ms0后audit网络400失败1，绝不拼成整轮通过。真实charged15322/held102400/available19882278微CNY、13unknown全部保留；不暂存/提交/远端或动持有人/旧预览。


2026-11-22用户已授权的新正式v12全部跑完：复用1000向量，vector100/hybrid100+6预热共206笔200/settled，7676tokens/858微CNY，新unknown0。主hybrid Recall5=0.90125、MRR10=0.9125、换表达0.842（keyword0）、精确1.0均过；无答案仅16/20，低于18，C3.1质量整项失败并保持不勾，不能归档。vector独立0.63875/0.645139完整另报；正式hybrid100次p95=2263.558ms/max3699.751ms≤6s，vectorp95=2808.907ms，原全部样本保留。200权限对抗零泄露/零provider；真实30准入503、31st429、显式keyword/重启无自动发送0；全部出处逐字段/原文回查一致（不等于语义相关性），440实际响应双路径0，资源配置/连续性及专属清理0。故C3.2完整技术范围勾完，当前36/40；C3.1及三远端项仍不勾。预算charged15322/held102400/available19882278微CNY、13unknown保持。完整失败原件query-v12-quality-failed-manifest.json已封存；不据正式题调参，已请求用户选择开发集拒答改进+新未见正式题，答复前不改冻结参数/不新增付费。接着以原时限/全部场景和最长SQL合同优先新调度跑完整免费gate；不暂存/提交/远端/持有人旧预览。


2026-11-22用户已明确允许新标记完整重跑200正式查询+6预热：冻结formal-query-replay-v1及execution-v12，仅复用1000向量/ready索引、不重建或重新发document；原v10的45成功/第46次502/49笔已结算查询及全部费用/13unknown/旧标记完整保留，不改模型/profile/排名/质量/query10/public11/p95仍6/20CNY。新一轮只允许206调用，累计C3上界1260，轮内无自动重试。此前第二轮原check600454ms超时124（非断言失败），audit/secret/verify未跑；自有SQL9容器/标签/私有env已精确清理0、源/预算前后同。仅将最长独立SQL合同提前调度，原8项逐一/最多2组及600/180/300/600全部保持，新旧调度守卫测试0；原件gate-v2-timeout-manifest.json保留。先执行已授权的新正式矩阵、后重跑完整门禁，绝不并行付费和预算守卫。当前charged14464/held102400/available19883136微CNY，35/40/C3不勾；不暂存/提交/远端/持有人旧预览。


2026-11-22 response-write原完整gate首轮check73512ms退出1（非超时）：仅v6/v7历史正例夹具把gateway_core当前20秒源码摘要混入旧8秒封存读视图；生产严格漂移断言正确阻断，audit/secret/verify未运行。原件reports/changes/04E/semantic-response-write/gate-v1-failed-manifest.json完整保留，源/私有配置及预算前后同、模型新增0。已仅改两处夹具摘要使用同一精确历史读取器，全部历史浏览器测试独立复核0，生产校验与旧合同不改。1000向量query-only免费v11恢复/200权限/零发送0；v11付费入口因无用户新正式题授权已实际拒绝且未建付费标记。原13unknown/charged14464/held102400/available19883136与35/40保持；原时限新整轮接着验，重跑200正式查询的用户决定仍待，不自动重发/不归档/不暂存提交远端或动持有人旧预览。


2026-11-22 v10真实完成1000/1000向量（复用550+新增450），450document+49query全部200/settled，共52559tokens/5482微CNY、新unknown0；正式vector45份成功，第46次公开502/10391ms而模型9779ms已结算，主hybrid0/正式100性能0。后端日志10381ms/200与全局WriteTimeout10秒交叉证明响应被提前截断；仅semantic搜索按原11秒上下文设置socket写入清理余量1秒，全局10秒/模型10/公开11/正式p95仍6/20元及13unknown保持。实际本机10.25秒完整响应通过，恢复旧截止真实红1→修复0；新后端/admin扫描及完整Go0。37446823字节/0dbb7a6f私有一致9备份已保存、专属资源清理0，charged14464/held102400/available19883136微CNY。全部旧失败/45成功/第46失败保留，不重发正式题；已请求用户决定是否新标记完整重跑200查询，答复前仅做免费验证。新formal-runtime-v7冻结当前461+5额外输入，不改模型/profile/排名/质量。35/40/C3不勾，最终完整gate仍待；不暂存/提交/远端/持有人旧预览。原件reports/changes/04E/semantic-formal-evaluation/execution-v10-failed-manifest.json。


2026-11-22 source-v9实际550/1000后model_unavailable，新0结算/0tokens，新增未确认0全部保留；正式题0，源及私有配置同、专属清理0。预算charged8982/held102400/available19888618微CNY、总20CNY，未确认13笔。准确原件reports/changes/04E/semantic-formal-evaluation/source-v9-failed-manifest.json；已冻结v10独立显式retry_job9，复用550/只补450+206查询，上界656，用户授权document20，query10/public11/health3/p95仍6与模型/profile/质量/原gate时限保持。仅补免费TLS准备的已验证地址轮换；原62/26/6与新3双系统、红绿/真实90秒零模型探针及新网关实扫已验，六准确同轮制品按SHA复用，不重建或重试旧标记；35/40/C3不勾，不暂存/提交/远端/持有人旧预览变化。


2026-11-22 source-v8实际550/1000后model_timeout，新13结算/1345tokens，新增未确认1全部保留；正式题0，源及私有配置同、专属清理0。预算charged8982/held102400/available19888618微CNY、总20CNY，未确认13笔。准确原件reports/changes/04E/semantic-formal-evaluation/source-v8-failed-manifest.json；已冻结v9独立显式retry_job8，复用550/只补450+206查询，上界656，已获用户授权仅document20，模型/profile/质量/query10/public11/health3/p95仍6及原gate时限保持。只复验新检查点，旧模型/查询要求保持，新document20检查及七制品已验，不重建或重试旧标记；35/40/C3不勾，不暂存/提交/远端/持有人旧预览变化。


2026-11-22 用户明确同意document-wait-v1：仅资料向量构建模型上限8→20秒，Go私有RPC运输兜底21秒；请求自身query10秒与公开11秒、正式预热100次p95≤6秒、连接2/0.5秒、健康3秒、其他5秒、原完整门禁、供应商/模型/profile/排名/质量及20CNY全部保持。calibration_batch仍8秒×输入数。复用550/1000已结算向量、原13笔未确认及费用/标记全部保留；正式题0，新实现/新制品/续验与最终完整gate尚待，不提前勾C3。旧8秒文字为当时冻结历史。


2026-11-21 source-v8实际550/1000后model_timeout：新13结算/1345tokens/141微CNY，另1笔未确认保留，正式题0；源及私有配置同、专属项目/卷/网络清理0。真实预算charged8982/held102400/available19888618微CNY、未确认13笔全部保留。失败原件与21971794字节私有一致9检查点已留存，见reports/changes/04E/semantic-formal-evaluation/source-v8-failed-manifest.json。连续三轮仅新增14/24/13份后触及原8秒document上限，已请求用户选择是否仅将资料向量构建上限改20秒；答复前不改时限、不重复付费运行，query10/public11/health3/p95仍6及模型/profile/质量/总20CNY不变。尚未冻结或执行v9，35/40/C3不勾，最终完整gate待；不暂存/提交/远端或动持有人旧预览。


2026-11-22 source-v7实际537/1000后model_timeout，新24结算/2425tokens，新增未确认1全部保留；正式题0，源及私有配置同、专属清理0。预算charged8841/held98304/available19892855微CNY、总20CNY，未确认12笔。准确原件reports/changes/04E/semantic-formal-evaluation/source-v7-failed-manifest.json；已冻结v8独立显式retry_job7，复用537/只补463+206查询，上界669，所有模型/profile/质量/doc8/query10/public11/health3/p95仍6及原gate时限保持。只复验新检查点，已验代码/制品/组件按SHA复用，不重建或重试旧标记；35/40/C3不勾，不暂存/提交/远端/持有人旧预览变化。


2026-11-21 source-v6实际513/1000后model_timeout，新14结算/1422tokens，新增未确认1全部保留；正式题0，源及私有配置同、专属清理0。预算charged8587/held94208/available19897205微CNY、总20CNY，未确认11笔。准确原件reports/changes/04E/semantic-formal-evaluation/source-v6-failed-manifest.json；已冻结v7独立显式retry_job6，复用513/只补487+206查询，上界693，所有模型/profile/质量/doc8/query10/public11/health3/p95仍6及原gate时限保持。只复验新检查点，已验代码/制品/组件按SHA复用，不重建或重试旧标记；35/40/C3不勾，不暂存/提交/远端/持有人旧预览变化。


2026-11-21 source-v5中断已实际回收：原父PID33004不存在、六自有容器22:36均退出0/非OOM且无完成回执，发起停止者未记录；日志492非最终进度，独占MySQL恢复读得job5 failed/worker_interrupted、499artifact/499settled+4dispatched、head0。114document中113结算/11574tokens/1203微CNY，最后一笔已sent/headers约1144ms不确定，原未知全部保持；真实预算charged8437/held90112/available19901451微CNY，总20CNY，10笔未确认（含sent）。仅启动自有DB取19823685字节/21b752be一致私有9备份；4453公共快照逐字节0变化/0新增，463应用输入核验0，私有模型配置与启动副本同。原wrapper源守卫未完成，不伪造v5整体通过；正式题仍0。冻结formal-execution-v6独立显式retry_job5，复用499/503intent只补501+206查询，剩上界707、累计1208（两笔真实未知发送单列）；旧标记/私有账本不动。已过的62/26/DNS6/TLS6/准确7镜像与扫描按SHA复用；恢复新检查点后再清旧自有资源，终态完整gate/扫描与C3仍待，35/40不勾新项。准确原件见reports/changes/04E/semantic-formal-evaluation/source-v5-interrupted-manifest.json；不暂存/提交/远端或动持有人旧预览。


2026-11-21 source-v4在复验原386后TLS准备约2018ms/canceled停止，新增provider发送/费用/held均0，原9unknown与386artifact保持，正式题0。免费60秒TLS-only探针确有先2ready后14个零idle样本，unusable约idle15~17秒，具体远端原因不武断认定。已先冻结tls-preparation-v1：最大3/desired2/idle20/lifetime300及doc连接2秒全部保持，仅用第三备用提前准备、至少2ready才退役合格idle、不触碰active lease。新6组双系统/备用守卫红1→恢复0已过；改后更严格usable探针5个零ready样本、最长约1.25秒，不能记完全无空档或正式性能。原DNS135证据按google_embeddings.py精确同SHA复用，新context851951与formal-runtime-v3当前461+2额外输入已冻结；原62/26/新制品扫描/默认HTTPS/完整gate仍另验。预算7234/86016/19906750微CNY、9unknown、35/40保持，不变模型/profile/质量/8与10与11/3秒/p95仍6，不暂存/提交/远端/持有人旧预览。


2026-11-21 C3 source-v3真实386/1000后document8秒正文阶段504/unknown：复用原12，新374成功/40292tokens/4193微CNY，最后请求headers1242.746ms后仅收8196字节至8009.89ms；DNS失败0，正式题0。实际failed job3/一致9私有备份15.8MB/9fc7fa6e保留，源及私有配置同、专属资源清理0；预算charged7234/held86016/available19906750微CNY及新增第九unknown全部保持。冻结formal-execution-v4独立显式retry_job3，只补614并保留386artifact/388intent；原8秒不改、不得自动重试或释放unknown，新增一次实际未知发送单列，使累计provider上界1207（剩820）。同一准确已审七制品/新DNS/62与26与6组件证据按SHA复用，只验新检查点与新入口/扫描，不重复整站初始化。准确原件见reports/changes/04E/semantic-formal-evaluation/source-v3-failed-manifest.json；35/40/C3不勾、新完整gate和正式质量仍待，不暂存/提交/远端或动持有人旧预览。


2026-11-21 DNS准备修复本机预检已过：固定Google DoH/2秒/原生TTL<=60与过期拒绝保持，只在TTL内后台续取且有效快照不等待续取锁；原62组件/26网关双系统、新6组双系统和expiry红1→恢复0、旧DNS5/probe4与原断言保持。真实零provider连续135次全有效、3次续取、跨初始expiry74.025秒，期间8次后台冷取失败未延寿/未用过期地址；不代C3性能。准确新context96044c网关0HIGH/CRITICAL、真实预算健康/PID1停止0；其余6制品按原精确TAR/SHA复用。新默认HTTPS免费恢复12artifact/13intent/1000来源、200权限拒绝及零自动发送0，专属资源清理0。旧v6/v7生产验证器仍拒绝新候选，历史正例仅读精确旧4来源、当前4来源先校验；原默认/旧断言保留。新扫描4427输入0；随后仅补本条/公开预检原件，终态扫描另验。见reports/changes/04E/semantic-dns-preparation/dns-v1-preflight-success-manifest.json。formal-execution-v2未付费，已冻结新v3仅显式retry_job2复用12/补988；当前仍35/40/C3不勾，预算charged3041/held81920/available19915039/八unknown，质量/模型/10与11/8/3秒/p95仍6不改。当前新完整gate/正式C3仍待，不暂存/提交/远端或动持有人旧预览。


2026-11-21 C3实际source-v1在12/1000后于DNS阶段2003ms/absent停止，正式题0；原13RPC/费用147微元与私有9检查点保留。免费恢复已精确验证12artifact/13intent/1000来源、200权限拒绝和零自动发送，但独立DoH3冷取2超时，故formal-execution-v2仍未付费执行。按dns-preparation-v1只增加原TTL内后台认证续取，有效快照不受续取锁阻塞，过期仍2秒失败关闭；不延长TTL/换解析源/自动重发模型。当前正式源计划formal-runtime-v2绑定准确新context96044c及原461+新增1输入；旧formal-runtime-v1、旧context/前件/失败和所有质量/模型/10与11/8/3秒/p95仍6/20CNY/八unknown保持。新6组双系统及expiry红1→恢复0已过；原62/26、实际跨TTL免费路径、准确新gateway扫描/默认HTTPS与最终完整gate仍另验，35/40/C3不勾。


2026-11-21 C3真实source-v1在12/1000后整体1：12document均200/settled共1428tokens/147微CNY，第13RPC在DNS路径2003ms/absent且无reserve/send/新增费用；正式vector/hybrid题均0。实际failed job2/can_retry、私有一致9检查点3189248字节/d5fe293a已保留，19实际语义JSON独立双路径0；父层误用旧8最低30响应断言的次级提示另记并修正报错顺序，旧8门槛不改。真实charged3041/held81920/available19915039/八unknown，源同/专属资源清理0。已冻结formal-execution-v2一次显式retry_job_id2，复用12artifact只补988，最多1194后续provider发送；若再次发送前DNS失败先停付费并做免费路径修复，不循环试费。准确失败原件见reports/changes/04E/semantic-formal-evaluation/source-v1-failed-manifest.json；35/40/C3不勾，模型/profile/质量/10与11/8/3秒/p95仍6/20CNY不改，不暂存/提交/远端或动持有人旧预览。


2026-11-21 C3语料v2续验已实际0：仅重建同内容100DOCX/1000来源并逐字段对照原件，复用原100keyword排名，新增keyword0/真实模型0；schema9一致备份已exec直流私有文件描述符成功2781550字节/SHA3838a449，公开原件排除SQL/凭据。七准确同轮已审镜像按ID/完整TAR/扫描原件封存，后续复用同字节与461应用SHA，明确不称重新扫描；全公共源扫描4400输入0，源/真实charged2894/held81920/八unknown前后同，专属项目/卷/网络/七tag清理0。见reports/changes/04E/semantic-formal-preparation/corpus-v2-success-manifest.json。正式embedding/100题语义/200对抗/100性能仍未开始，35/40/C3不勾；不暂存/提交/远端/持有人旧预览变化。


2026-11-21 C3真实keyword首轮已实际100DOCX/1000片段/100原件/100查询通过：入库41214.13ms，keyword可回答80题Recall5/MRR10均0.375、换表达50题0、精确30题1.0、无答案20/20空；只是关键词基线，不是语义质量。其后mysqldump0但docker cp读取tmpfs报告不存在导致整体1，原项目/卷/网络/七扫描tag已清，预算2894/81920/8unknown和源前后同、真实模型0。原100结果和marker保留，不能直接重跑。已冻结formal-corpus-continuation-v1：仅重建同内容100份/1000来源，逐字段/顺序对照既有实际行，只允许自有物理ID不同，复用已完成100keyword排名，新增正式关键词0/模型0；改exec直流私有文件描述符导出，不经过日志。独占最小tmpfs实际复现cp1/exec精确流0且清理0，实际1000行投影/五破坏反例0、入口/旧合同预检0；新全扫描及真实v2接着验。见reports/changes/04E/semantic-formal-preparation。当前35/40/C3不勾，模型/profile/质量/10与11秒/p95仍6/20CNY不变，不暂存/提交/远端/持有人旧预览变化。


2026-11-21 C3控制器前置已冻结formal-runtime-v1：复用原100DOCX/1000片段/100原件/100真实keyword基线做零provider准备，成功后只在忽略目录保存受控schema9一致备份和临时凭据。免费协议3组/旧关键词夹具/身份入口/9合同与零provider守卫红1→恢复0通过，尚未真实运行语料准备或正式模型。新秘密扫描首次正确阻断新增预检ZIP内semantic_evaluation.py162静态unknown/duplicate hit提示：成员全文与当前源码一致、该行492fa9af同旧八处，仅精确外层/成员/行绑定追加1指纹，旧314/205全对象SHA保持，现315/206；同位置改为自制项目前缀凭据实际绑定拒绝且零豁免前缀扫描红1，自制文件已移除，无规则/历史/暂存/前缀放宽。见reports/changes/04E/semantic-formal-preparation；新全扫描接着验，预算2894/81920/八unknown不变。当前35/40，C3不勾，不暂存/提交/远端或动持有人旧预览。


2026-11-21 C3实施前按[formal-runtime-v1](../../../docs/contracts/semantic-v1/formal-runtime-v1.json)冻结：先复用原真实HTTPS关键词基线程序准备100份/1000片段、100原件和100关键词查询，零真实模型/不加载真实provider配置；成功后停自有writer一致备份schema9，凭据/备份仅忽略目录。随后同一20CNY/八unknown，以原模型/profile/0.65/0.08在固定4CPU集合/总8GiB上限执行vector与hybrid各100正式题；主hybrid继承原开发合同、vector同阈值完整另报，禁止据正式结果调参。同一预热后100hybrid请求兼作唯一正式性能样本，p95仍6秒；全程逐次核对出处/模型、网络、索引、tokens/原生USD及预算估值，200对抗和停网关30准入/第31次429另验，不清配额、不把依赖失败当成功或空答案。初始只一个source job、最多1000document+206query=1206真实调用/最大预留4939776微CNY，无自动付费重试；任何失败保留费用/unknown/原标记，先审证再冻结精确continuation。query10/公开11/document8/health3/其他5秒及原全门禁保持；宿主20CPU/约7.62GiB可用与旧预览共存如实披露，不改全局资源。控制器尚未实现/执行，当前35/40，C3不勾，不归档或远端。


2026-11-21当前原完整gate第二轮全0：check502682/audit7574/secret129896/verify522409ms，原600/180/300/600及全部旧场景、子590/最多2运行组保留；source002846c3…前后同，4379公共输入秘密扫描0，原七+准确8额外三制品同轮0HIGH/CRITICAL，原SQL9四组/12边界/独立8与9恢复以及默认HTTPS/停库/重建/隔离/清理0。新增准确8 HTTPS恢复在本轮主入口实际通过：源9及post9标记保持、另一库8复用两个旧bearer和Firefox旧刷新Cookie、五格式/OCR/原202/pending保持，恢复36105.878ms/整轮99289.215ms，34实际JSON双路径0（比独立v4少一次ready轮询，全部实际响应均验），四截图逐张核对、专属资源及7+5制品清理0。真实预算2894/81920/19915186与8unknown前后同，项目模型新增0。准确32原件及摘要见reports/changes/04E/semantic-https-rollback8/gate-v2-success-manifest.json。结合v5默认真实模型/浏览器、v6真实sent-query停机子场景和v7实际137/自然60秒租约/显式新job复用，C2.1/C2.2按本机技术范围关闭，04E现35/40；原漏检/v6整轮1及全部旧失败保留，不能借此称正式C3或整体完成。A4.3/B3.2/C3.3远端main项仍不勾，C3正式100题/200对抗/100性能未执行；10/11硬等待、正式p95仍6秒，模型/profile/质量/20CNY不改。不归档/暂存/提交/远端或动持有人/旧预览。此后仅补证据/进度，终态扫描另验。


2026-11-21准确8恢复后新完整gate首轮check486632ms退出1：check-semantic-ranking.mjs:28封存开发ZIP恢复Python子进程status=null，在Go排名比较前阻断，原件未含child.error，不能武断归因；audit/secret-scan/verify均未执行。保持原Python10秒/根600秒，原脚本独立复核约4秒0，Go9/40开发行及gap红绿通过，只证明该独立复核、不替代整轮。源指纹e83f6f3f前后同，真实2894/81920与8unknown不变，模型新增0；准确8 HTTPS独立v4成功与37.01秒恢复保持，最新全门禁仍未通过。失败/复核见reports/changes/04E/semantic-https-rollback8/gate-v1-failed-manifest.json；接着按原四段完整再验。仍33/40/C2/C3不勾，无暂存/提交/远端或持有人旧预览变化。


2026-11-21准确安全8独立HTTPS恢复v4整轮0：留存原8 backend/admin与仅libxml2补丁的8前端、原七+额外三制品同轮0HIGH/CRITICAL，静态资产/mode不变；源8真会话/Word/pending202停写备份→当前9 admin升级并留post9标记，原8 server2/admin1拒绝9；另独占库恢复8，以原8可信HTTPS复用两个旧bearer及Firefox旧刷新Cookie，TXT/PDF/Word/PNG/JPEG/OCR修订2/原件/两份202保持，pending/attempt0，35实际JSON双路径0、360/1440四截图逐张检查。恢复37009.678ms/整轮100149.691ms，源9和标记保留、恢复8无标记，无data-down；两项目/卷/网络及7+5制品清理0，源/预算前后同，charged2894/held81920/available19915186与8unknown保持、模型新增0。三个实际验证器失败（班名冲突/env引号/Windows副本0777）保留，只改夹具为实际班名/Compose override/容器内600+nlink1，未放宽守卫。准确源码ZIP4039成员及4040清单独立全SHA核验，payload dfe06219与历史gate标识a1f9739c不同，明确不冒称两者相同。见reports/changes/04E/semantic-https-rollback8。新门禁已纳入准确8扫描/HTTPS，原全部SQL9四组/12边界/独立8与9恢复和600/180/300/600、子590/Compose15保留；后续主入口追加35响应检查/300秒硬限，新完整gate接着验，仍33/40/C2/C3不勾、正式C3未执行。无暂存/提交/远端或持有人旧预览变化。


2026-11-21准确8 HTTPS恢复实施前冻结semantic-https-rollback8-v1：server/admin坚持442521ad留存的原始8镜像/ELF，核对完整tar/OCI/源码ZIP5a19ac，绝不改Target重编或拿HEAD6代8；回退frontend只在原8镜像上应用已冻结libxml2 r3安全补丁，静态资产/nginx.conf字节与mode不变，再严格同轮扫描0HIGH/CRITICAL才服务。MySQL8.4.13复用当前已审六RPM安全制品，解析/OCR复用准确同轮兼容制品，原旧8归档与SQL不改。新独占源8导入固定受控prepared8种子后，用真HTTPS新建旧会话、真实Word/作业pending202与原生浏览器cookie，停写实际备份；当前9 admin升级源库并留post9标记，另独占库恢复8以原8程序/安全8前端HTTPS验证旧session/全部格式/OCR/202，源9保持，无data-down。无真实项目模型调用、预算2894/81920与8unknown保持；原root600/180/300/600、子590/Compose15、RTO60分钟不改，新恢复段300秒更严并接原HTTPS子组，原SQL9四组/12边界与独立8/9恢复保留。当前只冻结尚未执行，33/40/C2/C3不勾；不操作持有人/旧预览/暂存/提交/远端。


2026-11-21独立OS恢复v7整轮0：7同轮制品0HIGH/CRITICAL与原默认HTTPS回归0；第二重建在baseline-ready后4316.979ms发起，实际document send5.078ms且sent后延迟100ms再SIGKILL，backend137/非OOM/已停止，原artifact/head保留。自然原60秒租约观察61571.206ms后worker_interrupted/can_retry，零自动模型发送；显式新job复用首份artifact、仅补缺失第二份，最终向量两条精确出处。实际2artifact/2settled构建/1旧dispatched意图、14响应双路径0、8截图逐张核对；源/私有配置前后同、专属资源及14tag清理0。4次模型均200/settled，共150tokens/18微元；丢失reply的第二document真实已收费但未持久化，旧费用保留，显式重试才另发缺失项，不将DB未完成意图冒称新增账本unknown。当前charged2894/held81920/available19915186微CNY、总20CNY及8unknown不变。恢复query模型9644.296ms、Go公开接口9667.234ms，10/11硬等待生效，正式100次p95仍6秒未验；不据单次宣称性能通过。原receipt.scope继承旧not OS kill模板，原件未改，报告以真实137/租约/回执/SQL为准，后续生成文案单独修正。原v6整体1和真实发送query停机子证据保持。证据reports/changes/04E/semantic-process-recovery/v7-success-manifest.json；04E33/40/C2/C3不勾，下一步准确已审安全8基线HTTPS恢复、最终完整gate与正式C3；无暂存/提交/远端或持有人旧预览变化。


2026-11-21尚缺OS进程恢复已独立冻结v7且免费预检0：不重复v6已验发送中query停网关，最多document3+query1=4发送；首次真实结算document的ready返回后15秒内发起第二资料重建，连接2秒/document8秒/原全部时限与profile不改。真实sent+延迟100ms/回执send_ms<=100、backend137非OOM、原artifact/head不变、自然60秒租约观察>=61秒、零自动发送及显式新job只补缺失内容保持。19协议、Windows/Linux3真实合成SQLite只读与EOF安全失败、关键发出证明保护红1→恢复0、合同/40封存排名/观测0；应用461字节保持，62/26/Go/client仅24/42/368/366输入SHA重核复用，10份执行器准确源码另封在预检ZIP。新扫描与单次真实v7接着验，不提前记完成；charged2876/held81920/available19915204与8unknown及全部旧marker保持。33/40/C2/C3不勾，准确8 HTTPS恢复/正式C3/新执行器最终完整gate仍待；无暂存/提交/远端或持有人旧预览变化。证据reports/changes/04E/semantic-process-recovery。


2026-11-21真实活动请求v6整轮1保留：7同轮制品0HIGH/CRITICAL与原默认HTTPS回归0；baseline document1782ms/33tokens/4微元200结算，真实query sent后100ms发SIGTERM，回执headers/send5.806ms/401.938ms、503/billing_unconfirmed/unknown，PID1停止573.173ms/退出0/非OOM，公开503约415.233ms且重启探针无自动重放，此子场景有真发送证明。后续document连接准备阶段约2014ms以503/canceled终止，未进入send、无推理费；观察器未收到sent后EOF，后端OS kill/自然租约/显式恢复均未进入，不能记整轮成功。1artifact/1settled构建/1不确定构建；7实际响应双路径0、7截图逐张看过，源/私有配置同、专属资源及14tag清理0。预算现charged2876/held81920/available19915204微CNY，总20CNY，新增query未知4096和全部8unknown保留；旧marker不删不重跑。接着单独设计尚缺OS kill，先验证已结算document返回的连接复用窗口，保持document8/连接2秒及全部原时限/参数；不重复已经验证的发送中停网关。见reports/changes/04E/semantic-lifecycle/v6-failed-manifest.json；04E33/40/C2/C3不勾，准确8 HTTPS恢复/正式C3待，无暂存/提交/远端或持有人旧预览变化。


2026-11-21活动发送/OS kill新单次v6已冻结并完成免费预检，真实执行尚未开始：runtime-lifecycle-v1固定原10/11/8/3秒与根门禁、Compose15/driver240，最多document3+query2=5调用；SQLite探针仅mode=ro/闭集SELECT及计数/时间，Windows与Linux真实合成SQLite0，无项目卷；发出证明保护红1→恢复0、16协议/新合同/封存40排名与观测保护0。应用/部署461输入与刚过gate准确字节同，62/26/Go/client仅按24/42/368/366 SHA复用。新计划观察实际TLS发送后SIGTERM网关、SIGKILL后端137非OOM、原60秒租约自然到期（20秒只为续租周期）、零自动发送和显式新job补缺失artifact；不改时钟/租约、不释放unknown或重跑旧marker。当前预算charged2872/held77824/available19919304与七unknown保持；接着先扫描公开输入再新同轮七镜像/真实故障恢复。新验收执行器尚无整轮gate，旧gate准确范围不改；04E33/40/C2/C3不勾，准确8 HTTPS恢复/C3仍待，无暂存/提交/远端或持有人旧预览变化。见reports/changes/04E/semantic-lifecycle。


2026-11-21当前10/11秒+数值观测+出处脚本修复候选原完整gate已通过：check487885/audit6738/secret116275/verify433775ms四段0，原600/180/300/600及全部旧场景保持；被测source c8fd4d74…前后同，7同轮制品0HIGH/CRITICAL，默认HTTPS/停库/重建/隔离/专属清理0，旧5→6/6↔8和准确留存8执行器、当前8拒9/9拒8/9验9及SQL9四组/12中断/独立8与9恢复全部0。23原件及准确摘要见reports/changes/04E/semantic-browser-citation/gate-success-manifest.json；不是已审8 HTTPS恢复或OS kill/活动已发送请求停机/C3。真实CNY20账本前后charged2872/held77824/available19919304微元不变，七unknown保留，项目新增模型调用0。v5真实正对照浏览器另轮已验，不混作本轮付费测试；原title漏检完整保留。当前仍33/40/C2/C3不勾，下一步活动请求停机、OS中断与准确8 HTTPS恢复，再正式C3；无暂存/提交/远端或持有人旧预览变化。补证后的最终公共源扫描另验。


2026-11-21默认整站真实浏览器v5整轮0：新同轮7制品0HIGH/CRITICAL，原默认HTTPS/停库/重建及独占模型网络/预算隔离0；真实DOCX原件SHA/正文一致，持久artifact1/settled构建意图1/uncertain0，教师vector/hybrid和学生vector各1条精确出处、学生403/外班404及空索引零发送、键盘阅读、360/1440与真正原生200%→100%、停网关503/504及用户显式keyword/探针恢复均0。实际15截图已逐张检查（口头17为计数误写），实际语义响应双路径19项0；三查询端到端1390.572/1860.79/2578.536ms，只是小样本，不代正式100次p95。四笔共186tokens/22微元全部settled，真实账本charged2872/held77824/available19919304微CNY、总20CNY及七unknown保留；源/私有配置前后同，专属项目/测试卷/14tag清理全0。原v3漏检与v4脚本失败/0.6334低于0.65诊断不改写，正对照不代正式质量。准确原件citation-v5-success-manifest.json/v5-success-originals.zip见reports/changes/04E/semantic-default-browser。下一步当前10/11+观测源码完整四段gate与活动发送停机/OS kill/准确8 HTTPS恢复/C3；仍33/40/C2/C3不勾，无暂存/提交/远端或持有人旧预览变化。


2026-11-21输入对照v4失败已定位并保留：原title真实cosine0.6334025低于冻结0.65，正对照0.6858627并返回1条；验收脚本误用items[0].citation导致KeyError，非模型超时。四笔document/query/document/query均200结算20微元，实际2artifact/2settled/0uncertain，10实际响应双路径0，12截图逐张核对，源/私有配置同且专属资源及14tag清理0。已按公开扁平出处修正脚本、用准确原文/ID离线验证，错文档保护红1→恢复0；12浏览器协议及新免费预检全部0，62/26双系统仅按24/42准确SHA复用，完整Go/client/合同/40排名/观测红绿重跑。冻结default-browser-v5为新单次仅正对照document1+query3最多4调用，原全部权限/360/1440/原生200%/键盘/停机显式keyword断言保留，不直接重跑旧标记、不重复原诊断、不调参。预算charged2850/held77824/available19919326微CNY、总20CNY及七unknown保留；新全源扫描与真实浏览器待。33/40/C2/C3不勾，新完整gate/活动发送停机/OS kill/准确8 HTTPS恢复/C3待；无暂存/提交/远端或持有人旧预览变化。证据reports/changes/04E/semantic-default-browser/input-control-v4-failed-manifest.json及semantic-browser-citation。


2026-11-21数值观测与独立输入对照已完成免费预检：先冻结search-observation-v1，内部日志仅25闭集字段/有限数值/枚举及服务器request_id，公开3字段/排序/profile/0.65与0.08不改，不缓存查询向量。19领域/7语义HTTP、完整Go vet/shuffle/test/build、客户端10/领域19、49根合同/服务/身份/浏览器10协议均0，两处闭集及回调故障真实红1→恢复0，旧40开发排名和开启观测40结果完全相同。62/26双系统组件只在24/42输入SHA全同后复用。随后新全源/归档secret119321ms/4328文件0、源与真实预算不变。新browser-input-control-v1及单次default-browser-v4冻结：原漏检title另班只作数值诊断，不改写原v3预期1失败；另用历史v5已成功的同正文title作正对照，必须真实vector/hybrid/学生各1条精确出处，原全部权限/页面/故障断言保留，最大document2+query4共6发送。未读正式题或调参，当前charged2830/held77824/available19919346与七unknown/旧全部marker保持，开始新同轮7镜像与不同输入真实验收，不自动重试。证据reports/changes/04E/semantic-search-observation；04E33/40/C2/C3不勾，新完整gate/活动停机/OS kill/准确8 HTTPS恢复/C3仍待，不暂存/提交/远端或动持有人旧预览。


2026-11-21新10/11秒默认真实浏览器仍失败：同轮7制品0HIGH/CRITICAL与原默认HTTPS回归0；DOCX原生解析/原件SHA/正文/索引实际就绪，SQL独立读得向量1/settled构建意图1/不确定构建意图0。document4816ms/36tokens/4微元和query5503ms/51tokens/6微元均200结算，query10秒生效；但vector200 items空、原预期1断言失败，hybrid/学生未发送。实际响应双路径另验、5截图逐张看过；只证明已完成页面布局，原向量未留不能报具体cosine。源/私有配置前后同，专属项目/测试卷/7审计tag/7构建tag清理全0。真实账本现charged2830/held77824/available19919346微CNY、总20CNY，七unknown不释放，旧全部marker保留；停止重复付费，先补只含数值的内部排名/阶段观测供C3及输入对照，模型/profile/阈值/返回合同不改。证据reports/changes/04E/semantic-default-browser/query-wait-v3-failed-manifest.json。仍33/40/C2/C3未勾，无暂存/提交/远端或持有人旧预览变化。


2026-11-21 query10/public11且正式p95仍6秒的针对性预检已通过：Windows/Linux各62模型组件、各26网关/14双路径响应、Go vet/shuffle/test/build、原9+等待1客户端/19domain及费用/字节守卫红绿0；本机TLS2/9秒及Go9秒真实等待成功，短deadline/unknown保持。早期LF、旧9计数、缺新context与旧路径阻断保留；模型/Go24/42/367/365项字节重核复用，最终合同实际重跑0。新公共网关context6502a0d27339的Compose/登记/摘要已严格同步，旧目录/私有配置保留。随后全源/归档secret115475ms/4316文件0，源预算前后同。新单次default-browser-v3已冻结最多4发送、另用新项目/job/attempt，旧两次标记、结算4微元/query未知4096及七unknown全保留。开始真实浏览器前预算仍charged2820/held77824/available19919356微CNY；新同轮7镜像与真实默认10/11浏览器接着验，33/40/C2/C3不勾。见reports/changes/04E/query-latency-v3，不借旧5/6四段gate冒充新整轮；无暂存/提交/远端/持有人旧预览变化。


2026-11-21用户已回复明确选择：模型query10秒、公开vector/hybrid11秒，正式100次预热p95仍6秒，保留供应商。已冻结query-latency-v3、同步五规划制品/机器合同/摘要并将Go/Python/代理上限接通，document8秒/健康3秒与全部原门禁不变；新实现针对性验收接着执行，不能提前记通过。此前准确5/6秒源码原完整gate已通过：check520392/audit6845/secret126273/verify572599ms四段0、同轮7制品0HIGH/CRITICAL、SQL9/12中断与独立8/9恢复、默认HTTPS及清理0，source71c08567…前后同，证据reports/changes/04E/semantic-runtime-verification/gate-success-manifest.json。该旧gate不代10/11候选、付费浏览器成功或C3。新浏览器将是显式新一次计划，旧document结算4微元/query未知4096微元和所有marker/七unknown保留，绝非未发送续跑。当前CNY20/charged2820/held77824/available19919356保持，33/40/C2/C3不勾，无暂存/提交/远端/持有人与旧预览变化。


2026-11-21用户已明确选择：模型query上限10秒、公开vector/hybrid上限11秒，正式固定资源100次预热查询p95目标仍≤6秒。按[query-latency-v3](../../../docs/contracts/semantic-v1/query-latency-v3.json)冻结；供应商/模型/profile/排名/质量/权限/出处、document8秒/健康3秒/其他业务5秒和原完整gate时限不变。七unknown与原费用/marker保留，不自动重发。下方5/6秒及更早文字为历史快照，不代表新候选已验；当前仍33/40，C2/C3不勾。


2026-11-21默认9独立SQL恢复已验：原193414ms失败为6↔8矩阵误用当前9制品，原件保留。冻结semantic-runtime-verification-v1后从准确已审8 OCI归档读取server/admin，核对全文件/配置/层及二进制SHA，不改Target重编假8；旧5→6/6↔8全部断言保留。修复后337489ms原590秒内0，实际8拒绝9/9拒绝8/9接受9及旧会话/TXT/PDF/Word/pending/原202通过，SQL9四组12边界/严格结构红绿与独立8/9备份恢复全部0，源和真实预算前后同。已纳入原运行SQL入口及严格摘要；准确8 HTTPS恢复仍待，不冒称完成。本批新增12个实际PASS逐一计数断言后接着跑新完整gate，仍33/40/C2/C3不勾，charged2820/held77824/available19919356微CNY及七unknown保持，无新付费/提交/暂存/远端或持有人旧预览变化。见reports/changes/04E/semantic-runtime-verification。


2026-11-21默认整站真实浏览器首次运行失败保留：两项libxml2修复后同轮七制品均0HIGH/CRITICAL，默认9真实HTTPS/原生解析/OCR/身份、停库与容器重建的原回归通过。Firefox已真实上传自写DOCX、解析/原件SHA/持久正文和教师智能索引就绪；document4865ms/36tokens/4微元结算。首个vector在headers阶段5017ms/504，TLS借用0.361ms/DNS0.053ms/send15.26ms，未收到响应头，hybrid/学生查询未发送，整轮1。真实CNY20现charged2820/held77824/available19919356微元，七unknown全部保留，不重发、不删marker。源/私有配置前后同，专属资源和七compose构建tag已清。证据reports/changes/04E/semantic-default-browser。已通过异步问题请求用户决定是否延长模型5/公开6秒及p95是否仍6秒，待答期间不新增付费请求，继续免费门禁工作。仍33/40、C2/C3不勾，无提交/暂存/远端/持有人与旧预览变化。


2026-11-21两项libxml2补丁后的同轮七制品实扫均0HIGH/CRITICAL，MySQL120/前端71包身份和准确版本/签名/许可证/完整配置保护通过，预算前后仍2816/73728/19923456微CNY。原browser-v1只有audits失败且runtime/claim均无，源及私有配置和费用未变，标记原字节保留。小张冻结default-browser-v2后，仅显式--continue-unsent-v1允许首次4笔独占浏览器计划；旧运行阶段、任何claim/收费/held增加都拒绝。四组浏览器计划/负例与三组维护、五组清理共12预检0；清理了本次独立审计准确七tag，续验重新审七个不可变制品并绑定同轮运行。真实浏览器尚未执行，C2/C3及33/40保持，不提交/暂存/远端或动持有人旧预览。


2026-11-21安全维护续验：新MySQL制品实扫0HIGH/CRITICAL且六RPM/120身份/完整单层与12配置保持，backend/admin0；随后前端Alpine libxml2 2.13.9-r2单条CVE-2026-86144 HIGH实际阻断，其余三应用扫描未启动，七制品尚未全过。已先冻结frontend-libxml-security-20261121再按SHA/信任签名离线升级准确2.13.9-r3，Nginx1.30.7/libxslt1.1.43-r4/全部71身份和业务源码保持；三组增量保护0、实际APK有效0/篡改1/空信任1。新整轮镜像审计接着执行。browser-v1在审计前置失败、claim仍无，零新模型发送，CNY20/2816/73728及六unknown保持，33/40、C2/C3不勾；旧失败/合同/制品保持，不提交/暂存/远端或动持有人和旧预览。见reports/changes/10/security-maintenance-20261121。


2026-11-21默认真实浏览器v1被新镜像漏洞库前置阻断：准确MySQL制品libxml2实际8HIGH/0CRITICAL，六应用审计/运行浏览器未启动，claim-v1不存在、模型发送0，源/私有配置/真实CNY20账本前后同。已保留失败/attempt标记，按Oracle ELSA-2026-98468先冻结21日安全与完整文件系统合同，再追加准确libxml2 2.9.13-18.el9_9.1及六签名；旧五RPM/Go/Nginx/120身份/12配置/旧合同和SQL不变，只允许该一项版本变化。2组严格增量与旧断言投影0，实际RPM有效0/篡改1/空信任1；新七镜像扫描接着执行，不能称安全或浏览器已通过。证据reports/changes/10/security-maintenance-20261121。仍04E33/40/C2/C3待，无提交/暂存/远端/持有人与旧预览变化。


2026-11-21 C2默认真实浏览器进入单次验收准备：前缀514856/6499/132073ms三段0及补记后115296ms终态扫描0已经保留；其后先冻结default-browser-v1（自写单段DOCX、最多document1+query3共4发送、同一CNY20/六unknown、独占默认7服务和真实Firefox，非C3）。新增显式verify:semantic-browser与双层排他标记/父PID绑定；常规verify仍只用合成独占账本，无真实模型发送。无付费预检10组/cleanup精确7红1→恢复0；原六tag与全部外来资源拒绝保留，实际七制品审计及完整默认浏览器接着执行。本次新验收工具尚无新完整gate，仍33/40、C2/C3不勾，预算至准备前charged2816/held73728/available19923456微CNY；无提交/暂存/远端或持有人旧预览变化。


2026-11-21终态扫描补记：追加摘要后的全扫描实际失败1，准确两发现为新prefix-success-manifest.json第65/66行重复的已发布SQL3 down/up公开SHA；已对原16 SQL与冻结baseline_sql逐项独立复算一致。保留output/storage-runtime9/final-secret的原失败日志、结果与改前manifest原字节；只删除冗余摘要映射，改为引用已有准确迁移合同/其SHA及16文件核验计数，未新增豁免或更改规则/旧205精确绑定。原check514856/audit6499/secret132073ms的测试树三段0保持，非后续摘要扫描通过；新终态全扫描执行于output/storage-runtime9/final-secret-v2/results.json，以实际输出为准。仍33/40，verify/默认真实浏览器/活动停机和OS kill/准确8 HTTPS恢复/C3待，无付费或Git暂存提交/远端/持有人预览变化。


2026-11-21默认9检查前缀已真实通过：原check514856ms、audit6499ms、secret132073ms全部0，七存储/八后续组均实际全跑且零漏项，SQL9约束/排名也0，4278公共文件及归档扫描0；被测公共源指纹78226902b186b17ea02c5328e98a401393401a4b2951b08dd00359613c5134d2前后同。三处旧默认8检查已按当前精确9+冻结旧8字节拆分，SQL1..8共16文件摘要保持；两次新失败552696ms与600426ms原件/自有资源清理保留。仅调整已冻结双路调度与单元输入副本，原全部检查/断言和600/180/300/600秒不改。真实CNY20/charged2816/held73728/available19923456微元前后同，六unknown不释放、无模型新增调用。准确原件见reports/changes/04E/storage-runtime9/prefix-success-manifest.json；追加公共摘要后再执行终态扫描，以output/storage-runtime9/final-secret/results.json为准。本轮verify未运行，默认整站真实浏览器/活动发送停机与OS kill/准确已审8 HTTPS恢复/9进入运行门禁/C3仍待，04E33/40及C2/C3继续不勾，不归档/提交/暂存/远端，不动持有人或旧预览。下一步完成默认整站HTTPS真实语义浏览器验收。


2026-11-21默认9检查续验：第二轮原check在600426ms真实超时124，七存储、预算10项/nonce红绿、OCR、62嵌入、探针/校准/9组合同均通过，最后SQL9约束被总限时中断、排名未启动，audit/secret/verify未运行；源与真实预算前后同，自有准确标签SQL9容器/镜像/私有env已清。已先冻结post-storage-check-schedule，仅将原存储后的八组独立检查按两路执行，完整前缀/八原命令/全部断言/根600秒保持，严格投影后保留旧调度前置断言，6组实际子进程/缺失/重复/失败/超时守卫0。新整轮前缀接着验收，仍04E33/40，不冒称完整gate/C2/C3完成；无付费调用/提交/暂存/远端/持有人或旧预览变化。证据reports/changes/04E/storage-runtime9/check-timeout-originals.zip。


2026-11-21默认9存储检查修复：先精确验证当前9及冻结目标摘要、再保留SQL6/8独立原探针，三处旧默认8断言已修。真实原check552696ms失败于预算生命周期正常子进程原150秒，七存储均0/无漏跑，源和真实预算前后同；audit/secret/verify未启动。再冻结两组调度，原10预算场景整体66443ms全0、nonce红1→恢复0，19服务单元0及复制隔离红1→恢复0；原限时/SQL/断言保持。新整轮check/audit/secret前缀复验接着执行，不能记完整gate；仍04E33/40，默认9/37/25/七制品，真实charged2816/held73728/available19923456微CNY、六unknown不变。证据reports/changes/04E/storage-runtime9；无模型新增调用/提交/暂存/远端或持有人与旧预览变化。


2026-11-21交接核对：最近一次有原600秒上限的完整check在236907ms退出1，失败为scripts/check-document-storage-contract.mjs:25仍断言Target8，而当前精确默认9；并行ocr-revisions实际0，后续5个存储检查未启动，audit/secret-scan/verify均未执行，不能记本候选全门禁通过。准确原件output/query-latency-v2/current-prefix/results.json及check.txt，源/预算前后同。另两处check-ocr-image-storage.mjs与check-ocr-image-migration-contract.mjs仍有默认8断言，修复尚未实施；下一步先精确验证默认9，再保留原SQL6/8独立探针和断言，不改已发布SQL或放宽检查。真实预算只读复核仍charged2816/held73728/available19923456微CNY、总20CNY、六笔unknown保留，无新增模型调用；当前仍04E33/40，未归档，不提交/暂存/远端，不动持有人或旧预览。

2026-11-20新等待真实联验完成：query5秒/公开6秒按用户明确选择同步，原生Go默认应用HTTPS/MySQL/真实模型document、vector、hybrid三操作200，查询端到端2173/2305ms、持久artifact1、27响应双路径0及七资源清理0。62组件与26网关双系统、Go完整vet/随机测试/构建和真实读期限红1→恢复0通过；144准确原件ZIP3648a5c6…见reports/changes/04E/query-latency-v2。账本charged2816/held73728/available19923456微CNY，六笔unknown原额保留，总20CNY。前次504/计时工具UTF8失败/首Go慢正文回归/旧OCR35计数阻断均保留，不能记全gate。原完整check恢复运行/最终扫描待，默认整站浏览器、OS kill/准确8制品HTTPS恢复/C3仍未完成；C2父项与33/40继续不勾，不提交/远端或升级持有人/旧预览。

2026-11-20用户已明确保留当前模型供应商、允许延长查询等待：按[query-latency-v2](../../../docs/contracts/semantic-v1/query-latency-v2.json)冻结query模型5秒、公开vector/hybrid搜索6秒及固定资源100次预热查询p95≤6秒。模型/profile/阈值、质量/权限/出处、20CNY与六笔unknown、keyword和其他业务5秒/document8秒/健康3秒、原完整gate时限全部保持；旧1.5/2秒失败和历史文字保留当时含义，不算新时限已通过。当前仍33/40，真实新制品和验收另记。

2026-11-20 C2真实连接联验补记：原49+新增11组件Windows/Linux各60项及七处关键红1→恢复0通过；准确f5ded网关25原件实扫0HIGH/CRITICAL、七缺配置拒绝/真实健康/PID1停止0。无凭据外网TLS准备7272ms含一次2秒握手失败，三次借用<1ms，不当C3。原生Go联验v1 absent、v2发送前canceled均无费用；v3真实document2743ms/31tokens/4微CNY并持久化一个artifact，vector query原1.5秒504/unknown，hybrid未发送，整轮1。真实账本现charged2792/held69632/available19927576微CNY，总20CNY；新增4096和旧四笔unknown全部保留，无自动重试。128原件见reports/changes/04E/semantic-transport-runtime；旧源码/marker/失败不改。当前新增纯数值阶段计时与原生USD保留，后续准确制品/完整门禁另验；当前缺阶段不能武断归因。04E33/40及C2.1/C2.2/C3不勾，默认源码9/37/25/七制品，不提交/暂存/远端或动持有人/旧预览。

2026-11-20 C2默认源码候选复验补记：完整服务检查27+18组、身份/镜像14组及基础均0；默认runtimeapp.New的真实MySQL/TLS/索引构建/查询/20秒续租/停止/显式重试3组正常0，TLS保护忽略副本红1→恢复3组0，65实际响应双路径0及专属清理0，源码前后同，见output/semantic-runtime/campus-semantic-runtime-04965350f9f1。模型/解析为合成，不代真实项目模型、默认整站HTTPS、OS kill或C3。秘密扫描首轮历史/暂存/前缀反例/旧准确source_key复核0，但新增激活合同两处OpenAPI摘要触发公开源扫描失败；已从SHA核验的旧8源码ZIP及准确当前合同独立重算确认，只增加两处全文/行字节绑定，旧312/203逐项保留，现314/205；同位置替换项目测试密钥实际绑定拒绝且零豁免前缀扫描红1→恢复0，两组审查测试0。新的完整秘密扫描接着执行，不提前记通过。源码9/37/25/七制品、04E33/40/C2.1/C2.2不勾，真实模型/默认HTTPS/恢复/新完整gate/C3与五提案整体待；无模型新增调用、提交/暂存/远端或持有人/旧预览变化，CNY20与旧unknown保持。

2026-11-20 C2默认源码候选已原子接线（尚未运行验收）：先冻结semantic-runtime-activation.json，再将默认server/admin目标切为9、37 current、25空active、七制品，App改用createSemanticSession，私有模型网络/独立出站及同一外部预算卷纳入Compose。48组根接口合同、后端vet/随机顺序测试/构建和前端构建已通过；服务检查首轮23/25，两个旧六制品夹具正在按七制品修正并增加模型网络/密钥/预算和同轮镜像拒绝检查，复验结果另记。仅为本工作树源码候选，不是实际默认HTTPS部署通过；新私有运行准备、真实模型联验、已审8制品HTTPS恢复、新完整gate/最终秘密扫描及C3仍待。C2.1/C2.2继续不勾、04E33/40及五提案整体未完。未动持有人或旧预览，未提交/暂存/访问远端；本轮项目模型新增0，同一CNY20和既有charged2788/held65536微元快照保持，未重新初始化或释放unknown。下方默认8记录为此前历史阶段。

2026-11-20 C2页面显式组件：联合出处/有序结果/状态与原202/Location、私有会话/迟到取消及原OCR语义保持；query401不自动重复潜在已计费查询，写原键人工确认、query/write额度分离，旧63+新7共70组与查询重放红1→恢复7绿0。真实Firefox/React合成客户端6交互、360/1440九类状态/原生200%共19截图及构建/隔离/基础/门禁0；首轮checkbox窄屏溢出失败修复保留。32原件见semantic-frontend-component；准确a442 PID1读取已认证半请求SIGTERM2100ms退出0/非OOM/真实预算前后同，19原件见model-gateway-active-body。未进入模型发送，非真实模型/默认HTTPS；App默认仍OCR会话/不调用frozen语义，8/35/17/六制品及33/40保持，C2.1/C2.2不勾。默认9/七制品/真实模型与API页面/完整网络/发送中停机和kill/恢复及新完整gate/最终扫描/C3仍待，项目模型新增0/CNY20与unknown保持，仅本机不提交/远端或动持有人预览。

2026-11-20 C2实际应用装配补记：NewSemantic真实独立DML/MySQL严格CA/SAN、精确9/旧8拒绝/默认8读9拒绝/无DDL及原生Go解析发布epoch、构建RPC和查询通过，3组正常/恢复0；TLS保护隔离红1→恢复3组0，65实际响应双路径0。18段构建实际20秒续租、7/3ms在途停止/连接取消、进程内重启零自动发送，显式新job复用已结算10段仅发8段完成。26原件见reports/changes/04E/semantic-runtime，前三次测试/导出错误保留；解析/网关为合成响应，非真实模型/C3/PID1/OS kill。真实网关模型/完整网络/活动容器/页面/默认9恢复与新完整gate/最终扫描待，C2.1/C2.2继续不勾、33/40和默认8/35/17/六制品保持。项目模型新增0、同一CNY20与旧unknown保持，仅本机不提交/暂存/远端或升级持有人/旧预览。

2026-11-20 C2公开边界组件补记：7HTTP/1固定配置/1显式装配预检/3真实MySQL+身份+可信环回TLS共12组与214实际业务响应双路径0；双班角色、原202重放、刷新回看/旧刷新Cookie失效、跨班404、30次持久配额及刷新不重置、模型期间退出/校对发布后拒绝结果、解析与OCR引用分别回查通过。教师动作/共享12写准入两处实际红1→恢复0，五阶段存活/非OOM与清理通过；后端全vet/shuffle/test/build及基础/门禁规则0。显式NewSemantic要求9和独立钥，未改变默认8/35/17/六制品，实际构造器TLS/活动停机未验；模型仍合成，不代真实模型或默认HTTPS。40原件见reports/changes/04E/semantic-http；新完整gate/最终扫描、网关模型/页面/默认9七制品恢复与正式C3待，C2.1/C2.2不勾、33/40保持。前三次失败原件保留，真实CNY20/charged2788/held65536微元与unknown保持，模型新增0；仅本机，不提交/暂存/远端或动持有人/旧预览。

2026-11-20 C2内部后续：持久管理意图/原202/状态/显式重试5组真实SQL，Builder租约/发送意图/结算artifact/完整head/恢复7组真实SQL，以及19domain、四处关键红1→恢复0通过，实际SQL响应双路径0。事务外模型为合成，不记真实项目模型/进程kill或20秒心跳运行通过；默认server/公开HTTP/页面未接。长OCR document上限17185、原OCR必需url与真实manifest合同已修正，新准确a442网关审计/资源/健康/PID1和Go实际互通0，真实账本费用/unknown不变，新增模型调用0。准确8处source_key SHA误报独立核对并固定字节分类，312次/203指纹，实际同成员密钥替换红绿；原规则和历史保留。原件见reports/changes/04E/semantic-management、semantic-build-worker、source-input-guards-v2、model-gateway-runtime-v2、semantic-source-secret-review。C2.1/C2.2及正式C3继续不勾、33/40保持；公开接线/真实模型/默认9与恢复及新完整gate/全源扫描待，仅本机不提交/远端。

2026-11-20 C2内部组件补记：来源发布/完整manifest真实8组SQL及11项domain、epoch/full-manifest红绿已通过；完整索引读取/结算artifact/固定profile/新鲜head及SQL滚动配额真实4组、16项domain、35并发恰30/5、quota/head红绿通过。真实Go经internal专属网络与准确已审Python网关健康和鉴权互通0，同一CNY20账本费用2788/unknown65536微元前后不变，新增模型请求0。准确原件分别见reports/changes/04E/semantic-sources、semantic-index-reader、semantic-client和semantic-gateway-health。尚无持久构建job/worker或公开语义模式/页面；长OCR输入与RPC上界、新完整gate/公共扫描及C3正式质量/200权限/性能仍待，C2.1/C2.2不勾、33/40保持。仅本机、不提交或访问远端，不动持有人/旧预览。

2026-11-19本轮按用户明确的[仅本机范围](../../../docs/contracts/local-development-scope.json)推进。前阶段本机真实验收及原完整gate通过后可继续本机冻结/实施；远端CI/合入/main与相应收口后置，不提交、不推送，也不代勾远端结果。04:15:43Z完整gate四段0和既有真实功能原件使本机A进入条件成立；A4.3仍记录远端待办。本轮技术实现继续B→C，原验收阈值和数据恢复要求保持。
- [x] 0.1 [小张] 核对组长2026-11-13明确授权、主干7f0f32f、G2/G3及04/06/05边界，登记仅04E统一负责人例外（DI-SC-01/25）。
- [x] 0.2 [小张] 编写A/B/C任务、8项需求25场景及量化验收；A优先，B/C列出具体依赖与退出条件，更新共享表/依赖（DI-SC-01..25）。
- [x] 0.3 [小张] 冻结A六个机器操作/Schema/正反例/配置职责及迁移候选；当前22 current/Target5不变，合同检查和受控破坏必须红→恢复绿（DI-SC-01/02/05/07/10/12）。
- [x] 0.4 [小张] 首PR #45最终c1594f3获小陈实际APPROVED5887589698，完整CI43385390971成功后正常合入main25484d5；精确main CI43386051027成功，artifact14018872037已下载独立核验四段/四镜像/HTTPS/SQL/清理，A apply前置成立（DI-SC-01/25）。

## A. 优先：PDF与Word解析
- [x] A1.1 [小张] 实现前冻结40份清晰语料（20 PDF/25页、20 DOCX）、25类负例及源字符串金标准正文/页块/关键句；SHA/许可、开发样本独立、PDF全25页渲染实看及Poppler独立20/20正文核对见document-parser/testdata/acceptance-v1（DI-SC-02..06）。
- [x] A1.2 [小张] 锁定pypdf/Python/轮子校验与镜像摘要、许可/漏洞证据，实际验证内存/超时/无外连；冻结解析RPC、配置和失败规则（DI-SC-06/14）。
- [x] A1.2a [小张] 编写私有RPC/三个单源Schema/双路径与失败语义/两个frozen配置键候选，默认配置与22 current不变；本提交仍待远端真实批准，未实施RPC（DI-SC-02..06/14）。
- [x] A1.2b [小张] 候选合同获审合入后实际接私有服务/认证/超时/无外连/资源与探针，原子激活空配置及五生产镜像验收（DI-SC-14）。
- [x] A1.3 [小张] 设计追加000006与结构/摘要/dirty/DDL中断反例、实际Target5备份/隔离恢复方案；实施前冻结并合入，旧SQL不改（DI-SC-15）。
- [x] A1.3a [小张] 编写五表准确候选DDL/摘要/复合FK/CHECK/前向repair与隔离恢复5方案；在隔离MySQL8.4.13仅验证SQL表结构与约束，不改backend嵌入/Target5；原合同待审（DI-SC-07/09/15）。
- [x] A1.3b [小张] 合同获审后追加真实000006/manifest/精确Target6/结构与repair/down门禁；真实五DDL中断、Target5备份/旧制品拒绝6/隔离恢复5全部执行（DI-SC-15）。
- [x] A2.1 [小张] 有界PDF逐页提取、文本层/扫描件区分、密码/损坏/页数/内容流/输出失败（DI-SC-03/05/06）。
- [x] A2.2 [小张] DOCX ZIP/XML安全读取、正文/表格内段落顺序与逻辑块；拒绝旧doc/docm、实体/外链/炸弹（DI-SC-04..06）。
- [x] A2.3 [小张] 原件/queued作业/原202同事务幂等，真实20并发、丢回执及回滚（DI-SC-07/09）。
- [x] A2.4 [小张] 持久解析worker、owner/epoch/lease、并发1、三次上限、失败重试CAS；真实claim前后kill/重启、OOM/超时（DI-SC-08..10/14）。
- [x] A2.5 [小张] 六个真实HTTP、授权/分页/原件下载/关键词/持久出处回查及原01/04/05回归（DI-SC-02/05/11/12/15）。
- [x] A3.1 [小张] 同版本PDF/Word资料列表/上传/详情四态样板，360/1440/键盘/原生200%实际核对（DI-SC-13）。
- [x] A3.1a [小张] 依据已合入#45的D6制作列表/上传/详情隔离样板候选，PDF页码与Word逻辑块、五种解析状态及教师/学生视图；不调用frozen服务，样板方向仍待确认（DI-SC-13）。
- [x] A3.1b [小张] 同版本四态/长内容/360/1440/767/768/键盘/原生200%实际截图验收完成；用户已授权沿用#49方向接真实服务。修复构建全部浏览器证据见breakpoint-final；最终head完整门禁、实际批准及main复验统一由A4.3收口（DI-SC-13）。
- [x] A3.2 [小张] 接current真实接口，上传→轮询→本班检索→页/块原文→下载/失败重试，不用mock代联验（DI-SC-11..13）。
- [x] A4.1 [小张] 40份核心正文逐份CER<=0.5%、关键句/出处100%，20类负例及固定资源预算真实跑全（DI-SC-02..06/14）。
- [x] A4.2 [小张] 默认可信HTTPS双班师生、迁移/备份恢复/容器重建、原完整gate/五镜像扫描/运行ID/清理，问题修正同提交同步表（DI-SC-07..15）。
- [ ] A4.3 [小张] 真实远端批准/正常合入/精确main复验后记录A阶段完成，交B（整个change暂不归档）；未到门禁不声称已支持PDF/Word（DI-SC-25）。

## B. 正式后续：OCR（A本机验收后；远端收口后置）
- [x] B1.1 [小张] 冻结50页盲测+10页开发负例及逐页金标准、100个bbox，许可/SHA/分集不混用（DI-SC-16/17）。
- [x] B1.1a [小张] 已准备50盲测/10开发负例/4独立开发正例、三扫描PDF、100框、源文字/许可/SHA；64页渲染核对、5组守卫与CER错误分母红1→绿0通过，候选见ocr-v1；未运行OCR（DI-SC-16/17）。
- [x] B1.1b [小张] 实际审查冻结语料版本后交独立评测器；B1.2只使用开发集，禁止盲测调参（DI-SC-16/17）。
- [x] B1.2 [小张] 冻结识别引擎/中英语言包版本、图片/扫描PDF/像素/时限/质量阈值、校对写接口/状态/迁移/配置；本机模式按D0先由小张冻结再apply，远端PR/合入依阶段收口后置（DI-SC-16..19）。
- [x] B1.2a [小张] Tesseract5.5.4固定模型候选真实14开发页实测/原始TSV及资源记录完成；只完成选型实验，非盲测或生产OCR验收（DI-SC-16/19）。
- [x] B1.2b [小张] 独立OCRResult/教师校对机器合同草案和4组双路径/语义检查已备，仍须补准确公开兼容、DDL/恢复、PDF栅格/完整依赖及阈值，再获审冻结（DI-SC-16..19）。
- [x] B2.1 [小张] 真实文字层优先/缺文字页OCR、方向校正、bbox/页码持久化、低质needs_review与有界任务（DI-SC-16/17/19）。
- [x] B2.2 [小张] 教师核对/修正/新版本/重索引，旧出处不漂移，学生与跨班写拒绝（DI-SC-18）。
- [x] B3.1 [小张] 清晰组CER<=5%、旋转组<=10%、bbox定位>=95%、低质负例>=9/10提示，报告逐页/分组分母（DI-SC-16/17）。
- [ ] B3.2 [小张] 真实中断/OOM/超时/语言包缺失、双班权限、全门禁及main复验，记录B阶段完成后进入C（DI-SC-18/19/25）。

## C. 正式后续：向量与混合检索（B本机验收后；远端收口后置）
- [x] C1.1 [小张] 冻结100份/1000片段、80可回答+20无答案盲测及20独立开发题，逐题相关集合/理由和keyword基线（DI-SC-20/21）。

  2026-11-19真实基线完成：13:46:24Z整轮默认HTTPS/worker/MySQL及显式keyword退出0，100实际上传/ready DOCX、1000 SQL片段/原文位置与100原件SHA全对，100原始q/top10真实响应逐条回查且100 request ID与后端200日志关联。80可回答Recall@5/MRR@10均0.375，50换表达0、30精确1、无答案20/20空；这是原keyword基线而非C3语义得分。首轮严格证书AKI失败/原源保留，未关严格校验；仅修一次性CA签叶流程，旧严格握手红1→新绿0/错SAN62，Go回归0。原165步骤/真实跨班404/学生403/旧证401/自有卷网络清理全过，100/1000/100+20冻结输入未改，不用正式得分调参。C1.2及后续仍待，当前完整原gate另验，见reports/changes/04E/semantic-keyword。

  同日14:08:05Z当前原完整gate四段0：365626/5721/52833/360162ms，原限时/全部旧项/七存储/迁移隔离恢复/默认HTTPS/六同轮制品扫描及清理不改，d005 dirty源前后755c4795…相同。Gate源码/原件另包，显式100题真基线仍是之前独立整轮，不冒称本次重跑或C3通过。仅后加证据/进度，最终公开源扫描实值另记；不勾任何其他C项，无模型付费、无远端动作。

  本机部分进展2026-11-19：semantic-v2的20独立开发题已冻结，10可回答换表达/10相近无答案，逐段SHA/贡献理由或缺失依据；开发实际338段（290实质内容段外的标题/署名仍是候选），正式1000段不变。离线11项在Windows/固定Python均0，三个真实保护变异红1→恢复绿0；评分夹具均明确合成，不代真实检索。正式100题/完整相关集合和真实keyword基线仍待，不勾本项。用户价格回复按原提问单位记embedding输入最高10CNY/百万Token，共享总预算仍20CNY，运行接线/实际报价证明仍属C1.2，未调用项目模型。

  后续同日：100正式题及完整原段/SHA/理由已在项目检索/推理前冻结，50换表达覆盖全部50正式章/30字面查找逐1000段标全出现/20相近无答案，独立20开发题不变。新增分集/正式80、50、30、20分母实算检查，Windows13项0；上轮完整check因暂停中断不算绿，已逐ID清理仅其两个退出探针，待本轮Linux/全check/扫描。剩余真实HTTPS/MySQL keyword基线未跑，本项仍不勾、不声称已交付语义。

  同日13:08:42Z：本轮完整npm check退出0，384316ms内保持原七存储项/全部前置/预算14/源6与新增13；Windows和固定Linux13项均0、三个实际保护变异红1→恢复13绿0/自有清理0。实际相关段引用正式125+开发30均逐SHA/位置核验；原中断未算成功。仅证据/许可/进度说明此后追加，最终扫描继续；真实keyword基线仍未完成，不勾C1.1。原件见reports/changes/04E/semantic-development。
- [x] C1.2 [小张] 冻结真实模型/维度/索引版本、向量存储/融合、无答案阈值、数据去向/出站/密钥/预算/30次配额及机器合同；本机模式由小张准确冻结后接线，远端批准/合入按C3.3后置（DI-SC-20..24）。

  2026-11-20准确本机合同完成：semantic-v1内公开/私有单源Schema/OpenAPI、错误/幂等/刷新进度、全部8个候选配置与隔离/预算/出站、11步SQL9/十新表及实际完整结构/中断与恢复规则已冻结。9组双路径/语义及Unicode保护红1→恢复0、MySQL8.4.13实际约束/跨班与NULL拒绝、长度限制破坏红1→恢复0通过；旧1..8逐SHA保持，default仍8/35/17/六制品。C2开始实现纯排名核心，40次既有真实开发向量与封存Python排名逐项一致；这不是公开接口、完整索引、正式质量或性能完成，C2/C3不勾。新全gate另记，见reports/changes/04E/semantic-contracts。

  2026-11-20本机部分进展：真实开发358输入/90选定批次及原生费用、共享20CNY账本已接通；原77组选择cosine0.65/gap0.08，模型/排名profile c9f0e7a6…已冻结。开发R@5=0.64、MRR=0.85、无答案7/10是开发记录，不是正式目标通过；正式100题模型执行仍0。旧8秒失败、四笔unknown占用65536微元和全部收费保留，只为离线四输入单独登记最多32秒，不改普通单段8秒/在线1.5秒/C3 p95或原完整gate。准确C1.2机器接口/SQL9/配置及正式运行仍待，不勾本项；原件见reports/changes/04E/semantic-calibration，旧0调用/0费用文字为当时快照。
- [x] C2.1 [小张] 真实embedding/索引构建与版本重建、keyword/vector/hybrid、先授权过滤后持久出处回查（DI-SC-20/22/23）。
- [x] C2.2 [小张] 索引落后、模型/索引故障明确503/504，显式keyword仍可用；限流/超时/费用观测不泄露正文/密钥（DI-SC-23/24）。
- [ ] C3.1 [小张] Recall@5>=0.85、MRR@10>=0.75、换表达较keyword提高>=10pp、精确组Recall>=0.90、无答案>=18/20（DI-SC-20/21）。
- [ ] C3.2 [小张] 200越权对抗零泄露、全部出处100%正确、固定资源预热后100次混合查询p95≤8秒，模型查询10秒和公开搜索11秒硬上限继续生效，记录真实tokens、费用及故障原件（DI-SC-22..24）。
- [ ] C3.3 [小张] 全门禁/真实远端批准/正常合入/精确main复验且A/B/C全部完成后同步主规约并整体归档；不冒称07/08教学生成与成绩完成（DI-SC-25）。

A1.2部分完成：精确pypdf7.0.1官方wheel SHA/许可、Python3.14.10-alpine3.24摘要及隔离内核已实际锁定；原完整gate和首轮CI通过，候选实际镜像零HIGH/CRITICAL。私有RPC/配置/准确DDL、持久队列/HTTP/页面尚未接，A1.2仍不勾，不能用离线组件代替A4全链路验收。[依赖原件](../../../reports/changes/04E/dependency-research/pypdf-candidate.json)与[组件原件](../../../reports/changes/04E/parser-core-2026-11-13.md)。

A2.1/A2.2离线组件完成补记：#46干净36f1d1e原完整gate四段0，完整CI43393658201及下载原件已核验；40份正文/195位置/45关键句、25负例与资源隔离均通过。只勾解析核心实现，不代表持久HTTP/页面或整个A验收；最终b476e3e获真实APPROVED5888365484并合入main8f8636d，主干完整CI43396468475和原件核验通过；A1.2后半、A1.3及A2.3以后继续待办。

离线首组件正式收口：最终CI43395128819及精确main CI43396468475原ZIP、SHA与独立核验已补入reports/changes/04E/parser-core；主干40清晰逐份CER=0/195位置/45关键句、25负例及四生产镜像+独立候选扫描/清理全过。A4的固定4CPU/8GiB真实全链路、后续RPC/DDL/持久HTTP/UI、B/C仍未完成，不据此勾A4.3或整体归档。

A1后半冻结候选已交PR #48：首提交9837969本机干净原完整gate四段0，完整CI43419543529及下载原件核验通过，39组合同行为、候选五DDL/16拒绝和原18组05/五恢复/三HTTPS/12批次/四生产镜像与解析候选及清理均通过。后续补强预检失败凭据零落盘回归（真实红1→修复绿0），40合同和真实SQL再过，修复代码ed1c18f干净完整gate四段0（verify371299ms）、CI43422233713成功，本机/CI各16文件原件独立核验通过；实际批准/合入/main复验仍待核，补证提交自身CI另核。A1.2/A1.3总体与所有运行接线/迁移恢复仍不提前勾完。

2026-11-14 A3样板#49补证：9317b81干净完整gate四段0/CI43433147376原件独立核验，78视觉/6原生200%主操作可达/9交互与92PNG同版本原件通过；同步#48已合入main39018c1，保留其A1候选任务与审查。最终合并后检查/CI和真实成员审查另核；用户方向未确认，A3.1/A3.1b与真实页面不勾。

2026-11-14开始A1.2b私有HTTP适配器：#49真实批准5902350597/main670ac0c及主干CI43567519679成功已核对。组件新增Bearer/严格头体/限时/并发busy/健康和真实40份语料HTTP测试，尚未装配Compose或激活配置；父任务A1.2b、A1.3b、A2.3/A2.4及A3仍不勾。全部实施仍小张，实际测试/审核按本轮记录补证。

A1.2b组件补证#51：9aa2f86原check0、7组HTTP/40实际文件/慢头慢体及受控鉴权红1→绿0通过；原生gate因audit网络失败1不改写，固定Node镜像同audit0、secret0、本机verify0；完整CI43572312029四段0和原ZIP/HTTP/原运行/SQL独立核验通过。本补证提交自身CI及实际批准待核，默认部署/Go客户端/配置激活、迁移6/恢复与持久队列未做，不勾父任务。

本轮A1.3b开始真实实施：从已验收mainc1ac421独立追加准确000006及manifest/phase和共享Target6，增加五DDL中断/结构漂移/前向repair/五新增表逐表非空拒绝down及真实5制品备份/隔离恢复。普通Go编译测试0；首次真实库因夹具单条ALTER重复FK名1826失败、旧合同仍精确五号失败，均留证后修正，真实复验/完整门禁与PR待完成。生产私有服务未激活，配置/公开端点不改；#52/#53无实际批准，父任务不勾。

本提交A1.3b迁移/备份恢复候选完成：聚焦真实四组迁移、实际5制品停止/备份/中断6/独立恢复5/旧会话与五账号/TXT/pending/原202/保留源6前向修复均通过，RTO上界5330ms；关键结构守卫红1→逐字恢复绿0，41合同/3证据守卫/check/audit两树0。初轮夹具1826/404和旧合同断言失败原件保留；新增引擎边界与干净完整gate/实扫/CI/批准待验，A1.3b及生产接线不提前勾。
2026-11-14 A1.2b继续：#51已获小陈实际批准5903073379，main97f25b9完整CI43575033114成功。新增Go私有客户端、严格JSON/码点出处/状态映射与固定网络保护；首轮真实Go→HTTP→Python40文件/195位置、实际失联与错误鉴权及资源/秘密清理通过。服务/客户端配置原子激活、五生产镜像、迁移6/恢复与队列仍未完成，不勾A1.2b/A1.3b/A2.3/A2.4。

客户端#52补证：代码d9665ed干净本机verify0，完整CI43577952040四段0及原件/摘要核验；check/scan各40真实文件/195位置、错误令牌/实际失联、隔离/秘密清理与原回归均通过。补证提交自身CI/真实批准未预填，仍未激活生产客户端/配置网络，迁移与队列父任务不勾。

本轮#52同步已验收mainc1ac421，逐列保留双方台账和证据，Go客户端与脚本字节不变；#52/#53均无实际review/comment/thread，未合并。新同步head完整CI待结果，独立迁移6/备份恢复继续实施，A1.2b/A1.3b及A2父项不提前勾。

2026-11-15小陈原#52审查补测：新增null坐标/早断/读体预算回归，全包9组0、关键保护受控红1→逐字恢复绿0；本人完整check缺Docker1、后置SQL/verify未运行，audit/secret0。来件CI43597345884原件与真实两轮40/195/鉴权/断连/清理独立核验；#50精确mainc1ac421 CI43593495925原件亦核验。新增测试最终CI及实际批准/集成待核，#53/#54/#55尚未获本次批准，不提前勾父任务。[小陈记录](../../../reports/changes/04E/chen-parser-client-review-2026-11-15.md)。

2026-11-14 A2.3/A2.4队列组件开始：以已验收main97f25b9独立实现，不依赖待审#52。原件/queued job/原202同事务、真实20并发/回滚、数据库UTC租约/epoch/三次上限、原子结果和单worker已写；首轮8个真实MySQL组通过，冲突守卫红1→恢复绿0，新增边界与完整门禁继续复验。Target5/公开frozen/active保持，未运行迁移6、未装配生产、未创建本批PR，A2.3/A2.4父项不勾。

本提交A2.3/A2.4实际验证：10组MySQL与结果边界/原完整check0，20并发与实际子进程Kill/接管、写结果期间租约过期回滚、80ms SQL取消通过；原生audit两树及历史220秘密扫描0。干净提交gate/verify/扫描和最终CI待执行，生产装配/真实迁移6/授权HTTP/OOM等仍待，父项不勾。#50已实际批准5904277600并正常合入mainc1ac421，本批将同步该纯文档收口。

本提交同步已获本人真实批准并正常合入的#50文档主干c1ac421，逐列保留双方04E/06证据；队列实现字节未变，干净版本完整gate/verify仍待执行，不提前勾父项。

2026-11-14队列候选已交#53：干净de2c408原完整gate四段0、10组实际MySQL/原全部回归及四生产镜像+候选扫描通过；完整CI43593896442成功/原17文件ZIP已下载独立核验，日志/源码SHA与本机相同。首次并行准备库造成互斥锁verify1保留后顺序重跑0；#50已正常合入且精确main43593495925通过/原件核验。当前只补证，本提交自身CI和#53真实他人批准另核；Target6/生产装配/实际PDF→队列/HTTP/OOM/默认HTTPS新链路仍待，A2.3/A2.4父项不勾。

2026-11-15小陈原#53补测与同步：#52实际APPROVED5908725476/最终CI43668637038原件核验后正常合入main2ece150，精确main CI43669560990仍运行。队列原10组真实MySQL与4源码/日志摘要核验；本人仅本机3组输入/摘要/结果测试0、长度前缀退化红1→逐字恢复绿0，完整check缺Docker1，后置SQL/verify未运行，audit/secret0。保留双方全部证据；本提交最终CI/实际批准及main待核，父项继续不勾。[本轮审查](../../../reports/changes/04E/chen-document-queue-review-2026-11-15.md)。

#52实际主干收口补记：main2ece150完整CI43669560990及原件独立核验通过；只验收私有客户端组件，不勾A1.2b整体或队列/迁移父项。本次在#53只补主干原件，队列输入未改，最终head门禁及实际批准另核。

本轮A1.3b开始真实实施：从已验收mainc1ac421独立追加准确000006及manifest/phase和共享Target6，增加五DDL中断/结构漂移/前向repair/五新增表逐表非空拒绝down及真实5制品备份/隔离恢复。普通Go编译测试0；首次真实库因夹具单条ALTER重复FK名1826失败、旧合同仍精确五号失败，均留证后修正，真实复验/完整门禁与PR待完成。生产私有服务未激活，配置/公开端点不改；#52/#53无实际批准，父任务不勾。

本提交A1.3b迁移/备份恢复候选完成：聚焦真实四组迁移、实际5制品停止/备份/中断6/独立恢复5/旧会话与五账号/TXT/pending/原202/保留源6前向修复均通过，RTO上界5330ms；关键结构守卫红1→逐字恢复绿0，41合同/3证据守卫/check/audit两树0。初轮夹具1826/404和旧合同断言失败原件保留；新增引擎边界与干净完整gate/实扫/CI/批准待验，A1.3b及生产接线不提前勾。

2026-11-14迁移6首提交3b2ec51本机干净原完整gate四段0，真实引擎/全部结构边界、新5备份恢复与原完整回归及扫描通过；但CI43601155201在精确摘要处发现本机CRLF与Git/CI LF不一致，check1、后三段未运行，原件保留。已逐字统一三个登记文件为仓库LF、重算并与Git blob核对，加反例禁止本机重算CRLF摘要后放行；不归一化检查或绕过摘要。本提交修复后的完整gate/CI仍待，#54保持draft，A1.3b不勾。

2026-11-14迁移6 LF修复91ac1d7本机干净原完整gate四段再次0，CI43602397354前三段0，但verify在Linux runner读取容器root创建的0600私有恢复文件时EACCES退出1；原件保留。修复为宿主wx预创建0600文件，容器只截断写入保留宿主所有权，Linux再断言owner和0600后读取，不把权限改成公开可读。新CI/完整门禁待结果，#54继续draft，不预填验收。

2026-11-14迁移6修复2241b38原完整本机gate四段0，最新CI43604614545四段0，artifact14118356836已下载，ZIP SHA-256 2a92161d4a357c2d97811894c8386746cdbd0bee6601461e9b83315d7cb6fa7b与GitHub一致。独立核验16原件、四组真实DI/五DDL中断/八恢复阶段、实际旧5与新6四二进制、隔离恢复5及源6保留、原18组05/五恢复/三HTTPS/四镜像和候选零HIGH/CRITICAL/清理，解包秘密扫描0；恢复上界本机5360ms、CI2137ms。原本机dirty=true如实保留，两个stat误标路径工作字节与Git blob逐字相同，刷新index后无源码差异；CI整树干净。最新仅补证/台账，最终head CI及Kevcco实际批准另核；#52/#53仍无真实review，三PR均未合并，生产接线在独立本地依赖候选继续。A1.3b及A整体不提前勾选。

2026-11-15小陈原#54审查并同步获审#52/#53主干：准确迁移/合同/恢复脚本字节不改，四处冲突逐块保留双方原件及队列10组门禁。来件CI43607095712原ZIP/全跟踪指纹/四真实DI五中断八恢复核验；本人迁移单测0，完整check缺Docker1、真实SQL/verify未运行，audit/secret0。新增合并head完整CI/实际批准及main待核，A1.3b与A父项不预填；#55仍须此前置。[审查](../../../reports/changes/04E/chen-migration6-review-2026-11-15.md)。

2026-11-15小陈原#54审查并同步获审#52/#53主干：准确迁移/合同/恢复脚本字节不改，四处冲突逐块保留双方原件及队列10组门禁。来件CI43607095712原ZIP/全跟踪指纹/四真实DI五中断八恢复核验；本人迁移单测0，完整check缺Docker1、真实SQL/verify未运行，audit/secret0。新增合并head完整CI/实际批准及main待核，A1.3b与A父项不预填；#55仍须此前置。[审查](../../../reports/changes/04E/chen-migration6-review-2026-11-15.md)。

2026-11-14小张在独立codex/04-document-runtime-2026-11-14组合待审#52/#53/#54候选，未合入main、未部署持有人库。本提交实现默认Go→私有解析RPC的持久worker、SIGTERM取消与数据库恢复监督；原子激活准确两个配置键/空样例/专属internal网络/私有认证探针与第五生产镜像扫描，六Document公开操作仍frozen。新增真实默认制品40份持久正文/195位置/逐字quote、实际停解析器而旧HTTPS/TXT/原pending保持、显式retry/停worker后入队重建/实际SIGKILL租约接管验证及证据拒绝守卫；目前Go普通全包/vet及带tag编译、43合同、私有健康3组/原核心与HTTP/Go互通、结构守卫测试通过，真实生产链路和干净完整gate/CI尚未执行，不预填通过。首次新测试夹具depends_on未创建及旧四服务清单断言失败已修正、原断言原子扩充精确五服务。#52/#53仍无实际review/批准；#54迁移代码2241b38完整CI43604614545及原件已核验，最新补证c242a51已交真实审查，最终CI另核。A1.2b/A1.3b/A2父项及A整体仍不勾。

本提交补充：第二轮实际默认worker八阶段已通过，40文件/195位置/196片段、原202、停解析器旧HTTPS、显式retry/停机入队重建/实际SIGKILL与epoch2接管均通过；原整体wiring随后因先重建容器丢失旧request-id日志证据而失败1，已把原日志断言放回重建之前，未删断言。第一轮普通404误按JSON解析失败也保留。固定origin校验受控红1→逐字恢复绿0，当前19组批次/证据守卫和44合同预期另以完整结果为准；干净完整gate/五制品实扫/CI待执行。#54最终c242a51完整CI43607095712/原16文件ZIP及源码树核验通过，恢复上界1390ms；三PR仍待真实批准。

2026-11-14本提交仅在本地接线候选合入#54补证c242a51，逐块保留双方进展/失败/成功原件；迁移与接线运行源码保持32cfa0b，未合入远端main。#54最终CI43607095712成功、原ZIP/四源摘要/真实DI与原回归/四镜像/清理/秘密扫描及整树593d9a92已核验；#52/#53/#54仍无实际批准。下一步在本组合的干净提交跑原完整gate和五制品验收，不把本地组合当依赖获批。

2026-11-14私有生产接线已交draft PR #55，干净874a428本机原完整gate四段0/verify574883ms、完整CI43609050688四段0/verify396589ms，已下载artifact14119960687原18文件ZIP SHA-256 04024891f1cb2ee704c9080903a7558afbedfdb8b5203866654e2c3b82813073并与GitHub核对。五精确生产镜像零HIGH/CRITICAL、真实40文件/195位置/196片段/原202/八恢复阶段、原05/身份/TXT/3和4和5恢复、10组队列/16 SQL拒绝、check/scan两轮真实互通/内核/探针及全部清理/秘密扫描独立核验；Windows与CI全跟踪输入指纹同a6f5ece269ed83f9638e0325117899559761052c2aaffc7be5bf649e104b5c09。本提交只补一项尚未被原回归证明的边界：实际MySQL停机恢复后，默认worker继续处理新文件并保留原202，防止监督器永久停工仍靠旧健康检查通过；新增第九阶段及严格顺序/结果守卫、带tag编译和守卫单测0，新阶段完整运行与本提交CI待验。#52/#53无review/comment/thread，#54最终c242a51完整CI43607095712/原件已核验，均未获真实批准或合入；保持#55 draft及所有A父项待办。

2026-11-14私有生产接线#55代码8d3d821已完成干净本机原完整gate四段0/verify572497ms及完整CI43610413611四段0/verify397334ms；下载artifact14120805655原18文件ZIP SHA-256 57a73a7ebc97736197922ee0945d04363280f71ecfc86b3f0b896a03421a23e9与GitHub一致。独立核验五精确镜像零HIGH/CRITICAL、40文件/195位置/196片段/原202、九阶段含真实parser故障/实际SIGKILL和MySQL恢复后新文件处理、四组迁移6/五DDL中断/隔离恢复5、原18组05/五恢复/三HTTPS、10组队列/16 SQL拒绝、两轮实际Go/Python/原内核/探针、同轮ID/全部清理及解包秘密扫描；Windows与CI全跟踪输入指纹同80f9c0ba71f8884405d7c6898f5576093b643d206be73e7e87d47aa173b439a3，head与CI预演36e3d947整树均21d96813c373d9e02b72d0cddee06dd3ea2df02c。本提交仅补报告/原件/对应共享行，运行输入保持，最终head检查绑定PR。#52/#53/#54及#55仍待其他账号实际批准，未合入main/未部署持有人库；六新Document HTTP与真实页面、OCR/语义及A父项仍待。

2026-11-15小陈实际收口#54：最终4ac423a获本人APPROVED5908869691后正常合入mainae18872，精确main完整CI43673282647/artifact14145621037原ZIP与全跟踪指纹、实际4组DI/五中断/八阶段备份隔离恢复/原回归及清理全部核验。仅据此勾A1.3b准确迁移与恢复组件；持有人库未升级。原#55合入该main并保留#52/#53新增回归与queue-test.log门禁，来件九阶段真实worker/40文件195位置196片段/实际SIGKILL和DB恢复已核验；本人完整check缺Docker1、探针导入失败未执行、SQL/verify未运行，audit/secret0。本提交最终CI/真实批准/主干复验仍待，A1.2b/A2.4/A2.5/页面与A父项不提前勾完。记录reports/changes/04E/chen-runtime-review-2026-11-15.md。

2026-11-15小张核对#52/#53/#54/#55真实批准/正常合入与精确main d874b66完整CI43675360843原件，通过私有服务/持久队列/40语料/迁移恢复验收；补勾已有证据的子项，不勾整体A或六公开HTTP/页面。用户本轮明确授权实际PDF/Word接口和页面，#49方向直接沿用，A3.1b的实际浏览器仍需本批验收。六HTTP/页面候选44合同、前端5组、业务3组、四组真实SQL/HTTPS通过，首轮nullable误拒失败已修复留证；默认实际Go-Python公开链路、完整gate/浏览器与最终审查待验。

2026-11-15本批公开接线进展：45合同/33前端/3业务和5组真实TLS/MySQL0；默认正式HTTPS main/outage/persist三段及原九worker/40语料/01和04和05/停库恢复/清理全部0，实际两格式经Go-Python入库后逐字出处与原件SHA一致。共享限流/20并发只存一份、显式重试3次、慢速体5秒504均验证；关键持久quote保护受控红1→逐字恢复绿0。三次夹具/网络/登录限流失败留证后修正，未删旧断言或放宽阈值。浏览器工具旧Firefox与新CLI不匹配，正在安装匹配版本；真实页面四态/原生200%、干净完整gate/五制品实扫、最终CI和Kevcco实际审查待完成。

2026-11-15小张继续公开接线：b55265e已有真实浏览器两档/767与768/键盘/双班师生/真实上传及逐字下载SHA、扫描和加密终态、长200字符标题/5280码点Word通过；发现第二长片段点击后高亮首行仍在视口下3372px，正修为聚焦高亮并滚动到片段，待同制品复验。原完整gate在会话中断/引擎关闭后无最终结果，不能算通过，原日志与README未暂存事实保留；正在恢复隔离环境重跑。原生200%尚未完成：模拟按键未改变DPR，Windows Firefox电脑控制因URL策略不支持停止，不将CSS缩放当验收。远端PR/最终CI/实际批准待。


2026-11-15小张续验：长2000码点出处已修复，桌面1440/手机360实际点击首行均位于28.9px并聚焦；真实上传、搜索、下载SHA、加载/空/网络失败、扫描待OCR/加密失败、双班师生与离页清空复验通过。早期加载探针延迟DNS异常已废止，以最终浏览器记录为准；临时令牌错误输出已脱敏且真实接口确认401失效。新增五组真实SQL证据缺失/跳过/失败/重复拒绝守卫2组通过。隔离浏览器环境已清理；最终干净完整gate、PR CI和实际批准待。原生200%因Windows浏览器URL策略工具限制仍待验，显式重试按钮另待实浏览器复验；不得标整体A完成或正常合并。


2026-11-15公开实现已提交[PR #57](https://github.com/zwh9616/campus-claw-plus/pull/57)草稿（代码5cac6db）。完整CI43693601789通过；与head整树相同的预演3df6f43原artifact14153148265，ZIP SHA256=8693942463a1aa4c4051291b5cd95cbaca59ac3a0b5e62e416251d3f8f0a45bf，18原件/全部跟踪指纹独立核验，四段0、verify508258ms、五镜像零HIGH/CRITICAL、三公开HTTPS阶段、五真实SQL组、九worker/40语料/迁移恢复/原回归/全部清理及秘密扫描0。本机同代码check/audit/secret0，verify最后离线组件重复复验超600秒退出124，保留失败而不放宽时限；已清理本轮被中断的私有服务/网络/测试凭据和五审计标签。桌面/手机真实功能与长出处修复已复验；原生200%与显式重试按钮实浏览器检查、实际批准和合入仍待。保持实现与自测，不把CI等同完整页面验收。当前补证提交仅文档/证据/状态，最终head CI另核。

2026-11-15小陈审查#57代码5cac6db与补证74ecfe3：完整CI43693601789及artifact14153148265原ZIP、2154跟踪Git blob、五镜像/五真实SQL/三公开HTTPS/九worker/迁移恢复/原队列日志与清理已独立核验，解包秘密扫描0；367浏览器源码/42原件摘要一致。本人npm ci/setup0、33前端/19合同守卫及全包Go/strict11通过，完整check缺Docker1，SQL与verify未运行。临时真实handler探针证明上传和retry两个202均缺已公布Location头，退出1并保留原件；原生200%和显式重试实浏览器仍待。保持draft不批准不合并，由小张在原#57修正并补同版本真实证据，最终head完整CI/main另核。 不勾A3/整体A；见reports/changes/04E/chen-document-http-review-2026-11-15.md。


2026-11-15小张承接#57的Kevcco实际CHANGES_REQUESTED（a05d258）：已在原分支补上传/原202重放和retry的Location，先用原真实handler探针复现红1，修复后httpserver全包绿0；在真实TLS/MySQL和默认HTTPS调用器增加所有Document 202头断言。原生200%与显式重试浏览器实测正在同版本补齐；最终完整门禁/真实批准/main复验待，不先标完成。


2026-11-15小张续验261d94e：Location缺陷已修复并推送，真实handler红1→全包绿0；修复版默认可信HTTPS main（含实际上传/原202重放Location断言）通过，完整CI跟进中。隔离Firefox真实登录/资料页已打开；Computer Use再次明确返回“Computer Use has been stopped for this turn because browser URL policy enforcement is not yet supported for the current Windows browser”，已停止电脑输入。原生200%仍未验，显式重试按钮实测尚未执行；需要人工在该隔离浏览器调到200%后继续实际指标/截图/交互验收，不用CSS或设备模拟替代，不冒用旧CI或旧批准。维持#57草稿与CHANGES_REQUESTED，不请求最终复审/不合并。


2026-11-15晚小张在真实默认HTTPS环境补#57重试实测：上传202后真实SIGKILL私有解析器（不改SQL），失败1→键盘Enter只发一次retry202/正确Location→真实ready2及逐字原件SHA通过；另份资料两次显式retry202/实际GET轮询至失败3，按钮隐藏/耗尽提示通过。耗尽页矛盾文案已真实浏览器红→绿修复，并重建frontend sha256:40eae59a240f6f9b148a4e829641be6b0faa264b5d8a71dc03ecc24a9600bd19复跑成功2/耗尽3/扫描needs_ocr/加密失败，实际Enter只一次写、GET轮询、202 Location、原件SHA均通过；本机类型/33前端/构建/strict11退出0。证据见reports/changes/04E/document-http/retry-browser/manifest.json。原生200%新窗口仍实测DPR1.5/innerWidth1281（Windows150%，页面100%），viewport=null/CSSzoom1，不冒称200%通过。9a327ac完整CI43698110827已独立核验18原件/跟踪指纹/三HTTPS/五SQL/五镜像及清理0，verify402973ms；本提交最终CI/200%/实际复审/合并仍待。


2026-11-15晚补证：64ea99a代码最终完整CI43714084399成功，预演095d282与head整树一致；artifact14162150910原ZIP SHA256 fe3ea94890179a9c4d3d3576a12c1398a634883982d1feca17a0921ff91860de、18原件和全部跟踪指纹独立核验，四段0、verify508019ms、五镜像零HIGH/CRITICAL、三公开HTTPS/五真实SQL/九worker/迁移恢复/原回归及全部清理通过，解包秘密扫描0。本机64ea99a完整check/audit/secret-scan亦全部0；429源码/30浏览器原件与Git blob一致。Location行内线程已由小张凭实证解决，Kevcco仍CHANGES_REQUESTED、未获新批准。新原生Nightly窗口多次实测仍DPR1.5/innerWidth1281/viewport=null/CSSzoom1（页面100%），尚未收到新窗口调整完成回复，200%未验证。保持#57草稿，不请求最终复审或合并；本提交仅补证与进度，新的文档head CI另核。代码原件见document-http/retry-final-ci/及retry-final-local/，200%通过后再请求实际复审、满足门禁后正常合并/main复验。

2026-11-15小陈复核#57修订64ea99a/补证dfc50c0：上传/原202重放/retry的Location实现与真实HTTP/HTTPS断言已补齐，本人httpserver全包0、33前端/类型0。独立下载完整CI43714084399原artifact14162150910，ZIP SHA256 fe3ea94890179a9c4d3d3576a12c1398a634883982d1feca17a0921ff91860de与GitHub及入库原件一致，2215 Git blob/四段/五镜像/五真实SQL/三HTTPS/九worker/迁移恢复/清理核验通过；dfc50c0完整CI43715317819成功。新增429源码/30浏览器原件摘要匹配，实际Enter只一次retry202/正确Location/ready2、耗尽3隐藏、扫描/加密不重试及耗尽文案修复可接受；这些为作者实测证据的独立复核，不冒称本人新数据库或浏览器会话。原生200%仍未验证，当前无可接续测试窗口，维持draft与原CHANGES_REQUESTED，不批准/合并；只待小张补同版本真实200%/键盘/长内容证据后复核。 不勾A3/整体A；见reports/changes/04E/chen-document-http-review-2026-11-15.md。


2026-11-15晚#57原生200%已实际补齐：隔离Firefox经Mozilla tabs.setZoom设置原生2倍，只读站点zoom记录=2，DPR1.5→3、宽1281→641，viewport=null/CSSzoom1/visualViewport.scale1；随后重启移除临时扩展和调试器，最终真实页面继续保持200%。修复长出处在正文DOM提交前定位的时序竞态（useLayoutEffect按busy/data/citation提交后定位）及列表Tab焦点未完整入视口；受控恢复旧逻辑红1、恢复修复绿0。最终14页面态/14个完整可见Tab停靠点/200字符标题/5280码点正文末尾/12次长出处/6份下载SHA、原生200%真实Enter重试15→ready2与16→耗尽3/实际轮询全部通过，另100%下1440/360出处复验0；真实隔离资源清理0。最终类型/33前端/audit0，完整check与本提交最终CI/实际复审/正常合并及main复验待。本次证据见reports/changes/04E/document-http/native200-final/manifest.json，04E仍全部小张负责，不提前勾A父项/B/C或持有人部署。


2026-11-15晚#57交审补证：代码ee7e285原生200%/最终键盘及重试实测完成，已转ready并实际请求Kevcco复审。该代码完整CI43725610304成功；预演eec9a608与head整树一致，artifact14166756905原ZIP SHA256 c9670aa6311cf4d0b05fcf0b99f1f383f0fbce784e16687f44922c755dff38a7、18原件及全跟踪Git blob指纹已独立核验，四段0、verify518477ms、五镜像零HIGH/CRITICAL、三公开HTTPS/五真实SQL/九worker/迁移恢复/原回归与清理均通过，解包秘密扫描0。ee7e285本机完整check0、429源码/68浏览器原件均与Git匹配。最新仍无Kevcco实际APPROVED，故未合并；待真实批准并确认最终head门禁后正常合并/main复验。本提交只补证与进度，代码保持ee7e285逐字一致，其自身CI仍按正常门禁跟进；不提前勾A/B/C或持有人部署。证据见reports/changes/04E/document-http/native200-ci/。

2026-11-16小张处理#57最新复审：补767/768实测时实际发现768–1000px状态与文件大小重叠，已修正共享列表选择器排除document-status，真实重叠断言红1→绿0；360/767/768/1440四档52截图、48次Tab、长200码点标题/5280码点正文末尾/逐字出处通过，另1000/1001边界无重叠。修复构建重新完成原生200%（站点zoom2/DPR3/viewport=null，临时扩展移除后验收）、14页面态、14次Tab、12次长出处及真实文档7失败1→Enter一次202→ready2、文档8两次202→耗尽3、扫描/加密不重试，五份下载SHA一致。本机完整check/audit0，实际JS/CSS与同次dist逐字匹配，隔离运行清理0；两处证据末尾空行按意见清理并同步原清单摘要。A3.1b浏览器验收完成，最终head CI/实际批准/main复验仍由A4.3收口，不提前勾A父项或持有人部署。证据见reports/changes/04E/document-http/breakpoint-final/。

2026-11-16：#57已获Kevcco实际批准并合入main a40b83b，精确main CI43804539643完整通过及原件核验。本人本机完整gate首次verify超600秒124、第二次最后私有HTTP夹具shutdown ENOTCONN退出1，均保留。测试客户端竞态已增加真实HTTP红1→绿0回归，仅ENOTCONN后继续读取严格响应断言，其他错误仍失败；本修复完整门禁/实际批准/合入后主干复验待，A4.3及父项暂不勾完。见[本轮报告](../../../reports/changes/04E/main57-followup-2026-11-16.md)。

2026-11-16 #58代码73cdd35干净本机完整gate四段0（verify 579267ms）和完整CI43807691548通过，两套原件独立核验及秘密扫描0；本次仅补证，最终head实际审查/门禁/合入后主干复验仍由A4.3收口，不提前勾完。

2026-11-16本轮：2026-11-16本轮加速推进：#58已获Kevcco对378f6ce实际批准，正常合入main659393b；精确main完整CI43810841732成功，18原件/2448 Git blob/五镜像/真实HTTPS与SQL/迁移恢复独立核验。本机原完整gate前三段0，verify600513ms超原600秒退出124，失败原件保留，A4.3继续未完成。等待验收时已实际准备OCR 50页盲测+10页低质开发负例+4独立开发正例、三份扫描PDF、100框和金标准/SHA；64页Poppler渲染与图像核对、5组输入/评分检查及错误CER分母受控红1→恢复绿0通过。Tesseract5.5.4源码及固定中英/方向模型已下载核对SHA/许可，仅为候选；OCR质量、引擎镜像扫描、B机器合同/迁移/接线未完成。当前分支codex/04e-ocr-foundation-2026-11-16，新增代码完整check/audit/历史与暂存秘密扫描0，最终语料检查与异目录二次生成一致；已提交[PR #59](https://github.com/zwh9616/campus-claw-plus/pull/59)，最终head CI与实际批准以该PR最新记录为准；全部04E仍小张负责。 详见reports/changes/04E/main58-followup/及ocr-foundation/；历史“待#58批准”不再是当前卡点。

2026-11-16续推进结果：#59最终c1d4ec9完整CI43816772935成功、18原件及全源码/五镜像/真实恢复核验通过；Kevcco尚无review或返修，未合并。超时优化fd67834干净本机原完整gate四段0，verify590105ms（原600秒上限，余量约10秒），2565 Git blob与18原件严格一致，五镜像零HIGH/CRITICAL及全部原回归/清理通过；原失败仍保留，A4.3待优化获审合入后精确main复验。Tesseract5.5.4真实14页开发图片已跑：4正例25/1618码点错误、合并CER1.55%，10低质负例全部触发暂定诊断，最长1523ms、容器累计峰值171937792字节；50盲测/100框定位/PDF栅格未验。候选40个OS包扫描零HIGH/CRITICAL，不覆盖源码编译Tesseract本体。新增独立OCR结果/教师校对OpenAPI3.1和2020-12草案、4组双路径与语义检查及逐字quote红1→绿0，新增代码完整check0；准确DDL/公开兼容/阈值/依赖闭包仍待，B1.2不勾。全部04E仍小张负责；本批已提交[PR #60](https://github.com/zwh9616/campus-claw-plus/pull/60)，依赖#59；最终CI/实际审查待，不直接合入#59分支，28 current、Target6、15 active及生产服务保持。 证据见reports/changes/04E/parser-check-concurrency/与ocr-engine-development/。

2026-11-16小陈实际审查：#59最终c1d4ec9获Kevcco APPROVED5917087195并正常合入main945a6ce，精确main CI43832496190执行中；OCR输入v1受审，不等于OCR通过。#60已转main并在原分支同步945a6ce；原head2590855完整CI43830685467及2605 Git blob/四段0/五镜像/运行恢复原件核验，独立12组新增检查、45合同/foundation/strict11及3处受控红1→恢复绿0通过。最终同步head CI与实际批准待核；28 current/Target6/15 active不变，A余项仍由小张收口，B机器合同草案与生产OCR不放行。[本轮审查](../../../reports/changes/04E/chen-ocr-review-2026-11-16.md)。

2026-11-16小陈会话原范围依据保留在chen-ocr-followup报告；本会话以AGENTS最新明确授权统一小张完成整个项目，保持合同、依赖、真实测试和远端保护。
本轮新增TSV词框/码点适配组件；B准确机器合同与迁移尚未冻结，不将组件通过记成B整体交付。

2026-11-16 本轮扫描PDF真实开发链路完成：固定pypdfium2 5.15.2/PDFium159.0.8149.0，14页PDF→200DPI栅格→Tesseract→TSV/quote；4正例35/1618码点错误，CER2.16%，10负例暂定诊断10/10；最终单页最长3090ms，峰值206745600字节，清理0。页数/像素预检及包含渲染的15秒子进程预算、180秒整任务/8MiB结果上限已实现；损坏/超限/101页/超像素原生反例通过，像素守卫红→绿。50盲测/100框IoU/持久校对与数据库迁移未完成；源码编译Tesseract及PDFium原生二进制安全覆盖仍待，不以OS包扫描替代。 本批继续原PR #61，不新增生产配置。

2026-11-16 本轮小张完成OCR校对持久事务与版本检索候选：准确四表追加DDL在独占MySQL8.4.13执行，五组真实检查覆盖20并发同键只建一版、异键CAS仅一成功、学生/跨班拒绝、旧修订与回执不漂移、索引/指针/幂等原子回滚、Unicode逐字出处与仅当前发布版检索；移除班级过滤真实红1→恢复绿0。原始文档v1/字节不变；本组件尚未注册HTTP/接线页面，完整OCR词框来源存储和迁移7备份/恢复仍待，Target6不变。 B1.2及整个B不提前勾，完整HTTP/页面/恢复验收仍待。

2026-11-16 本轮完成OCR原始词框/置信分数不可变快照与租约原子提交：复用真实4页开发PDF识别原件，原件摘要/完整OCRResult逐字保存，教师校对后原始出处不变；20并发claim只有一个owner，heartbeat/提交均校验owner/epoch/数据库到期时间，事务内部到期也全回滚。新增真实杀死持有人→未过期拒绝抢占→夹具到期后epoch2接管，以及三次耗尽/篡改摘要拒绝；九组真实MySQL通过，去掉最终到期条件红1→恢复绿0。候选SQL扩至六表，原Target6/接口/生产服务未改变；私有RPC/默认worker/迁移7恢复/正式校对接口页面仍待。 完整B任务及迁移恢复/页面未提前勾完。

2026-11-16 本轮跑通真实私有OCR/worker/数据库/校对检索链路：固定document-ocr:8092和鉴权，PDF由实际Tesseract重新识别，4页437词框原子入库；教师显式校对为revision2，同班学生检索有逐字出处、跨班为空，原始快照保持。真实取消已观察服务busy，取消后子进程回收/服务可复用通过；新增失败分类、显式三次重试和丢失租约取消，真实MySQL增至11组。此为隔离候选链路，尚未装配生产Compose/迁移7或公开校对页；PNG/JPEG和混合页仍待。 仍未标B整体完成，完整迁移/页面/质量验收待。

2026-11-16本轮主干同步：实际核对#60已于09:22:29Z正常合入main8ddd8f454880fd772c268f32080690c2364c4c92，Kevcco对881da2d的真实APPROVED已存在；此前“保护405阻断#60”的记录属于当时事实。#61现已转main并无冲突同步该主干，OCR/worker/SQL/测试源码与本批已验证c7f02fe逐字一致，不将#60批准冒称#61批准；当前最终head CI及合入后的精确main复验另核。最新用户授权仍为整个项目统一小张负责，不再设置项目内他人审批等待；远端保护仍须满足。

2026-11-16 本轮迁移7已接入真实嵌入式执行器：六表准确SQL/固定SHOW CREATE快照与SHA、6→7/空库7/六DDL中断dirty保留及严格前向repair、结构/历史篡改拒绝和空库逆向已实测；实际mysqldump的源6与源7分别恢复到两个独立库，原PDF/TXT/真实原202重放、OCR来源/校对版本与回执逐字保持，源7复核不变。修复了恢复后枚举显式冗余utf8mb4声明导致的误拒；只归一化该等价语法，错误字符集/排序规则等仍拒绝。结构保护红1→恢复绿0，首次失败保留。此为prepared migration7，生产Target6保持，公开接口/默认服务/页面仍待。 B整体和真实页面不提前勾完。

2026-11-16审查返修：Kevcco在#61对7fe97a9提出的跨512码点关键词漏搜和幂等缺文档作用域均用真实MySQL新增测试复现；原分支修复为512窗口/199重叠及用户-班级-文档-键作用域，13组真实MySQL已通过。原1—6 SQL保持，prepared7准确SQL/结构/SHA同步；新完整gate及真实RPC复验进行中，未把旧批准或中断门禁当作通过。详见[返修原件](../reports/changes/04E/ocr-review-feedback/README.md)。 B整体/公开页面仍待。

2026-11-16最终复验：功能head51464ad完整CI43858652543成功；原artifact14221544062/ZIP SHA ad58ea7cdeebc71a805ddfacc9d491d450afc35d91504e58b97047f8abac5fba已下载独立核对，预演0a57792与head整树一致，18原件/源码指纹/四段0/verify366136ms/五镜像与真实运行恢复通过、解包秘密扫描0。本机同head干净完整check0，一键gate仍因审计TLS网络退出1；原命令单独重跑audit两树0、261历史提交秘密扫描0，实际verify在原600秒内562472ms通过，21原件/同次源码/五镜像/HTTPS/SQL/九worker/迁移6恢复及清理均核验，解包扫描0。修订后的13组OCR MySQL、4组prepared7迁移及5阶段独立恢复6/7均0，准确原件更新。两条Kevcco行为意见已修复并凭证据解决线程，已请求复查；正常合并51464ad被GitHub405拒绝，原因为仍有一项write审查CHANGES_REQUESTED，未合并/未冒称批准或main通过。本提交仅证据和进度，新文档head CI另跟进，生产仍Target6/28 current/15空active；公开OCR/校对页及B整体待，继续开发不等待人员反馈。

2026-11-16图片OCR推进：新增PNG/JPEG单帧、签名/CRC/尺寸/20MP及元数据隔离准入，复用原Tesseract而不加解码依赖。实际14开发图片经Go/私有HTTP重新识别，4正例25/1618错误、CER1.55%，10低质负例全部低质或失败；2个元数据变体结果逐字不变，超像素/损坏PNG/JPEG三种真实拒绝正确。旧4页PDF/worker/校对检索/取消及13组MySQL保持通过。识别容器7代码文件、无gold/盲测，全部专属资源清理；私有OpenAPI准确补齐，公开草案移除旧私有path。像素守卫隔离红1→绿0、默认Python增至10组/私有合同2组，最终完整check0；audit两次TLS网络失败后原命令两树0。默认地址池并发耗尽的失败原件保留，改用已有显式空闲internal子网分配器后复验0。前序d540bdc完整CI43861270879成功；本批最终CI/本机完整verify未重跑，公开图片上传/版本API/校对页/混合页/native安全闭包和正式盲测仍待，不勾B整体。

2026-11-16同分支协作合并：Kevcco远端d14967e补入对d540bdc的真实独立复核：两项行为修复、300000边界组合、Node/Go/Python检查、完整CI43861270879原件及迁移/OCR源码均已核验；未冒称新MySQL/OCR会话或本批图片批准。正常合并保留其全部报告/ZIP。职责文字以本会话当前完整目标“由小张完成整个项目、不需别人批准”为最新明确授权，保留实际门禁和远端保护；不是回退项目到旧暂停计划。仅文档冲突，全部运行代码/测试/合同与a47f0f6相同。详见[上下文与合并记录](../reports/changes/04E/ocr-images/merge-scope.md)和[小陈原报告](../reports/changes/04E/chen-ocr-followup-2026-11-16.md)。

2026-11-16最新合入事实：Kevcco于12:19:20Z对d14967e提交实际APPROVED，#61随后正常合入main909eefd7e296d72cedeabde7b80547a66d893516。此前405为当时真实拒绝，当前已解除。其批准范围不包含本地a47f0f6新增PNG/JPEG；本批同步新main后另开后续PR。合并远端复核文档后foundation/46合同/strict11及OCR相关全部通过，运行代码/测试/机器合同与a47f0f6字节保持；主干909复验及新候选CI另跟进。

2026-11-16公开OCR组件推进：已冻结七操作合同、实现显式HTTP处理器及状态查询，不改变默认Target6/28 current/15空active。真实身份SQL会话/受信测试HTTPS/MySQL7四组通过，49响应Schema核对；切班/撤销与跨班、201重放/旧修订、原件v1/原202、2000码点检索、TXT共享配额、回滚及2MiB解码/12MiB转义请求均验证。新增保持连接慢body实测发现并修复OCR/Document/TXT读取截止清零/遗漏，三路红1→绿0、5秒业务截止不变；缺bearer保护同源隔离红1→绿0。完整check0及新增合同锁5组0，固定Node22容器两锁文件audit0，原Windows三次TLS失败保留。当前本地未推送；默认干净候选运行验收将继续，GitHub访问仍403/404，远端任务状态不猜测。图片原件兼容/生产激活/校对页/正式质量及全项目其余模块继续待，不勾B整体。 当前准确公共七操作合同见docs/contracts/ocr-public；原draft无公开path，仅保留共享Schema，不重复冻结。


2026-11-16图片原件组件：冻结准确候选000008单原子ALTER，不改已发布1..7 SQL及默认Target6。真实MySQL8.4.13保留旧PDF/Word/扫描PDF元数据与原件，PNG/JPEG的needs_ocr/attempts0/1页准入及13个约束拒绝通过；跨班OCR复合FK仍拒绝，SQL NULL不能绕过页数，没有创建假解析作业。隔离变异准入attempts约束红1，恢复后两轮绿0，专属资源/凭据清理全过。基础、46合同、strict规约通过；仅候选SQL探针，不宣称嵌入迁移8/dirty/备份恢复/生产接线/公开图片页面完成。公开OCR代码已本地提交1d68d73，独立干净工作区完整gate的check/audit/secret已通过，verify尚在执行；GitHub仍不可读，本地后续未推送。


2026-11-16独立干净1d68d73完整gate：check/audit/secret全0，verify在600489ms真实超时124，未计通过；末尾离线重复解析器检查尚未完成，本轮Trivy DB下载约71秒。五制品实扫、真实HTTPS/九worker与公开恢复、SQL及Target5→6恢复此前已完成，原件保留，不能合称完整verify0。已只清理报告绑定的五审计标签及精确label归属的遗留client服务/网络/失效测试凭据；无法唯一归属的离线候选镜像标签保留，未全局清理。新调度保留制品前置、原两完整运行套件/全部场景和阈值，之后隔离HTTPS/SQL并行且all-settled后才验证/清理。三组真实子进程覆盖前置拒绝/等待全部/超时/取消通过；串行变异同源测试红1→恢复绿0，原批次/迁移/公开HTTP守卫及新3组全过。实际新调度完整gate尚待干净候选执行，不宣称超时已彻底解决。

2026-11-18实际清单核对：A1.2/A1.3父项已由既有私有RPC/默认五制品、精确迁移6/中断repair/5备份隔离恢复原件实现；A2.5/A3.1/A3.2由真实六HTTP/双班师生/PDF与Word页面及样板/浏览器证据覆盖，本轮不重复把已交付项留空。A4.2本轮完整gate四段0（check320304ms/audit8554ms/secret20109ms/verify464278ms），同轮五制品扫描/HTTPS/真实SQL/worker/备份恢复和清理通过；旧失败仍保留。来源为d005b5e工作树、指纹6079455e445a7fb800f0d530a57dfe7f99ecdcb07ea19c86e5fddbc2c86ed26c，非干净main或新CI。A4.3远端精确主干验收仍待，不宣布A阶段/04E整体完成。prepared8与校对页仅后续组件候选，v1正式OCR清晰CER及bbox失败保留，B3.1仍不勾。原件见reports/changes/proposal-closeout-2026-11-18与reports/changes/04E/ocr-review-ui。

2026-11-18 B3.1量化候选完成：仅开发集选型后先冻结OSD/PSM6/脚本选语言和原栅格逆映射候选，再新建/冻结独立v2盲测；原评分器、阈值和v1输入保持。v2首次清晰205/20608=0.9948%（中文3.7744%）、旋转45/5132=0.8769%、bbox100/100，原v1作为暴露回归清晰217/16140=1.3445%（中文4.5922%）、旋转53/4054=1.3074%、bbox100/100；两套各60输入全部实际执行、页号100%、负例10/10、无识别或格式失败，均0。只关闭离线冻结候选的量化质量项，不把B1.2/B2运行接线、混合文字层/图片兼容/页面与B3.2全门禁或远端main写成完成。原首次失败及全部120响应/失败开发实验仍保留，见reports/changes/04E/ocr-quality-v2。

2026-11-18选定OCR运行组件：四组真实私有HTTP通过，7个正例/12页及混合页文字优先、全页偏移/框、五类整项失败、缺模型/代码摘要拒绝和子进程秘密环境隔离均0。旧/新标识兼容并保留历史原字节；实际混合快照Go读取和公开/私有双路径验证通过。校对页新增词框按需展开及50条分页，10组浏览器/24图/原生200%通过。原首次SDK版本串及PDFTextPage关闭失败保留。默认服务、公开图片兼容、原生安全闭包与B阶段完整运行/主干仍待，不勾B2父项。见reports/changes/04E/ocr-selected-runtime。

2026-11-18图片原件公共兼容组件：prepared8显式装配真实HTTPS/MySQL8两组/49响应0，20并发同键/配额、无自动作业、原件/回执事务、已发布有效review的学生可见性/同快照计数、PNG/JPEG原字节与附件、篡改/回滚通过；隔离发布读取保护红1→原源码恢复绿0。选定核心另完成实际RPC/Go worker/SQL/教师发布/学生检索与真实取消复用；13事务、2链路和14开发图片0。默认接线、完整native闭包、页面真实交付/B主干仍待，不提前勾B2/B3.2。用户选既有模型服务并自行配置密钥/总预算，chat与embedding使用独立base URL/密钥/模型，忽略目录仅准备文件且默认预算0；不把填写准备文件当模型功能已启用。


2026-11-18后续候选实测：真实HTTPS/Firefox159/Target8/native镜像内OCR/Go持久worker的校对页9流程/10图0，含原键丢回执唯一review2、刷新Cookie回看、切班卸载、双班权限及PNG/JPEG发布后学生原字节下载。该OCR树完整gate四段0（check324822ms/audit6938ms/secret21010ms/verify487598ms），首次审计TLS失败另存，非新CI/main；默认Target6/current28/15active不变，SDK嵌入审计和B默认接线仍待，不勾B父项。随后按用户20元授权冻结独立共享预算账本，Windows和固定非root/无网络Python各14组实际SQLite/进程/回滚通过，未知费用释放守卫隔离红1→恢复绿0；仅组件准备，不读取模型密钥或发起推理。C1.2的真实模型/维度/价格上界/出站与请求接线尚未完成，B前置及C清单保持未勾。证据见reports/changes/04E/ocr-real-browser、model-budget及proposal-closeout。

2026-11-19本机B正式验收：小张按仅本机范围关闭B1.2/B1.2b/B2.1/B2.2。准确公开七操作/图片原件兼容、私有RPC、独立配置、原生完整依赖与许可/审计、000007/8和6→8停写备份隔离恢复及全部故障均已冻结并实际实现；Target8/35 current/17空active/六制品默认接线、真实12流程/9图浏览器与本轮完整gate四段0完成。gate时间09:45:54.694Z，check329975/audit6425/secret81231/verify392423ms，d005b5e dirty测试树前后指纹489555784342082028c23ac07c057d5962b7b534b612fd4d8233654acb33a006相同。原时限、质量阈值、金标准、历史SQL、六制品同轮ID与所有旧场景保留。37同轮原件/摘要核验通过，完整扫描和默认实际运行绑定该轮六索引；新证据/清单是在此后追加，未更改运行源码。

质量/故障确实在C1索引执行、浏览器确实在455索引执行，不冒称新索引重跑；准确源配置blob SHA da3834d8726dd4475566554303f0de558688d06512a0911a503f3bdea567df73与最终新OCR索引扫描的完整ImageConfig（含入口/环境/用户/架构/全部rootfs）逐字段完全一致，前端浏览器与gate完整配置摘要/内容和全部rootfs也一致。Docker索引另有构建证明元数据，原两份完整index/manifest/config/attestation和本次只读核对原件保留，不以仅比较文件层放宽制品身份，不取消provenance/扫描。B3.2的本机故障/权限/全门禁部分均完成，远端main/CI依用户授权后置仍不勾；本机B进入C条件由local-development-scope.local_B_evidence记录。C真实模型尚未调用，共用CNY20上限保持，模型/索引/出站及费用规则仍须先冻结再实施。证据见reports/changes/04E/ocr-default-activation/gate-success-manifest.json及default-browser-success-manifest.json。

2026-11-19 C1.1输入准备（不提前勾项）：53个有确切CC-BY-NC-SA4.0许可的章节全取得并保存SHA；正式100份课程摘录/1000个唯一内容段、独立开发6份/300段已按问题/向量/得分产生前的确定性均匀分位选段规则形成，原4967段及失败下载/总结章结构记录不删。正式/开发原始段完全分离，无真实学生数据，署名/来源/改动说明入每份DOCX。固定Python镜像/非root/无网络的既有DOCX核心实际读取106份，正文及全部1300内容出处/位置逐字一致，正式每份10个位置，无虚构Word页码。6项单元与实际许可保护红1→恢复绿0/解包秘密扫描0，准备包见document-parser/testdata/semantic-v1和reports/changes/04E/semantic-preparation；100盲测题、20开发题、相关集合/理由及真实keyword基线仍待，C1.1/C1.2及其后都不勾。公开模型目录核对不使用认证信息/推理接口，不计为真实模型能力；独立chat/embedding地址和CNY20预算确认未变、无项目付费模型调用。新完整check重跑中，不拿前一B门禁冒充新准备源码已全过。

C1.1同日本轮修订输入v2：实际人工审查发现网页折叠按钮混入文本，未出题/未调用模型时补summary/button排除并保存原v1；全部53章仍保留，清理池4798正式段/4724唯一，按原均匀规则生成100份/1000唯一实质段，独立6份开发资料290段。现有DOCX核心再验证106份/1290内容出处与正文完全一致；6项离线检查、许可和控件两个原源码不变的真实红1→恢复绿0、父级目录真实链接拒绝、v2两包完整解包扫描均0。完整check两次0；输入计数/证据说明随后另核当前6项0。数据与旧版本在document-parser/testdata/semantic-v2及v1分列，新的问题标注/keyword基线尚未完成，不勾C1.1或声称语义能力可用。价格已从配置对应平台的公开元数据接口核对，后续须固定供应商和价格上界，不依赖用户补价；本轮未发模型推理或更改账户限额。

2026-11-20 C2 prepared9组件推进：准确SQL9/manifest/available登记与严格连续前缀执行器已实现，默认Target8/35current/17active/六制品不变。真实MySQL四组及DDL前/11步后12中断、普通拒绝dirty、旧表/源复合键/CHECK/非前缀/历史/完整9回执缺表拒绝、repair再中断与空测试逆向通过，结构守卫红1→恢复0。已明确选用Go1.27.4/Nginx1.30.7的安全8留存，实际8备份升级9后分别隔离恢复8与9，旧8源码程序拒绝9、原TXT/PDF/202/OCR修订及PNG/JPEG逐字保持，源9保留。27合同/审查与9组双路径/Unicode回归0。原件reports/changes/04E/semantic-migration9；新原完整gate待，实际已审制品HTTPS回退/默认9/网关/持久索引/公开模式/页面和C3仍未完成，C2.1/C2.2不勾、33/40保持。新增显式check:semantic-migration，默认激活须接入运行门禁并保持原时限。无模型新增调用，不提交/暂存/远端、不动持有人或旧预览。

2026-11-20 C2预算运行绑定组件：先冻结runtime-binding-v1，再实现逐事务前后expected/marker及启动nonce/identity复核，不初始化或修复真实账本。Windows/Linux各9组及marker守卫红1→恢复0通过；首Windows连接未关闭清理失败保留，修正后通过。独立检查追加原预算门禁。实际project卷与私有配置未读写/挂载，无模型调用。宿主准备器/网关HTTP/索引/页面/C3未完成，33/40不变；上轮完整gate在OCR SDK保护处失败后三段未执行，单项复跑不代完整通过，新完整gate待。见reports/changes/04E/runtime-wallet及semantic-migration9/gate-failed-manifest.json。
