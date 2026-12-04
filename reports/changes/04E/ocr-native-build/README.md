# 原生OCR制品候选的可复现构建与实扫

2026-11-18，小张冻结 [native-build.json](../../../../docs/contracts/ocr-v2/native-build.json)，实际离线构建镜像 `sha256:64fa04a29ab922c9a442aa941089ab9cebacd49baa3c220903da98da6f860cae`，退出0。构建上下文只包含67份固定SHA/大小的官方Alpine签名包、7份固定来源/摘要的源码、模型、轮子与许可，以及10份绑定摘要的运行代码；不含密钥、语料或gold。67份APK均用未修改的官方基础镜像信任根实际验签。首个截断musl-dev包验签失败与重新取得完整包的过程保留在忽略原件，未使用allow-untrusted或跳过TLS。

准确构建入口为 `node scripts/prepare-ocr-native-build.mjs` 与 `document-parser/OCRNative.Dockerfile`。Tesseract5.5.4使用固定源码，以单并发、关闭训练/测试/OpenMP/archive/curl编译。制品中的Tesseract可执行文件、PDFium原生库及中英/方向三模型，与先前质量评测镜像逐字SHA相同；运行zlib由1.3.2-r1更新到1.4-r0。完整清单见inventory.json，构建日志和来源摘要见manifest.json/build.txt。

实际以新制品内部代码运行4组私有HTTP测试，31.990秒、退出0；7个成功响应与先前选定引擎原件逐字相同。测试仅挂HTTP测试文件，不以主机代码覆盖镜像内实现。实际导出此镜像，固定扫描器识别40份OS包及pypdfium2 5.15.2，HIGH=0、CRITICAL=0；原始JSON保存在scan-originals.zip，精确扫描结果与DB时间见scan-results.json。扫描使用当前已准备的漏洞库，未删除其他任务缓存或增加豁免。

此镜像仍是显式原生载荷候选，默认入口只执行tesseract，不消费生产OCR配置，不添加默认服务。扫描器覆盖的包不能代替PDFium全部嵌入组件审计；上游SDK精确编译输入/嵌入依赖闭包仍待核对，参见[发布来源核对](../ocr-native-provenance/README.md)。默认仍Target6、28 current、15 active；本记录不证明B阶段、默认真实页面、远端CI或主干验收已完成。
