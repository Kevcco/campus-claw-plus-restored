# 04E C语义检索本机候选合同

负责人小张，关联DI-SC-20..25。真实开发校准和此前原完整本机门禁已通过，按仅本机范围完成C1.2准确冻结：9组双路径/语义检查、实际MySQL十表与11个结构快照、向量长度保护破坏拒绝并恢复通过，证据见[本轮记录](../../../reports/changes/04E/semantic-contracts/README.md)。此目录尚未激活默认服务、公开vector/hybrid或迁移9。当前仍Target8、35 current、17个空active配置和六制品，持有人库及既有预览不升级；无提交或远端动作。C2和C3及新完整gate仍须真实执行。

模型、维度、输入格式、融合、无答案参数以不可变[profile-v1.json](profile-v1.json)为准。参数只来自独立开发集77组选择，不因正式题结果更改。开发结果与正式质量验收分列；正式100题模型执行仍为0。

候选源的稳定顺序：document_id数值倒序，同文档parsed在ocr之前，随后页/逻辑块unit、片段ordinal与源标识递增；排名同分沿用此顺序。与校准相同，keyword只匹配quote的原始区分大小写字面子串，先截100；vector精确cosine后截100；RRF60等权。源不足10条时，第10名比较基线定义为0（只用于阈值比较，不补向量或假出处）；空完整generation可返回合法空且不调用模型。此边界不改变已有338段开发或1000段正式计算。模式故障仍须报错，不能用空集合掩盖损坏。

## 公开接口与页面行为

[公开OpenAPI](openapi.public.json)只引用[单源Schema](SemanticPublic.schema.json)，不写入默认paths。GET document-search的keyword请求、响应和字面排序完全沿用现有实现；新vector/hybrid响应增加不含模型/费用信息的index_version，items仅复用现有DocumentCitation与OCRCitation。JSON/查询/请求头拒绝未知或重复业务参数，规范化q后1..2000码点、top_k默认4/最多10。教师与学生均可搜索可信当前班级；没有客户端class/role参数。

教师POST document-index/rebuilds，JSON恰好force和retry_job_id两个必需字段，默认页面发送false/null。Idempotency-Key按用户/当前班级持久，摘要覆盖规范化请求及目标profile；重新认证后原202优先重放，同键异载荷409。并发已有本班活动job时返回同一job并分别保存各自原202，数据库active_class唯一约束兜底。force=false且已有同源/profile完整索引时复用上次成功job，不发模型；force=true显式建立新generation。retry_job_id只能属于本班同profile且已failed，否则404/409；重试创建关联新job，复用已验证且已结算的artifact，旧job、账单和unknown预留保留。force=true与retry_job_id不能同时使用。

GET document-index仅教师可用，无job_id时返回本班索引与最近job，显式job_id时返回该班指定job状态；不存在/外班统一404。202的Location与status_url必须逐字等于该job路径，页面可刷新回看；学生写和读取管理状态403，旧会话401。重建写复用现有每用户12次/Unix分钟的写配额；原202重放按原规则计数但不另付费。

资料页提供关键词/语义/混合三个明确选项；教师可见重建、进度和失败后的显式重试，学生不见管理按钮。索引未建/落后或模型故障显示可操作原因和显式关键词入口；不得在vector/hybrid失败时偷换模式、返回假空或伪造出处。延续360/1440、键盘、原生200%与真实HTTPS师生验收。

## 索引权威与任务恢复

源只包括本班ready的document_chunks及教师published_revision>=2的document_ocr_chunks。向量和源引用不授予权限；先校验可信会话/角色/班级再读取该班完整manifest，不能全库排名后过滤。模型响应后再验证会话成员资格，最终RR事务校验source_epoch/profile/head及每条持久正文、位置、版本、published_revision和quote SHA，任一不符整次503。跨班资源404，不暴露存在性。

Source的source_key是canonical JSON数组的SHA256：普通块为["parsed",document_id,document_version,chunk_id]；OCR为["ocr",document_id,revision,page,char_start,char_end]。ID保持字符串，其余数值按Schema。Manifest.sources按source_key字典序唯一排列，quote_sha256=SHA256(UTF8原quote)，input_sha256=SHA256(UTF8(title+LF+quote))。Manifest含可信class_id、profile_id和十进制字符串source_epoch；canonical JSON递归按对象键Unicode顺序排序、不增加空白、UTF8无BOM，数组保序。source_digest为完整canonical manifest SHA256。generation_id为canonical对象{class_id,profile_id,source_digest,nonce}的SHA256，nonce为一次新生成的32位小写十六进制；不能只用时间戳。

