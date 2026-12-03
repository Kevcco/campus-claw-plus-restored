# PDF SDK准确来源重建准备

2026-11-19，小张。仅准备源构建输入，未编译SDK、未替换现有质量镜像/五个冻结OCR核心、未启用默认OCR。

候选PDFium159.0.8149.0准确提交6688c576fd851f4159c6fae39396da50939de110及DEPS所指build/abseil/fast_float/simdutf/dragonbox/highway共七份官方源码包已获取并逐份SHA绑定。GN2612的官方musllinux轮子按PyPI摘要验证。完整输入、许可、版本及aports来源见manifest.json/packages.json；源码与APK大文件只缓存忽略目录，不放进本证据包。

沿官方基镜像原密钥验证签名索引，真实解析出158个构建依赖。逐个检查签名索引大小、完整gzip CRC和SHA后，在无网络、256MiB/1CPU隔离容器实际安装全部158份准确版本，最终187包清单逐项匹配。未使用allow-untrusted。构建安装器仅增加CHOWN/FOWNER以保留归属，不改变应用容器安全设置。首次拒绝一份被截断的python3-pycache包（4434432/4495572字节），失败及同URL重试均保留；从[Alpine官方清单](https://mirrors.alpinelinux.org/)列出的清华HTTPS镜像取得完整同版本后，再由原官方密钥实际验证通过，不以下载成功代替签名验证。原件在public-originals.zip。

实际取候选源码的1000条祖先日志，找到CVE-2026-121113/121166/121179/130976四个官方修复提交，时间分别为9月30日/9月28日/10月1日/10月16日；修复与候选文件、diff及日志均保留。该结果证明候选源码含修复，不能反推现有发布SDK二进制的完整来源或内嵌依赖已安全。实际旧SDK仍为原SHA aa224cee…，声明flags=[]但导出FPDF_LoadXFA符号；符号存在不能独自证明XFA功能启用或漏洞可达，本轮不据此作影响豁免。

上游修复原文：[JPEG输入](https://pdfium.googlesource.com/pdfium/+/4150fb564e0d83109f33a06385d22bb13cc3cd97)、[V8属性枚举](https://pdfium.googlesource.com/pdfium/+/cce5c5ed801f54cadb5b039d98ed43804994764c)、[表单焦点重入](https://pdfium.googlesource.com/pdfium/+/0a21f66dd0c665dc4d6dbdafc150e93528cb0020)、[XFA绑定析构](https://pdfium.googlesource.com/pdfium/+/c9a34bc1d8b93531cfaa0a0ab3c2c8519d6270bb)。

下一步冻结准确构建过程，以已验签系统依赖重建SDK，记录真实动态/嵌入清单与制品审计，并重跑质量、故障、页面和完整门禁。B安全、默认接线及远端main仍未完成；C阶段和真实收费模型请求未开始。
