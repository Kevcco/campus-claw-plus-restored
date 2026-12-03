# 七服务本机验收

第十五轮门禁后补齐本机证据。5.4 在独立七服务环境复验通过，两类读取返回 200，两类写入返回 503，重启后四条持久告警在 7.652 秒内补偿并去重。OCR 的真实内存耗尽、超时、取消和缺语言包均按约定处理，重建制品的 Linux 配置及每层文件系统摘要与门禁候选一致，已复扫。真实模型调用 0 次。提案 10 为 24/29，仍需上游接线和终审。04E 为 35/40，付费评测保持暂停，集成和终审待办。 [本机复验](local-public-audit-gate/local-acceptance-recheck.json)

从仓库根目录执行。环境为 Windows、Docker Compose、Node 22.19 或以上，以及可导入 `pywintypes` 和 `win32crypt` 的 Python。本机需要已验收的七个镜像归档和已准备的版本 9 测试数据。入口按冻结清单校验这些资料，使用临时项目、独立 HTTPS 证书和模拟模型账本。各目录中的 `results.json` 记录 HTTP 和数据库结果，`run.json` 记录模拟账本和清理结果。

| 要复验的操作 | 命令 |
| --- | --- |
| 在途请求停机排空、重启与旧会话 | `node scripts/run-local-delivery-drill.mjs --lifecycle-only` |
| 停库告警、恢复通知与接收端离线处置 | `node scripts/run-local-delivery-drill.mjs --alert-delivery-only` |
| 停库告警后每日备份、隔离恢复与业务比对 | `node scripts/run-local-delivery-drill.mjs` |
| 公共审计读取告警、写入回滚与重启后补偿 | `node scripts/run-local-delivery-drill.mjs --public-audit-only` |
| 备份恢复后的审计记录、待补偿队列与授权 | `node scripts/run-local-delivery-drill.mjs --public-audit-restore` |
| 身份审计写入故障与恢复 | `node scripts/run-local-delivery-drill.mjs --identity-audit-only` |

## 从全新目录复验

复制并逐文件校验 4,641 个公开源码及资料文件，在用户临时目录离线安装锁定的 Node 依赖，另提供上述已验收的镜像及数据库测试输入。第一次执行在创建测试项目之前因缺少 `output/identity-wiring` 退出 1。修复后，入口会先创建父目录，再独占创建随机项目目录。两次成功演练各自从没有该父目录的状态启动。临时副本已清理。[输入摘要及失败位置](local-clean-20261122/summary.json) · [失败回执](local-clean-20261122/before-fix-run.json)

| 场景 | 实际结果 |
| --- | --- |
| DO-SC-14、18 请求关联与启停 | 全新目录中，教师创建、学生提交、读取任务分别返回 201、202、200，入口与后端日志可按请求标识对应。后端带着真实在途读取停机，1.359 秒退出，重启后保留原会话、跨班拒绝和原提交回执。[进程和 HTTP 结果](local-clean-20261122/after-fix-results.json) |
| DO-SC-15 指标阈值 | 19/20 个样本、5%/10% 错误率、500/501 毫秒、无请求、依赖失败及恢复边界均有固定时间回归，另核对真实入口计数和脱敏。[指标记录](local-metrics-20261122/README.md) |
| DO-SC-16 投递 | 全新目录中实际收到停库告警和恢复通知各一次。接收端缺配置及持续离线时的三次退避重试和人工交接见[故障投递回执](local-alert-delivery-20261122/results.json)。 |
| DO-SC-17 审计故障 | 身份审计失败时退出登录返回 503，数据库会话和凭据一致。普通读取返回 200，故障解除后显式退出产生一条审计记录。公共审计另轮完成了两项读取告警、两项写入回滚、重启后四条补偿及去重。[公共审计验收](local-public-audit-20261122/README.md) · [身份事务实测](local-identity-audit-20261122/README.md) |
| DO-SC-19、20 备份与回滚 | 全新目录中，故障声明时备份距停写点 3.936 秒，独立恢复用时 38.979 秒。148 份资料、1,214 个出处片段、1,000 份向量、权限及任务回执一致。缺失、损坏、过期备份均在启动目标库前拒绝。[本轮恢复](local-clean-20261122/alert-restore-results.json) · [七天保留边界](local-daily-backup-20261122/README.md) · [版本 8 回滚门禁](local-gate-20261122/README.md) |

本轮三个临时项目的模拟模型账本均为零次调用，已核对项目资源清理回执。[启停演练清理](local-clean-20261122/after-fix-run.json) · [告警及恢复演练清理](local-clean-20261122/alert-restore-run.json)

公共审计与加密备份的组合复验已通过。恢复库保留了已落库与待补偿事件，补偿后重复投递仍只有一条记录，原库队列保留原状态。 [验收回执](local-backup-admission-20261122/public-audit-restore-20261123.json)

提案 10 为 24/29。上游服务接线和全业务终验仍开放。[任务清单](../../../../openspec/changes/2026-11-05-delivery-observability/tasks.md) · [B 批次接线](../B/README.md)
