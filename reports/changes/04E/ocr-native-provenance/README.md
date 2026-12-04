# PDFium轮子发布来源核对

2026-11-18。官方PyPI JSON所列musllinux x86_64轮子为5193509字节/SHA ef452a7178744196d4ff97029f46b56a13817346fc7ee0473c75643512276b3a，本机实际轮子逐字摘要匹配。实际获取Integrity API provenance，使用固定pypi-attestations0.0.31与全依赖hash锁，在独立忽略环境按官方方式验证repository=pypdfium2-team/pypdfium2，密码学验证退出0；publisher=GitHub/main.yaml/release，证书SAN绑定该项目工作流。原始JSON/公开证书/官方tag源码ZIP与所有摘要在official-originals.zip和verification.json。验证材料是公开签名材料，不是服务密钥。

依据：[PyPI官方验证说明](https://docs.pypi.org/attestations/consuming-attestations/)、[包发布文件](https://pypi.org/project/pypdfium2/5.15.2/)、[上游5.15.2发布](https://github.com/pypdfium2-team/pypdfium2/releases/tag/5.15.2)。验证证明发布来源和轮子完整性，不证明无漏洞。实际SDK标识159.0.8149.0@sourcebuild-native/flags=[]；tag的autorelease记录8138不能直接当此CIBW二进制的源码锁，工作流matrix允许独立pdfium_ver。实际构建run42640517128的公开API显示成功、发布初始head03134b8716ca8791cefedb3ed7e3db12bbe865dd；完整原生输入/构建日志与SBOM仍需补齐。

本批同时读取Tesseract官方20份安全公告，已发布修复均为5.5.3或5.5.4，选用版本5.5.4不落入这些公告的受影响区间；实际原件将另入native审计记录。这不是PDFium嵌入依赖的审计结论。官方公告入口：[Tesseract安全页](https://github.com/tesseract-ocr/tesseract/security/advisories)。

默认五镜像原扫描不覆盖此研究原生组件；不得据本核对关闭B安全或激活默认OCR。后续精确编译包/许可、原生与嵌入依赖清单、实际制品扫描及真实故障恢复继续实施。


后续核对：官方构建脚本pack_sourcebuild对数字版本分支有意写n_commits=0/hash=null；实际SDK空hash本身不是丢包证据。实际候选chromium/8149的commit6688c576fd851f4159c6fae39396da50939de110提交于11月6日，先于11月9日官方构建/轮子发布；已获取该精确候选的DEPS及17份README.pdfium版本/许可登记，见candidate-vendor-inventory.json和candidate-branch-originals.zip。初次误用README.chromium的17个404也保留，按实际目录名改取后17/17成功。以上只锁定候选分支元数据；发布物未提供具体source-commit/完整编译输入的证明，不能把这份候选清单当成已核验的制品嵌入SBOM，B安全项仍待。


实际轮子ELF进一步核对：libpdfium的动态依赖只有musl及轮子自带两份GCC库，不依赖系统libz；ELF存在1.3.2.1-motley字面版本，捆绑库编译标记为Alpine GCC14.2.0。原始ELF字节SHA和ldd见actual-sdk-*。因此不能据系统zlib1.4或OS包扫描0推定SDK内嵌依赖已升级；Chromium候选源码README报告zlib1.3.2/含本地补丁，具体补丁与影响仍待核对，不把字面版本直接当已证实CVE。后续须核对内嵌组件补丁或构建准确来源/系统依赖的SDK候选，未启用默认OCR。
