# 2026-11-20本机依赖安全维护

最新原完整gate于2026-11-19T20:23:17.628Z（本机11月20日04:23）全0：check563253/audit4695/secret98276/verify368847ms，4040公开源a1f9739c…前后一致。六个实际同轮制品0HIGH/CRITICAL，原SQL/默认HTTPS/中断/停库/完整重建/备份隔离恢复和清理全部通过；未扩大原门禁时限。89原件ZIP SHA98c4d014…已逐成员核验，见gate-success-manifest.json。后补这条与其他证据不冒称仍是测试源指纹，最终公共源扫描另外完成。

为后续SQL9保存本轮实际已验Schema8源码及mysql/backend/admin/frontend四个审计制品TAR，源ZIP SHA5a19ac32…，四个ID均与本轮gate和实际运行一致，完整TAR/源码仅在本机忽略目录；细节见schema8-retention.json。旧历史留存不删改，不用HEAD旧6或有漏洞的历史Go/Nginx制品冒充当前安全8基线。迁移9/恢复8实际执行仍是C2待办。

小张；仅本机，不提交/访问远端仓库、不升级持有人数据库或既有预览，无项目模型调用，CNY20及charged2788/held65536微元保持。默认仍Target8、35 current、17空active和六制品，完整10 B/C与04E C2/C3仍未完成。

## 真实阻断与修复范围

C1.2本轮原完整gate在2026-11-19T19:36:34Z实际返回1：check561551ms、audit4883ms、secret99714ms均0；verify143907ms因更新后的漏洞库检出MySQL制品24HIGH/0CRITICAL而阻断，后续应用和默认运行套件未执行。4029公开源指纹2c3cf8f3…前后一致。原件在[失败记录](../../04E/semantic-contracts/gate-failed-manifest.json)及gate-failed-originals.zip，未拿18:39旧门禁代通过。

先按[Oracle与Go合同](../../../../docs/contracts/mysql-security-maintenance-20261120.json)冻结，再升级五个准确Oracle RPM及统一Go1.27.4。Oracle官方repomd绑定的updateinfo给出每包SHA，下载字节逐一相符；原MySQL基础镜像信任的8d8b756f签名五包全部OK。util-linux四库为2.37.4-28.0.1.el9_9.1（ELSA-2026-98519），krb5-libs为1.21.1-10.0.1.el9_9.2（ELSA-2026-99715），MySQL仍8.4.13。Go官方[修复说明](https://pkg.go.dev/vuln/GO-2026-6859)与[1.27.4发布记录](https://go.dev/doc/devel/release#go1.27.4)已核对，官方镜像index/amd64 manifest及实际go version保留。

新MySQL实际扫描0HIGH/CRITICAL，gosu识别Go1.27.4、UID/GID999、原12项运行配置/单层、全部120扫描身份保留。预期身份变更在扫描前由旧实际完整清单计算，只允许五RPM版本及一个stdlib版本共六处，当前实际摘要一致；未删除包元数据、许可证、漏洞或扫描目标，未降低严重性门槛。完整有效文件复制逻辑保持，旧逐文件原型证明保留历史原义，不把它冒称新版本逐字节证明。

继续应用镜像扫描时，旧Nginx1.30.6-r1另外检出4CRITICAL/2HIGH，实际阻断。按[Nginx合同](../../../../docs/contracts/nginx-security-20261120.json)冻结官方1.30.7-alpine精确镜像及amd64 manifest，更新统一登记和识别断言；[官方11月18日发布说明](https://nginx.org/2026.html)列明对应修复。原nginx.conf、前端业务、TLS、同源、路由、长Unicode查询缓冲和libxslt补丁保持；旧1.30.6仍在负例中被拒绝。

## 本机实际验证

- 五包真实签名、SHA和正常依赖安装通过；中间字节篡改及空RPM信任库各实际退出1。识别Go版本保护在副本移除后，用例真实红1，原件恢复绿0。只操作明确拥有者标签的临时容器/镜像，清理通过。
- Go1.27.4的完整backend vet/test/build通过；基础配置、13项接线与25+18项批次/证据/调度检查通过，4项新扫描/配置边界检查通过。未改原断言或旧顺序。
- 新MySQL及backend/admin/frontend/document-parser/document-ocr六个制品各自实际扫描均0HIGH/CRITICAL。精确源码、制品ID、原始JSON、数据库元数据和清理在本批原件中；独立扫描不是同一轮默认运行验收。
- 第一次独占扫描缓存的下载在原3分钟期限内超时，保留失败，没有记为0。随后使用前轮已实际更新的共享缓存和原--prepared-db入口成功；没有扩大正式verify/扫描期限或使用旧漏洞库。
- 首次尝试读取官方primary元数据触发32MiB读取上限，停止且不安装。改用同一官方repomd绑定的2.5MiB updateinfo，完整校验SHA并提取两个相关公告。没有放宽解析/模型资源预算。

本轮完整gate及默认真实HTTPS/SQL/恢复已按文首结果通过；最终公共源扫描在后补证据后另执行。本机通过不代表整体交付或远端CI通过。C1.2合同冻结33/40保留，C2实际服务/索引/页面、C3质量/权限/性能及五提案整体继续待办。
