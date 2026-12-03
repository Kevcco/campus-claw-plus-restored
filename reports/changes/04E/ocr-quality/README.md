# OCR首次冻结盲测：未通过

2026-11-18，当前AI辅助真实执行 `node scripts/benchmark-ocr-quality.mjs`，退出1。执行前已冻结docs/contracts/ocr-quality/profile.json，64页输入检查及9组输入/独立评分器测试均0。识别器仅见不带原始文件名/方向/分集的单份字节及四个运行Python文件；没有gold/manifest/bbox/网络或数据库凭据。

| 指标 | 实际 | 原门槛 | 结果 |
| --- | --- | --- | --- |
| 清晰40页micro-CER | 891 / 16140 = 5.5204% | <=5% | 未通过 |
| 中文清晰20页（另列，不改总分母） | 850 / 3985 = 21.3300% | 原验收以清晰组40页计 | 严重质量缺口，不隐去 |
| 英文清晰20页 | 41 / 12155 = 0.3373% | 同上 | 保留分组 |
| 旋转10页micro-CER | 263 / 4054 = 6.4874% | <=10% | 通过 |
| 原始编码栅格IoU>=0.5 | 91 / 100 | >=95 / 100 | 未通过 |
| 页号与原宽高 | 50 / 50 | 100% | 通过 |
| 低质负例提示/失败 | 10 / 10 | >=9 / 10 | 通过 |

完整逐页分母与100框结果在[first-summary.json](first-summary.json)；60份实际stdout/stderr原件在[first-originals.zip](first-originals.zip)，摘要见[first-manifest.json](first-manifest.json)，命令输出[first-run.txt](first-run.txt)。容器使用固定sha256:543c3ae8067ff6d1f3ba32a80a502dc1b2ca13b8a8c6656b1dc4605bf5b8f381、1CPU/512MiB、32PID/64MiB tmpfs、network=none、nonroot/read-only，结束清理通过。

B3.1及B整体保持未完成，不能根据四页开发样本的CER声称正式质量通过。未删样本、改变金标准/阈值、挑选最好一轮或把needs_review统一当负例命中。后续仅可用开发集改进；若修订识别方案，需先记录理由和冻结独立新版盲测，不用v1失败页挑模型/调参数。已向用户明确报告失败并询问是否按此流程继续；其他独立的迁移、原件兼容与校对工作继续。
