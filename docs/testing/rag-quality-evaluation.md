# RAG 评测输入与报告

对应 `evaluate-and-improve-rag-quality` 的 RQ-01/02。入口为 `scripts/rag_quality.py`；它只读取离线证据，不发送模型请求，不初始化账本，也不自动发布候选。

## 使用

在项目根目录执行 `python scripts/rag_quality.py <dataset.json> <run.json> <新输出目录>`。正式报告增加 `--formal`，严格要求40道开发题、100道正式题及设计规定的分层。输出目录必须全新；已有失败报告不能覆盖。缺失样本或证据结构不一致时拒绝计算；完整输入但质量失败时仍保存报告、退出1。成功的开发/合成数据报告不等于正式准入。

新开发/正式金标尚待冻结。`scripts/test_rag_quality.py:fixture()` 只有两条人工合成测试数据，用于复现工具行为，绝不能当作项目质量结果。

## 输入约定

- 数据集：`schema=rag-quality-v1`、`version`、`sources`、`questions`。来源记录包含id、family、split、version、text、license；问题包含id、family、split、query、kind、allowed_sources、gold、points、refusal_reason。
- `gold` 每项为source_id、start、end、relevance（1–3），偏移按Python Unicode码点，左闭右开；可回答题1–5处证据，无答案题必须说明拒答理由。`points` 是预先冻结的答案要点ID。`allowed_sources` 来自该身份/班级的授权快照，不能根据检索结果反推。
- 运行：dataset_sha256、configuration_sha256、batch_id、split、mode、query_cache、rows。数据SHA使用脚本的canonical JSON `digest()`。正式冻结还须另保留文件SHA、模型/供应商/排名配置及源版本；不能在运行后改标签再生成SHA。
- 每行：question_id、HTTP status（无响应为0）、valid_response、duration_ms、failure_kind、results、answer、review、usage、billing。每个问题必须且只能出现一次；预热另报，不得混入评分行。
- 排名项：source_id、version、start、end、quote；引用必须与授权原文和版本精确一致。错误项使整行证据不合格，不能删除错误项后提升其余结果排名。重复排名项拒绝。
- 回答：text、refused。评阅：answer_sha256、method、reviewer、rationale、point_judgments、refusal_correct、claims_complete、claims。要点评阅含point_id/correct；主张评阅含text/supported/citation_indexes/reason，引用下标从0开始。评阅者须检查全部可核实主张，再确认claims_complete；脚本不能自动证明评阅诚实或语义判断正确。
- 评阅method为rule、codex-reviewed、independent-human或model-only。模型单独评分不计完整质量；Codex评阅明确标为同一负责人，不能冒称独立盲审。原文字节一致只证明引用真实，不证明结论受到支持。
- billing：state为settled/unknown/not_sent，reserved_units和charged_units为整数微元（1元=1,000,000微元）。unknown的charged_units必须为null且保留正数占用；usage未知用null，不能伪造0tokens。真实账本仍是费用权威来源；批次报告只汇总本批，不释放旧unknown。

## 指标口径

Recall@5/MRR@10/nDCG@10仅在可回答且请求及引用有效的题上计，并公开可评分/应评分分母；另报全可回答题失败计0的服务级有效Recall。无答案题的请求失败不能成为正确拒答。

时延p50/p95采用全样本nearest-rank，失败和最大值保留。已确认费用、待确认占用、tokens和缺usage笔数分开报告。报告显示要点正确率、全部主张的证据支持率与被引用主张的引用支持率；不以字节匹配替代语义支持。

同轮比较须同dataset SHA、split和batch_id。成对bootstrap使用固定种子、默认2000次重采样；Recall/MRR仅包含可回答题，耗时包含全体问题。区间只是描述性证据，不直接宣称显著收益；原04E门槛、真实权限和页面验证仍单独执行。

防泄漏校验覆盖家族跨集合、规范化重复问题、三字片段高重合问题和重复来源正文。算法不能识别所有同义改写，仍须按家族标注并审阅题源；检查通过不等于独立盲测。

## 回归入口

`npm run check:semantic-evaluation` 保留原13项离线评测检查和关键词基线，追加22项新评测反例与3项课堂入口HTTP检查；原30秒子检查时限、无外网/只读容器与源文件摘要检查保持。本入口会由既有整站check调用。

真实诊断脚本采用独立once标记，不能重复运行既有目录。诊断前先核对预算、真实配置和查询范围；2个样本只用于定位阶段，不能称正式成功率或p95验收通过。
