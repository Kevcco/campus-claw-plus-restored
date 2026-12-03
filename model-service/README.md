# 模型服务预算组件候选

2026-11-20：已按[lifecycle-v1](../docs/contracts/model-budget/lifecycle-v1.json)显式建立唯一真实项目账本。`npm run model-budget:status`每次从固定外部卷真实读取并核对独立绑定，不发模型请求。初始化后实际CNY20/已用0/待确认0；重复`model-budget:initialize`拒绝且余额保持。Windows绑定位于当前用户AppData/Local/CampusClawPlus/model-budget-v1，独立于工作树/output、MySQL及索引；里面只存身份与固定限额，不存可被还原的余额或任何API密钥。卷不可用/绑定错配/损坏均拒绝，绝不自动重建余额。

`model-budget:complete`只收尾已有初始化意图和已存在有效账本，保留全部原收费/不确定预留，不补建缺失DB。7项真实模拟费用/隔离卷测试及nonce守卫红绿通过；原预算14项保留，新增`check:model-budget-lifecycle`接在原预算检查后。实际供应商调用仍须准确出站/输入/费用合同及同一账本接线，本轮尚未请求模型；下文较早“真实项目账本仍待”为当时过程，当前C1.2其他工作仍未完成。

依据用户合计20元授权，小张冻结[独立账本合同](../docs/contracts/model-budget/profile.json)。此目录包含共享预算账本及显式嵌入连接组件，不启动服务、不读取环境或本机真实密钥；默认系统与active配置不变。真实项目账本、服务接线及整个C1.2仍未完成，不能把组件测试当成用户账户消费限额已设置。

2026-11-19用户补充embedding价格授权：按其所答问题单位，输入单价最高10元人民币/百万Token，见[单价授权记录](../docs/contracts/model-budget/embedding-price-authorization.json)。chat与embedding共用的累计总预算仍为20元；单价上限不增加额度、不代表供应商实际报价或账户限额已设置。固定路由、真实价格/换算上界和同一账本的请求接线仍待C1.2完成，目前未调用项目模型。

`budget.py`只接受绝对私有文件路径和整数CNY微元（一元=1000000单位），最大授权20元。由明确初始化创建唯一账本；再次初始化、账本丢失/损坏或限额不一致均拒绝，不自动给新余额。chat与embedding必须由后续同一个模型网关使用同一个持久账本，不能按密钥、服务或进程创建新额度。

调用顺序为：先证明单次输入/输出/价格/币种换算的费用上界，`reserve`原子预留，再以`begin_send`取得仅一次发送权，最后按可信费用凭据`settle`。尚未发送才允许取消预留。超时、崩溃或不确定回执保持全部预留，没有自动过期/释放/重试。供应商实际费用超过已证明上界时如实记录并阻断后续请求，不能隐瞒超支；价格证明及实际调用仍是后续接线责任。

SQLite使用BEGIN IMMEDIATE、WAL和FULL同步，实际持久余额与全部尝试逐次核对。不存提示词、答案、供应商URL、模型密钥或学生标识。冻结版本1不自动迁移已有账本；后续升级需要保留原已计费用和不确定预留。

运行 `npm run check:model-budget`，使用固定Python镜像、无网络、只读源码、128MiB/1CPU/32PIDs，14组真实SQLite/进程/事务检查。并发测试以模拟费用验证64次争用只有20次一元额度获准，不产生真实消费。`--mutate-unknown-release`仅破坏忽略副本中的未发送条件，相关测试应真实非零，原组件不改。证据在[04E预算候选](../reports/changes/04E/model-budget/README.md)。

2026-11-19 C1.2组件：先冻结[账本身份和截止时间](../docs/contracts/model-budget/binding-v1.json)及[精确连接合同](../docs/contracts/semantic-corpus/embedding-component.json)，再实施`embeddings.py`。只接受显式凭据和绑定身份的同一20元账本，固定OpenRouter/Qwen3-Embedding-8B/4096维、Nebius bf16且不回退；DNS全局地址校验后固定连接IP，保持严格CA/SAN/SNI/Host，无代理或重定向。查询1.5秒、建索引8秒，SQLite锁争用也使用同一截止时间；失败后最多0.1秒登记未知费用，不能自动释放或重试。

输入费用按模型最大上下文预留，真实USD账单以冻结的10CNY/USD保守预算记账值向上取整为CNY微元，同时保留原USD费用；这不是市场汇率或银行卡限额。单价仍须不超过用户10CNY/百万输入Token，可信实际费用超单价或预留先入账再阻断全部模型调用；账单缺失/不明确保留全部预留。无有效4096维有限非零向量时不伪造结果；坏向量也不能抹掉已确认费用。

`npm run check:embedding-component`运行原预算14项、新身份/截止时间4项、连接/账单9项及真实本机TLS/进程10项；Windows上另实跑同样37项。固定无网络镜像内仅替换测试DNS/拨号/临时CA，生产连接、严格证书检查、HTTP解析、计时器及SQLite实际运行，不访问模型服务。临时证书由固定Go工具链生成，两份私钥仅留本轮忽略目录并在结束删除；自有容器按准确名字/标签检查清理。四个受控破坏只写忽略副本，分别退回旧地址判定、移除身份核对、超单价阻断和绝对超时计时器，必须真实失败1并恢复通过0。新检查已追加原check末尾，原所有检查和时限保留；最终完整gate实际结果另记录。

地址修订：除标准库`is_global`外，显式拒绝reserved、site-local、带scope、非字符串以及IPv4-mapped/6to4/Teredo转换形式。实际无网络诊断在旧源码复现六种错误接受，新源码全部拒绝且原生公网IPv4/IPv6仍接受；不是关闭IPv6或放宽证书。该修订前15:08:45Z完整gate四段通过已独立保存；修订后15:27:10Z新完整gate四段0，准确源指纹c77cd9c1…前后同，原件另见[本批证据](../reports/changes/04E/embedding-component/gate-current-manifest.json)，两版不混用。
