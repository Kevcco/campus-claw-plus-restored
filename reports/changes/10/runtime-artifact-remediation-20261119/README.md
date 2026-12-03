# 制品与依赖审计修复（2026-11-19，小张）

当前分支`codex/usable-system-2026-11-18`，HEAD基准`d005b5e89d526842e035394e7bc526d07c1b6a52`，工作树有未提交候选。本批是DO/IDF真实验收维护，不代表10全量/C、OCR默认激活或远端集成。

暖缓存再验`npm run verify`仍在600424ms超时124，源码f97e9bc3d4633b602a8339384dad618cc38705823b8dd584c52da6571fd1aac0前后同；SQL终态已通过，HTTPS在同卷重建阶段未完成收尾。14项准确本轮容器/网络/卷/审计标签清理全0，无关项目不动，旧私有夹具目录未递归删除。该轮MySQL原始JSON未及时固化，被后续定向审计覆盖；仅保留该轮控制台/引用和其余可核对原件，不混入后续JSON冒充同轮扫描，不计完整成功。

宿主Node25 audit多次TLS握手失败；严格TLS官方Windows Node22下载也失败，未安装或改全局设置。既有固定Node22镜像以五份精确公共包元数据运行两条原audit命令均0。最初空配置重复路径、手工无效锁以及临时脚本缺文件失败均保留，未计为漏洞负例通过；之后由npm实际生成的有效lodash4.17.20隔离锁明确报告HIGH并退出1，恢复真实元数据后0。

小张先冻结`docs/contracts/npm-audit-runtime.json`再接canonical入口。实际容器只读、65532、512MiB/1CPU/32PIDs/64MiB tmpfs、cap-drop/no-new-privileges，只挂五份包元数据与自有摘要核验启动器/空配置；不挂.env、宿主npmrc、应用源目录或Docker socket。固定官方registry/严格TLS，不调整依赖、忽略漏洞、执行audit fix或降HIGH阈值；两原命令依序运行，任何非零/超时/取消/输入漂移失败，原audit180秒不增加。canonical正例0→真实有效HIGH夹具阻断1→原元数据恢复0，真实源输入不变和拥有者清理均通过。CI仅增加公开结果JSON留存。

MySQL原型从当时已扫描的准确运行制品重新物化完整有效文件系统。5785个条目逐项比较类型、内容、权限、UID/GID、硬/软链接、非时间xattr均一致，只有Docker生成的`etc/hosts`、`etc/hostname`、`etc/resolv.conf`三项不比较。原12项运行配置精确相同；两份清单聚合SHA均为0cf833bbeec49fcd8bda9af63f2bbef514b8395618e784b6b5431820dfc65ddd。原镜像1149597983字节，原型377657456字节、单文件系统层，导出101703680字节；仍使用原Trivy image模式，实际17997ms扫描零HIGH/CRITICAL，120个包身份与原制品完整相同。故意把MYSQL_VERSION写错的真实Docker负例退出1，原候选不改。

小张先冻结完整文件系统/运行配置/包身份合同，再将生产Dockerfile的原固定来源/签名/哈希/版本步骤保留于runtime阶段，最终向空scratch层复制全部有效文件，不对运行文件作子集选择、不删除RPM元数据。原MySQL8.4.13、gosu1.19源码/Go1.27.3实际UID/GID999、四个准确Oracle补丁和所有许可保持。主候选实际构建、12配置/单层、真实版本/降权/包版本及扫描已0；随后再加120包身份摘要守卫，完整SQL、可信HTTPS与四段gate仍待本轮真实结果。

默认仍28 current/Target6/15空active、五生产制品，持有人数据库未修改，模型服务仍无付费推理。本批不能解除GitHub403或代写新CI/main，也不能代替00独立无历史会话或两份历史提案尚待选择的规约同步/归档。

后续真实完整gate原件在`gate-originals.zip`及`gate-manifest.json`：check536393ms、audit8059ms、secret39507ms均0，verify600820ms超时124。源码f459832ce3dcd0aa3bcdc1a75ce6537d36d1c5d7b8885d0df257ca21926c3756前后相同。本轮新包身份守卫、实际SQL/迁移中断与5→6隔离恢复、可信HTTPS三阶段、SIGKILL租约恢复、停库503和完整同卷重建均通过；两运行程序终态报告和日志已完成。本轮验证器也已完成同轮制品/源码/证据关联校验并打印通过，但最终五个审计标签的串行清理尚未全部返回时被外层门禁中止，最终批次摘要缺失，因此完整gate仍失败。原SQL报告未定义总exit_code字段，不能把该缺失字段当0；此处结论来自真实子进程终态和逐项证据。三个标签已清，另两个本轮准确残留随后清理0，未动无关项目。

小张随后先冻结`docs/contracts/runtime-artifact-cleanup.json`再实施最多两项独立标签并行清理，原current-run选择/五种准确标签/30秒子时限与600秒总时限保持，所有已启动操作必须终止；失败也继续清理其他自身标签。清理前先写exit_code1/cleanup_pending的真实checkpoint，避免中止时无报告；最终成功仍需全部验证和每项清理通过，取消仍非零。37组真实子进程/原门禁守卫全0；忽略副本改成串行导致首项真实IPC重叠测试红1，原源码恢复37组绿0。另实际生成三个自有Node镜像别名清理均0，准确不存在标签实际返回1并按幂等识别，原固定镜像仍可inspect。该修复后的完整gate尚待运行，不能将这些定向结果计为完整验收。

该修复随后实际完整复验，见`cleanup-gate-originals.zip`和`cleanup-gate-manifest.json`：check492203ms/audit7057ms/secret31263ms均0，verify600655ms超时124，源码2a51bac32a28884ab3bc783204d5a41d638a09af3e3673da2fa7004e72c82f1b前后一致。日志中HTTPS主流程/失联/重建、SIGKILL租约和停库503均通过，当前SQL报告也已产出；但wiring自身项目清理未结束，未进入外层新并行标签清理或checkpoint，因此不能以定向清理测试计该修复整体通过。`output/identity-wiring/results.json`仍是上一轮22:25原件，本归档明确排除；当前wiring/批次终态缺失，不补造。保存其余18项本轮原件及准确清理：14项核对中3项已不存在、11项删除全0，旧私有夹具目录保留、无关项目不动。只读观测73容器、Windows可用约0.68GiB、Docker20CPU/约7.62GiB，不能据此确定超时唯一原因。原完整时限和门禁仍保持，10全量未完成。
