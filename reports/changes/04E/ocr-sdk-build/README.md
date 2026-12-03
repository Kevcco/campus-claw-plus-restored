# 04E 原生SDK源码构建与依赖核对

2026-11-19，小张按 DI-SC-16/19 继续完成原生依赖闭包。这里只记录显式组件，默认仍 Target6、28 current、15个空值 active 配置；没有启用生产 OCR、迁移持有人数据库或调用付费模型。工作树基线为 d005b5e，不把这些本机记录当作新 CI 或 main 验收。

## 冻结输入与构建

[SDK合同](../../../../docs/contracts/ocr-v2/sdk-source-build.json)锁定169个公开输入：158份已实际通过官方原信任根安装的APK，七份准确提交源码包，以及准确PyPI构建sdist、GN完整wheel、Chromium shim脚本和FreeType2.15.0发行源码。先全部核对大小/SHA再复制白名单上下文，不读取用户配置。签名与下载准备原件见[前序记录](../ocr-sdk-source-preparation/README.md)。

实际编译为非root65532、network=none、1CPU/1GiB且无swap、64PIDs、单编译作业，30分钟原上限不变，无主机凭据挂载。上游构建脚本只替换准确离线checkout与版本发现；两处逐字SHA限定的GN修补分别移除系统JPEG模式下的错误内置头目标，以及使ICC使用系统LCMS选择目标。五个冻结OCR核心、语料、评分器及质量阈值不改。

| 运行标识后缀 | 实际结果 | 当前结论 |
| --- | --- | --- |
| ce0ec1de7a87 | 8663ms、退出1；GN工具缺wheel私有运行库 | 失败保留，之后保留工具原RPATH布局；私有工具库不用于SDK |
| e49028cbd2ab | 9539ms、退出1；错误的内置JPEG头目标 | 失败保留，限定GN修补 |
| 2b7c539934a4 | 8193ms、退出1；条件变量不在该GN作用域 | 失败保留，固定并校验系统JPEG模式后移除该目标 |
| b724e1fb89e3 | 584步/697851ms、退出0、无OOM，SDK SHA b1dd678564e411d1c2bc8d8a008b59ca55ba4957ca7eeafdafa83e65b0303fe7 | 编译成功，但发现内置LCMS与旧字体依赖，未放行 |
| 2c222c40fef0 | 仅字体/42281ms、退出0、无OOM | 实际FreeType2.15.0，库SHA012aaaf1a2d22e3a1d316db5ef80e93c14ca663e587faf1503001ee1e3e51c11 |
| f1afb4d8592b | 558步/803398ms、退出0、无OOM，SDK SHA37eeea6b3fac9ab8afdeb21ccabefe956f1b57e0a981b0d18ad9a39af253a202 | LCMS/字体修正已编成，但系统OpenJPEG缺三组较新修补，仍未放行 |
| 15bfcd600c4f | 579步/758773ms、退出0、无OOM，SDK SHA f81c646c8bf41e0fda2f85ec16b1c52a48b9ca1eb54af20008659ffdda50ab6a | 准确修补fork及动态依赖检查通过；库5161176字节，归属资源清理0，尚不代替运行镜像/质量验收 |

前两个失败运行没有完整源码文件快照，只有当时源码摘要、日志与真实退出码；后续运行保存了完整构建脚本/合同快照。所有已结束运行的独占容器和标签清理均通过。不能据其中一次编译0宣称整个原生安全验收完成。

## 系统库不能仅凭OS扫描放行

实际取得当前NVD PDFium关键词快照141条，其中2026年29条；准确候选祖先中有28条对应issue记录，31个相关提交的原始元数据/补丁已取得，另一条CVE-2026-9960指向Chromium的FreeType更新。这是有界已知漏洞核对，提交中出现issue编号本身不等于已完成逐项安全结论。

随后按实际APK的aports提交取得LCMS2.19、TIFF4.7.2、OpenJPEG2.5.4-r2配方及SHA512绑定的原始发行源码，逐字核对补丁。LCMS的CubeSize溢出检查已在乘法前，TIFF的JPEG精度检查存在。OpenJPEG的OSV-2025-219真实`git apply --check/apply`均0，补上SOD边界检查；但打完包中声明的回补后，仍缺CVE-2026-87585/93382/118345所对应的记录计数与图像分量检查。这里是源码对照，未冒称已执行漏洞利用。

因此小张在后续实施前修订合同：OpenJPEG只使用准确PDFium源包中已带0047/0050/0051/0052/0053修补的fork，绑定README及三个安全关键源文件的大小/SHA；GN真实图必须包含该实现，最终禁止动态回退系统libopenjp2。其余库仍按系统/固定FreeType2.15.0规则。13组构建守卫通过；隔离去掉输入摘要检查真实红1，原源码不改后13组绿0。旧两版真实依赖图同时作为拒绝回归输入。

## 字体包真实登记与装载

先冻结[本地包合同](../../../../docs/contracts/ocr-v2/font-package.json)，将准确源码编出的字体库制成`freetype-2.15.0-r0`本地签名APK，明确维护者是CampusClawPlus源码构建，不冒称官方Alpine。正确签名验证0、空信任目录拒绝1、内容篡改拒绝1；包内文件root拥有，临时RSA3072私钥未进镜像/日志/报告且已删除。

随后独占镜像用四个准确官方包和这个本地包正常离线安装，没有allow-untrusted/force或修改包数据库。实际数据库版本2.15.0-r0；非root65532进程经公开ABI加载得到2.15.0、库SHA与源码构建一致。测试镜像/容器已清理。这仅证明字体安装组件，不是完整SDK/运行镜像通过。

## 证据与下一项

[manifest.json](manifest.json)逐文件登记三个ZIP的路径/字节/SHA及七个已结束构建。`build-originals.zip`保留真实失败、构建源码快照、编译结果/依赖图、字体签名/安装原件和13组红绿；`source-review-originals.zip`保留上游补丁、包配方/关键源码、准确来源、实际回补对照与公开NVD快照；`security-originals.zip`保留5418966字节独立工作快照扫描、三个公开旧SQL摘要精确核对及合成密钥拒绝原件。不包含签名私钥、模型/数据库密钥或SDK二进制；SDK本地原件仍在忽略的`output/ocr-sdk-build/runs/`。

本轮foundation、冻结OCR v2、严格规约13项及全历史/空暂存秘密扫描均0；独立工作快照仅三个实际000003 SQL摘要精确指纹核对后0，随机合成密钥拒绝1，实际index与仓库忽略规则不改。219个公开证据ZIP成员逐项SHA核对并解包秘密扫描0，后续新增原件仍需复核；这些不代替此前超时的完整gate。52个官方运行包的准确摘要和soname闭包已准备，没有缺少provider；随后已单独冻结准确[源码运行候选](../../../../docs/contracts/ocr-v2/source-runtime.json)，实际组装/加载/HTTP/质量与扫描以其独立原件记录，不借SDK编译0提前勾B。B整体、C真实模型检索、远端CI/main与五项提案完整收口继续未完成。
