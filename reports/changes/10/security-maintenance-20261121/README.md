# 11月21日资料语义验收的MySQL安全维护

默认真实语义浏览器v1在最新Trivy库的镜像前置阶段失败，libxml2共8 HIGH/0 CRITICAL，应用六制品审计和浏览器运行均未启动，claim-v1不存在，项目模型新增发送0、预算和私有配置/公共源在该轮前后相同。原单次attempt-v1及所有失败保留，不删除标记或自动重跑付费入口。具体发现和原件摘要见initial-failure.json。

先据[Oracle ELSA-2026-98468](https://linux.oracle.com/errata/ELSA-2026-98468.html)核对8个CVE与x86_64 RPM SHA，实际下载775931字节并复算865577…7248。小张冻结mysql-security-maintenance-20261121及mysql-runtime-filesystem-20261121后，才在当前Dockerfile追加该准确RPM。旧20日合同不改，原五RPM与Go/Nginx保持；六个Oracle签名必须全部可信，原120身份只允许libxml2 release这一精确变化，原12配置/全部有效文件/RPM数据库/许可及单层镜像保持，不能删漏洞元数据或放宽HIGH/CRITICAL。

原维护测试先验证准确新增量/源码摘要，再投影回原五RPM源码和旧断言；2组通过。实际固定官方镜像、network=none/read-only/128MiB/1CPU/32PID的RPM检查：有效0、损坏1、空信任库1，原件在output/libxml-maintenance-20261121。新同轮七镜像审计、SQL/HTTPS及完整gate另验，不能据这些前检宣告通过。04E仍33/40，10整体未完成；仅本机，不提交/暂存/远端，不动持有人或旧预览。

后续实扫：MySQL新libxml2候选已0HIGH/CRITICAL、实际120身份摘要/六RPM/单层/原配置通过；backend/admin也0。前端被Alpine libxml2 2.13.9-r2/CVE-2026-86144单条HIGH阻断，其余parser/OCR/gateway扫描未启动，完整七制品不记通过。原件保留output/libxml-maintenance-20261121/frontend-failure。再据Alpine官方v3.24安全库和准确签名APK冻结frontend-libxml-security-20261121，保持Nginx1.30.7/libxslt1.1.43-r4与全部71包，只升级libxml2至2.13.9-r3；离线安装无allow-untrusted。原五RPM及前端原运行声明不改，静态严格增量三组0，实际APK有效0/篡改1/空信任1。新完整七镜像审计待，浏览器和模型仍未发送。

两补丁后的完整独立七镜像审计实际全部0HIGH/CRITICAL，120/71精确身份保护通过、源/预算同；见seven-image-success-manifest.json。其后真实默认浏览器续验也重新审七制品全0才运行，但首次query在原5秒处超时，不能据镜像0声明浏览器/C2/完整gate已完成。