在解析ready发布或OCR review发布的同一SQL事务UPSERT并递增本班source_epoch，初始化前的旧资料在首次重建完整枚举。新generation固定profile/manifest/epoch；全部artifact SHA、4096维有限单位向量、数量和持久出处验证后，在同一事务锁epoch及head，复核源未变和完整owner/epoch/running/未到期租约，CAS发布complete及head。旧head在失败时保留；若旧head源和当前目标profile仍一致可继续读，否则503 index_lag。不能只检查命中片段而遗漏新增资料。旧generation/artifact不自动删除；后续清理也不得破坏历史出处或真实账本。

worker并发1、UTC租约60秒、20秒心跳、1秒轮询；外部模型绝不在SQL事务内调用。每段调用前在SQL记录稳定attempt_id、输入SHA及当前job执行epoch，标记dispatched后才调用网关。SQL恢复、重启或超时发现相同attempt时，只能由可信账本状态核对，不得换ID自动重付；网关拒绝任何重复attempt。进程重启后发现dispatched未结算立即failed/worker_interrupted，保留占用，等待教师显式重试；已settled但SQL缺artifact也不能当免费重算。显式重试可新attempt，既有收费/unknown永不抹除。已可靠持久化artifact按class/profile/source_key/input_digest精确复用，不能跨班或跨版本串用。

SQL CHECK/FK只证明结构，不能代替应用层单位范数/摘要/发布状态/租约/授权回查。C2先提供available prepared9及独立`npm run check:semantic-migration`，默认server/admin仍精确8，不自动升级；完整C2激活时才同步9及把新迁移运行验收接入完整门禁。准确回退8改选2026-11-20安全维护通过的Go1.27.4/Nginx1.30.7源码和制品，旧留存保持历史。逐11个DDL及DDL前中断、严格连续前缀repair、旧数据/原202/OCR与图片保真、实际8备份独立恢复8/9须用真实数据库证明；prepared迁移证据不代默认9、实际HTTPS9→8回退或公开语义功能。

## 在线配额与错误

vector/hybrid共用每用户滚动60秒30次持久配额；锁users主键后删除该用户UTC_TIMESTAMP(3)-60秒及更早记录、计数并插入nonce，在同一事务串行准入。切班、换会话、重启不能清零；合法请求的依赖失败/无答案也计，31次429带最短等待秒数Retry-After且不调模型。非法输入和未授权在额度/费用前拒绝。quota仅存用户ID/时间/nonce，无查询正文；旧keyword额度保持。

在线语义HTTP从进入路由到最终出处验证总预算2秒，query模型1.5秒包含DNS/TLS/发送/响应/账本，document单RPC总8秒；其他HTTP5秒与公开health真实MySQL3秒不改。仅离线开发可用32秒calibration_batch，网关请求枚举绝无该purpose。模型/账本/索引损坏或不足503，超时504，配额429；公开使用既有Error码，不回显上游正文/模型钥/费用或内部attempt。精确私有reason映射由runtime合同指定。

固定4vCPU/8GiB、预热后100个不同真实查询p95<=2秒仍需实测。允许有界class/generation向量缓存和不含正文的DNS/TLS池；禁止query向量/结果缓存。质量阈值和200次授权对抗保持，不用开发分数或组件检查替代正式验收。

2026-11-20 C2合法长OCR输入补充冻结：[source-input-v2.json](source-input-v2.json)只将显式document上限对齐既有4096码点OCR引用+200码点标题的最大17185 UTF-8字节；query及旧无purpose/校准仍12288，总批量/价格/完整context预留/时限不改，不改封存profile或重分段。真实SQL来源manifest同时须通过公开双路径合同，包含既有必需OCR受保护url。新源码需新镜像/实际验证，旧已审ba8不代本批。
# 当前查询等待约定

用户2026-11-20明确保留当前模型供应商并允许延长查询等待；[query-latency-v2](query-latency-v2.json)将模型query固定5秒、公开vector/hybrid固定6秒，固定资源100次预热查询p95目标同步为6秒。模型/profile/质量阈值、20CNY和unknown、keyword/其他业务5秒、document8秒、健康3秒及原完整gate时限不变。旧合同与证据的1.5/2秒属于历史时点，不能倒记通过；当前机器合同已同步，新实现/制品和验收仍待。


## 当前10/11秒硬等待与6秒性能目标

用户2026-11-21明确选择[query-latency-v3](query-latency-v3.json)：query10秒、公开语义搜索11秒，正式p95仍≤6秒。旧时限和证据保留历史原义；模型、排名、质量、document8秒/健康3秒及原门禁不变。七unknown保持，不自动重发。新候选实现与真实验收另记。
