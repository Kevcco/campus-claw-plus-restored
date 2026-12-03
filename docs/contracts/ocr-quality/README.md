# OCR v1 独立质量评测冻结

2026-11-18，依据用户要求完成04E及小张统一负责人授权，冻结本评测器；不激活生产OCR。profile.json固定首次盲测前的识别镜像、引擎/语言/参数、资源、评分器及输入文件SHA。原corpus-lock.json和金标准不修改，既有开发结果不混入正式分母。

输入仍为已冻结的50页盲测（20中文/20英文/10旋转）、10页开发负例和100个词段框。执行前重新验证64页/三扫描PDF及许可、来源、SHA、分集隔离；四页开发正例只用于原选型，不参与本次质量分母。识别使用固定Tesseract5.5.4与fast-8741641中英/OSD模型、oem1/psm1/200DPI；仅挂载四个实际运行Python文件和单份不带分集/方向标签的原始图片。无金标准、manifest、bbox、数据库凭据或网络；nonroot/read-only/cap-drop，1CPU/512MiB/32PID/64MiB tmpfs。

## 首次盲测前固定的匹配规则

1. CER仅NFC与Unicode White_Space折叠、去首尾空白；保留大小写、标点、难字。字符级Levenshtein按分组累计错误与金标准码点分母计算micro-CER，公开逐页结果。
2. bbox匹配先对每页规范化金标准与实际全文做全局Levenshtein字符对齐；相同代价固定优先对角（相同/替换）、删除、插入。删除的金标准字符没有实际位置。该对齐不读取任何金标准几何坐标。
3. 金标准词段的字符范围经上述映射到实际持久正文码点；取所有与该实际范围相交的识别词框之并集。不得按最大IoU挑候选、把金标准框送给识别器、只取首次同名文本，或替换引擎输出。无对齐字符/无识别词框明确不命中。
4. 预测框与金标准均在原始编码栅格（方向矫正前）归一化xyxy坐标中计算IoU，>=0.5才命中。页号和宽高必须与实际输入一致。
5. 正式分母必须50页、40清晰/10旋转、100个唯一框、10负例，缺失、重复、零分母或无实际JSON产物均非零失败。负例只将low_quality或真实失败计为需关注，不能因为所有识别稿都needs_review就全算命中。

阈值保持原验收：清晰micro-CER<=5%、旋转<=10%、框命中>=95/100、页号100%、负例>=9/10。失败原件保留，不删样本、不用盲测调识别参数/阈值，也不以重跑中最佳结果替代首次结果。评测失败不得开放“正式质量已通过”状态。

命令：`npm run check:ocr-corpus`、`node scripts/benchmark-ocr-quality.mjs`。实际输出逐份保存到忽略的output/campus-ocr-quality-*，汇总指针output/ocr-quality-latest.json；脱敏结果另入reports/changes/04E/ocr-quality。主干合入与生产部署是另外的验收，不由本评分合同推定完成。

原生安全来源核对：[Tesseract官方5.5.4发布](https://github.com/tesseract-ocr/tesseract/releases/tag/5.5.4)、[官方安全公告](https://github.com/tesseract-ocr/tesseract/security/advisories)、[pypdfium2安全说明](https://github.com/pypdfium2-team/pypdfium2/security)。OS包扫描不代替源码编译Tesseract及PDFium二进制的来源、许可、组件和漏洞核对，该项仍待完整生产制品闭环。
