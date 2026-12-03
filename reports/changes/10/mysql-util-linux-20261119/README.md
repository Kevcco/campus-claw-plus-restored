# MySQL系统库安全维护（2026-11-19，小张）

本地分支`codex/usable-system-2026-11-18`，基准HEAD `d005b5e89d526842e035394e7bc526d07c1b6a52`，工作树含未提交候选。对应IDF-SC-14/17/18及10真实制品漏洞门禁，不代表10全量/C验收或远端集成。

统一gate实际check509178ms、audit8332ms、secret-scan36714ms均0，verify165265ms退出1。新Trivy库检出CVE-2026-13595和CVE-2026-53613，各涉及四个Oracle util-linux库，合计8条HIGH；后续四制品扫描和运行组没有执行。`before/`保留准确源码标识、完整门禁日志、扫描JSON及结果；旧制品扫描0不代替本轮结果。

小张先冻结[准确合同](../../../../docs/contracts/mysql-util-linux-security-20261119.json)，再实施四个官方x86_64 RPM升级至2.37.4-28.0.1.el9_9。四个下载文件SHA逐项匹配[Oracle ELSA-2026-97522](https://linux.oracle.com/errata/ELSA-2026-97522.html)公告，真实签名均由基础镜像原受信密钥8d8b756f验证。无网络安装保留依赖检查，不使用nodeps/force，不移除包元数据，不改MySQL 8.4.13、gosu UID/GID999、entrypoint、TLS、Target6及原SQL。构建与实际容器版本断言已退出0，扫描仍进行中。

真实签名实验见`signature-tests.json`及三份原始输出：原包退出0；仅翻转一字节内容的副本退出1；空受信RPM数据库退出1。未修改安装用原包或仓库忽略规则。本机下载原件位于忽略输出目录，不含运行凭据；临时实验容器均自动删除。

补丁扫描第一次真实退出0，但新增检查错误地把扫描JSON的Version与Release当成一个字段，整体退出1；准确原报告/旧检查器保留在`first-patched-probe/`。改为逐项组合Version-Release并核对Arch，第二次完整制品审计实际退出0：四个准确包均被扫描器识别、HIGH=0/CRITICAL=0、Go1.27.3、MySQL8.4.13、gosu降权和自身标签清理全0，摘要/DB元数据见`patched-results.json`，全扫描原件见`patched-mysql.json`。没有忽略漏洞或移除元数据。公告在报告中保存可见文本，外站跟踪脚本和样式未复制；准确原HTML仅留忽略输出目录，其SHA在`advisory-source.json`登记。

原完整gate重跑：check484928ms/audit9406ms/secret-scan29049ms均0；verify600602ms超时124，完整门禁未通过。五个默认制品和独立解析器本轮扫描均0，真实HTTPS/身份撤销/worker中断恢复、停库503、同卷重建持久化和旧制品/4→5/5→6恢复的已结束输出通过；但HTTP/SQL两组最终报告与批次收尾没有写出，不能拿旧JSON或部分PASS冒充本轮完整运行成功。源码指纹`ee9f3f0e399f601cae6faaca3841d6b41bbe3457cc51e081eb6b10abed07bc38`前后相同。见`gate-timeout-manifest.json`及16份准确原件归档`gate-timeout-originals.zip`。

核对随机项目`campus-wiring-df4c6683fa3b`的创建时间/真实Compose标签/空网络/无挂载已停止容器，及同轮五个审计标签和独占SQL探针目录归属后，12项准确Docker资源/标签清理全部0。失效私有夹具目录保留，未尝试绕过既有递归删除拒绝，未停止无关项目；清理原件在归档`gate/cleanup.json`。本轮工作快照9551574字节，只有三个旧公开SQL摘要精确核对后扫描0，合成密钥仍拒绝1，实际index/规则不改；报告的Oracle公告只保留可见文本及原HTML摘要，未复制外站跟踪脚本。

后续网络故障核对又发现准确SQL探针空网络`campus-idf-0664ccc8d350`，上面的12项清理未覆盖该残留。已核对20:02:33创建时间、准确夹具目录和空internal网络后删除，清理记录作为`gate/sql-network-cleanup.json`第17件追加原归档，原12项结果不改。前后总计13项准确资源/标签，不删除无关网络；见[准备调度恢复](../preparation-schedule-20261119/README.md)。独立补丁审计的三份原始文件另由当时已扫描工作快照逐字恢复在`standalone-patched-originals.zip`，其扫描SHA与实际结果一致；`patched-results.json`对应随后全gate中再次成功的补丁制品审计。

完整运行门禁和远端CI/main新验收仍待。未操作持有人数据库、未调用付费模型；本机配置再次只核对chat/embedding共享CNY20，密钥/独立base URL不变，这不代表供应商账户消费限额已设置。
