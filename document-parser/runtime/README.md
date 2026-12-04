# 固定OCR公开构建输入

source-runtime-context.zip是109个已校验公开输入的确定性归档，34721725字节，SHA256为f322fe18275a688d2236db52007ee88a23ca95e29ba186a7646bef5ff473f2ce。准确成员/大小/逐项SHA见[单源清单](../../docs/contracts/ocr-v2/runtime-bundle.json)，默认运行采用关系见[运行合同](../../docs/contracts/ocr-runtime-activation.json)。此文件本机加入可审查源树以支持全新工作区准备，不执行提交或远端发布；不依赖开发者忽略目录中的缓存来取得运行输入。

归档只含固定Alpine APK、公开字体签名验证公钥、源码构建PDFium库及构建溯源、官方pypdfium2轮子、Tesseract可执行文件/公开中英与方向模型、12份应用代码及有界Docker安装器。没有私钥、.env、服务令牌、数据库/模型服务配置、用户资料或金标准。轮子保留37份许可/构建版权文件，另保留Tesseract/tessdata许可、官方包身份/许可元数据和源码来源；不是以OS包扫描代替嵌入SDK审计。源码SDK/字体重建入口为scripts/build-ocr-sdk.mjs、scripts/package-ocr-font.mjs及scripts/build-ocr-source-runtime.mjs，准确版本/来源/补丁/载荷摘要见[源码运行快照](../../docs/contracts/ocr-v2/source-runtime.json)和[已有审计证据](../../reports/changes/04E/native-fix-review/README.md)。

`npm run setup:ocr-runtime`在固定Python容器内无网络、非root、只读根文件系统地验证并恢复到独占公开构建目录；只挂此包、两个清单和恢复器四份只读公开输入及输出父目录。宿主不需要安装Python。重复运行只验证已有目录，不覆盖或自动清理；坏包、未知/缺失成员、摘要漂移、路径/符号链接和被改过的缓存均失败。生产解析服务的Docker上下文允许清单不包含本目录，不会把整个输入包放进原A解析镜像。
