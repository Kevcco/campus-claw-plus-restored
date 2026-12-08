# 审核记录 03 · 系统软件包漏洞阻断镜像交付

**证据时间**　2026 年 12 月 2 日。依据该轮门禁失败与重跑回执整理。

## 审核手段

**类别　脚本**

在完整门禁的 `verify` 阶段扫描待交付镜像。记录失败阶段与软件包，再升级受影响的包，重建并扫描实际交付的镜像。

## 审核对象

前端运行镜像中的 BusyBox 和 OpenSSL 系统软件包。该轮记录有 5 条 HIGH 软件包发现，涉及 2 个 CVE。

## 通过判据

实际交付镜像的 HIGH 和 CRITICAL 记录均为 0。任何一项超出阈值，门禁返回非零退出码。通过结果应能对应本轮扫描的制品。

## 实际结果

`gate-v2` 的 `verify` 阶段退出非零。升级 BusyBox 和 OpenSSL 并重建后，`gate-v5` 的四个阶段均通过，7 个交付扫描对象的 HIGH 和 CRITICAL 均为 0。修复前可查的是失败回执和当时的发现说明，扫描明细以留存的修复后制品摘要为准。

## 核验证据

- [软件包更新及门禁原始说明](changes/retire-optional-workspaces-20261202/README.md)
- [失败回执 `gate-v2.json`](changes/retire-optional-workspaces-20261202/gate-v2.json)
- [通过回执 `gate-v5.json`](changes/retire-optional-workspaces-20261202/gate-v5.json)
- [交付镜像扫描摘要 `images.json`](changes/retire-optional-workspaces-20261202/images.json)
