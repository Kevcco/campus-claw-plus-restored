# 原生PDF依赖的有界补丁核对

2026-11-19，小张继续DI-SC-16/19，核对准确PDFium提交6688c576fd851f4159c6fae39396da50939de110及SDK库f81c646c…50ab6a。此次只补原生依赖静态证据，不修改运行代码、默认服务、Target6、28 current、15空active或20元预算，也没有付费模型调用。

## 方法与实际结果

依据前序NVD快照的29条2026记录，逐一核对31份已留SHA的官方提交补丁和准确源码包。物理diff边界使用行首识别，避免把新增.patch文件内部的diff当作另一源文件；只把当前生产源码的完整修补后hunk或经人工核对的保护逻辑作为依据，不凭提交编号/测试文件单独认定。OpenJPEG旧路径按准确源码包的src布局对应，系统LCMS/TIFF沿用已保存的准确包配方/源码对照。

对后续重构另作逐点核对：字体位图由固定8bpp格式的按行span写入替代旧循环；名称树只在插入路径裁剪Limits；JPEG修补先复制可写缓冲区，并保留短输入检查；表单被动回调用七处AutoRestorer(true)和原入口拒绝条件。V8/XFA与Windows范围同时核对准确GN条件、实际编译参数和真实依赖图；fxjs目标存在只代表stub，不能把目标名直接当成启用JavaScript。[上游构建选项](https://pdfium.googlesource.com/pdfium/+/6688c576fd851f4159c6fae39396da50939de110/README.md)说明了这些可选功能。

最后的字体关联先仅有间接roll证据，本轮取得[官方CVE记录](https://cveawg.mitre.org/api/cve/CVE-2026-9960)及其指向的[公开问题504573260](https://issues.chromium.org/issues/504573260)，明确定位tt_interpolate_deltas的16位有符号轮廓计数器溢出。准确FreeType2.15.0发行源码已使用FT_UInt及读取前的有界for循环；对应0d45c7f1补丁3个完整postimage均存在，关联roll中四个溢出修补共7个postimage也逐字保留。该结论来自问题机制与准确源码的静态比对，未运行漏洞利用。

本轮核对器实际退出0，29项均有明确源码/构建边界处置，详情在originals.zip内assessments.json。这里的完成范围是这份既有快照，不覆盖所有年份、未来漏洞、全部第三方组件或整个SDK安全验收；仍不能据此勾B1.2/B2/B3.2、启用默认OCR或宣布五项提案完成。

## 原件和限制

originals.zip及清单保存84份核对器/结果、63份准确PDFium相关文件、字体源码/补丁、构建参数/依赖图与官方出处摘要等；逐成员SHA复核通过，解包秘密扫描2144528字节0。原始公开HTML和CVE正文保留于本机忽略目录，公开包只记URL/摘要和自写机制结论，因此它不是完整离线重放包。源码/补丁许可和来源沿用前序SDK记录。

本轮实际实现文件未变，完整门禁结果另见[离线构建包报告](../ocr-runtime-bundle/README.md)：前三段0，verify600秒超时124。远端账号仍暂停403，正常集成及精确main复验未完成；整体任务保持27/40。

报告落盘后的foundation及git diff --check均0，暂存区仍为空；没有创建提交或推送。这两个检查不代替上述失败的完整门禁。
