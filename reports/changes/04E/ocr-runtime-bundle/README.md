# 原生OCR候选的离线构建验证包

2026-11-19，小张按DI-SC-16/19先逐项核对并冻结[runtime-bundle合同](../../../../docs/contracts/ocr-v2/runtime-bundle.json)，再实现恢复工具。该准备消除候选构建依赖本机旧缓存路径的问题；默认OCR/模型未激活，A/B/C依赖顺序和27/40任务状态保持。

## 输入和使用

当前本机验证包为`output/ocr-runtime-bundle/source-runtime-context.zip`，34719295字节，SHA256 `f17cc0f88e8087a54f35d61883348ea0de9d0dc7a3def00aede45776477fc8c4`；107文件展开49433660字节。仅包含既冻结的52官方包、本地字体包及公钥、准确SDK、33原生/模型载荷、固定wrapper、10识别代码和构建/出处文件；逐项对应当前运行合同。包中没有环境凭据、私钥、测试语料或金标准，基础Python镜像须另正常取得准确摘要。

恢复工具只接受整个包与107个成员的准确大小/SHA，拒绝额外/重复/大小写冲突/穿越/链接/加密成员，验证全部字节后才创建workspace/output内全新目录；已有目录拒绝覆盖。磁盘写入失败保留本轮新目录诊断，不递归删除旧私有夹具。

```text
python scripts/ocr-sdk-build/restore_runtime_bundle.py --archive output/ocr-runtime-bundle/source-runtime-context.zip --directory output/ocr-runtime-bundle/operator-copy
docker build --no-cache --network none -t campus-ocr-bundle:local output/ocr-runtime-bundle/operator-copy
```

此ZIP被Git忽略，尚未远端发布；移交须随冻结合同与恢复脚本一起提供。它是本机构建验证制品，正式远端分发及许可/发布收口另验。报告中的originals.zip只保存测试原件，不携带34.7MB输入包。

## 实际验证

以下为首次3a4cf7…a2f1包（34718997字节）的历史验证；该包仍留output/ocr-runtime-bundle/history目录。停机修复后新版的真实恢复、无缓存构建、67dca529…制品探针和原红绿另见[停机修复原件](../parser-shutdown/README.md)，不混用两个制品的结果。

- 本机及固定Python3.14容器的10项合成恢复守卫全0；从忽略副本删除整体SHA条件后，“只改ZIP注释”关键用例红1，原源码不变后恢复10绿0。
- 真实包107文件全部恢复，变异真实大包实际CLI拒绝1、目标未创建，拥有者坏包随后删除；恢复目录与交接包作为公开输入本机制品保留。
- 从`isolated-dfaabbba8bc4`新目录禁用构建缓存，Docker正常离线安装/签名和镜像内安装探针通过，没有读取旧output缓存或挂载旧运行目录。
- 新实际镜像ID `sha256:0d759ad47efc69b834d24a9aedd6ccb7122544db3febd8ba33dcafc658aa572f`；另以UID65532、无网络/宿主挂载、只读根、1CPU/512MiB无swap、32PID和64MiB临时空间执行镜像内探针0：SDK159.0.8149.0/准确f81c646c…库、FreeType2.15.0动态ABI、wrapper5.15.2、10代码/33载荷全部一致，退出0、无OOM，自有容器和临时镜像标签清理成功。
- 恢复目录的可扫描内容17909252字节秘密扫描0；全部二进制另以冻结来源/SHA逐项核对，不把文本扫描当二进制语义审计。
- 原SDK13项、既有source-pipeline23项和新增bundle10项通过；原先已通过的完整门禁属于加入该工具之前的受测来源，本轮新完整门禁仍待。

`originals.zip`和清单保存34份源文件/合同、原红绿、真实恢复/损坏拒绝/无缓存构建/实际SDK与资源原件；逐成员摘要核验0，解包秘密扫描130393字节0。新镜像只是恢复构建证明，不冒称原306e候选的同一镜像，也不借用其OCR质量结果；不作为默认部署、B整体验收、CI或main通过。加入工具后的完整门禁启动验证，期间不并行其他Docker工作。全项目剩余项和真实账号403见共享表。

## 加入工具后的完整门禁结果

本轮于2026-11-19 03:08:48Z真实结束，check552825ms、audit6815ms、secret-scan33632ms均0；verify600431ms超原600秒上限，退出124。运行期间没有并行额外Docker补测，全部原断言与时限保持。来源d005b5e工作树，指纹98708640…前后一致；不能以先前02:18的成功运行替代本轮。

本轮五个生产制品实扫通过；独立解析组件c872d9e91e24的40正例/25负例、8组、最高CER0/单份最长6202ms和新增3格式守卫全部通过，组件扫描/自有清理0。真实SQL的迁移中断、隔离恢复5、原身份/TXT/pending与全部自身清理已终态通过。日志亦输出HTTPS故障恢复、worker中断接管、停库503、同卷重建及persist通过，但超时发生时HTTPS终态报告与批次最终报告尚未写出，故不计完整verify通过；02:18旧wiring JSON未放入本轮证据。

确认进程终态后，按本轮准确项目af5d5d13773c/创建时间/标签与扫描报告核对14项资源：11删除0、3已不存在，自有五个审计标签清理成功；未删除主机历史私有夹具或停止无关项目。正常git fetch于03:10:12Z仍退出128、账号暂停403；没有推送、新CI或main验收。

`gate-timeout-originals.zip`及其清单保存22份本轮原件，逐成员SHA核验0、解包秘密扫描1716071字节0。原始34份组件记录保持原历史含义；下一步核对原HTTPS收尾耗时，远端访问恢复后再按正常门禁完成精确集成。27/40清单不变。
