# 独立OCR输入与金标准 v2

2026-11-18，依据04E原验收门槛，在v1首次失败后继续仅用开发集选型。先冻结 `docs/contracts/ocr-quality/v2/candidate.json`，再生成本语料并锁定，最后冻结evaluation.json；识别器未访问gold、角度标签或分集路径。v1输入、评分器和首次失败原件保持；v1新运行只称回归，不称新盲测。

本集50页新盲测：20清晰中文、20清晰英文、10旋转（中英各5，90/180/270度4/3/3页），逐页自制正文和100词段框。另复用原10开发负例，图像字节不变，负例只核对低质提示/失败，原文字金标准仍保留在v1。未降低阈值或移除失败样本。

采集条件沿原方案：1654×2339、200dpi，NotoSansSC精确SHA、正文36/38/40像素及400/500/600字重、标题51/700，PNG或JPEG92/无色度抽样。bbox指实际输入方向的原始栅格，Unicode码点半开区间关联正文。字体为SIL-OFL-1.1，许可原文在licenses，字体文件不重复入库；来源为原v1登记的官方Google Fonts固定提交。

两份25页扫描PDF各小于10MiB，仅含图像。独立Poppler已渲染全50页并核验无可提取文字层；输入和PDF SHA见manifest及corpus-lock.json。Pillow13.0.0与ReportLab4.4.9只用于作者环境，生产不安装作者依赖。

`scripts/generate-ocr-v2.py`只写新目录，拒绝覆盖已冻结manifest。质量原件见 `reports/changes/04E/ocr-quality-v2`。本目录是测试输入，不能作为生产OCR/页面接线或主干验收的声明。
