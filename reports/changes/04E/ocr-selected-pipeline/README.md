# 选定引擎的真实worker链路

2026-11-18，实际执行`node scripts/check-ocr-revisions.mjs sha256:543c3ae8067ff6d1f3ba32a80a502dc1b2ca13b8a8c6656b1dc4605bf5b8f381 --selected`退出0。独占MySQL8.4.13及私有internal网络，非root/只读/1CPU/512MiB无swap/32PIDs/64MiB tmpfs的识别服务仅挂五个冻结核心与边界/测试驱动，不挂gold、盲测或夹具。测试驱动使用现有随机测试令牌，不是生产OCR配置消费者。

13组真实事务回归0；4页扫描PDF由实际私有HTTP/原生OCR重新识别，经Go worker原子持久保存4页443词框，再由教师保存review2、学生检索2条出处，跨班0条；旧来源SHA在校对后保持。真实取消观测busy后断开、子进程已回收且服务可复用，均0。PDF链路12.27秒、取消0.89秒，原始测试输出保留。

另14开发PNG/JPEG经真实Go/私有HTTP重新识别，全部原编码几何核对、两类元数据变体结果逐字不变，超像素/损坏PNG/JPEG三类有界拒绝通过（45.57秒）。主机评分与原14页分母在results.json，不将开发评分替代已冻结的正式盲测。识别容器无gold。

原results.json沿用旧脚本的real_rpc.source_files字段，其中仍列旧核心名称；该字段不是选定核心的实际清单。准确执行脚本、选定五文件和适配边界SHA补充在executed-source.json，engine_mount_files及实际挂载核对以原结果为准；保留原件，不修改历史通过输出。默认模式新增目录来源扫描已限根Go文件，避免真实快照testdata目录被当文件读取。

专属两个容器、临时镜像标签、internal网络与凭据文件均真实清理0。生产Target6/current28/15 active仍未激活OCR；本报告不证明完整native安全、真实默认页面或B阶段/主干验收完成。

后续cgroup OOM分类修复后，实际完整重跑已独立保存到[mixed-after-oom](mixed-after-oom/manifest.json)，不覆盖上述首次原件。13组真实SQL、14开发图片及三条原生链路全部0；新增三页混合PDF由真实RunOCR持久保存为文字层/OCR/文字层，文字层两页无伪造词框且逐字保持，教师修订第二页后学生检索返回review2/page1，跨班0、原始来源不变。混合链路6.31秒、四页扫描12.50秒、取消0.88秒；完整原始JSON/源码清单/日志见该子目录。
