# 04E 完整索引读取与持久查询配额

小张本机实现，DI-SC-22/23/24。4组真实prepared9 SQL、16项domain/排名/完整清单/搜索流程和8项原RPC单元通过。每阶段独立1GiB无swap/1CPU/networknone数据库实际Running=true/OOMKilled=false，索引head和30次配额两处保护在忽略副本实际红1→恢复0；源码不变，准确清理。

索引读取先新鲜授权、全班来源manifest与已发布head/profile/epoch/数量核验，再只加载该班generation对应且已settled的artifact。逐项source/input/quote/向量SHA、来源字段和4096维有限单位范数均复核，缺项/额外项/未结算/损坏/不同模型参数或版本落后均拒绝。模型后再次校验真实身份、当前head和完整清单，引用只取自持久正文。

SQL按用户主键串行30次滚动60秒准入，35个真实并发恰30成功/5限流；新Store、会话或切班不重置，其他用户独立，旧记录在边界删除，未授权无配额副作用。SearchService按准入→完整索引→新query attempt单次调用→排名→最终授权回查，不缓存query、不自动重试、不换keyword；合法完整空索引无需模型且仍复核。使用原2秒总期限，模型截止错误明确超时。

此处向量仅为显式合成存储夹具，不声称真实模型、构建worker或正式质量通过。当前未装配默认HTTP/页面，33/40及默认8/35/17/六制品保持。构建job/租约worker、长OCR输入与私有RPC上界对齐、实际模型、默认9/七服务、新完整gate/扫描与C3仍待；没有模型调用、提交或远端动作。原件逐成员SHA见[evidence-manifest.json](evidence-manifest.json)。
