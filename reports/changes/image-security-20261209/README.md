# PR #10 镜像依赖修复（2026-12-09）

## 原因与范围

PR 原先仅修改 report.md 两行。失败运行 https://github.com/Kevcco/campus-claw-plus-restored/actions/runs/48210454203 中 check、audit、secret-scan 均为 0；verify 在镜像扫描返回 1。漏洞库下载成功，不能把失败记为网络故障。

扫描原件：该运行的 runtime-image-scans-f84dc229403926f09ca5309523fde1b8ec5c916f 制品。MySQL 的 libzstd/zstd 1.5.5-1.el9 命中 CVE-2026-124851；解析器 sqlite-libs 3.53.4-r0 命中 CVE-2026-119373/119374/119379，全部 HIGH。

## 修复与验收标准（DO-SC-13）

- 从 Oracle 官方地址下载 libzstd/zstd 1.5.5-1.el9_9.1，冻结 SHA256 与字节数。镜像仍离线验证 Oracle 签名后安装，签名数由 11 增为 13，逐包检查版本。完整 120 项包身份只允许上述两个 release 变化。合同：docs/contracts/mysql-zstd-security-20261209.json。
- 解析器、模型网关和当前 OCR 运行上下文安装 Alpine 官方 sqlite-libs 3.54.1-r0。冻结 APK 摘要，离线安装保留 APK 信任签名检查、版本断言及全部包元数据。OCR 的原始归档和其他 108 个成员不变，使用新的上下文目录；历史恢复输入不改。合同：docs/contracts/python-sqlite-security-20261209.json。
- 不改 Trivy 严重性、退出码、忽略名单、扫描器、检查时限或 CI 步骤；完整 make gate 和实际镜像扫描必须通过才允许合并。未部署到持有人课堂，不读取或迁移业务数据。

## 自审与专项测试

审查手段：AI 对照两个冻结合同核对 Dockerfile、历史增量投影及镜像身份断言；脚本覆盖正常输入、旧版本回退、签名绕过、缺包、无关源码漂移。命令：

```sh
node --test scripts/toolchain-maintenance.test.mjs scripts/ocr-runtime-context.test.mjs
```

首次 14/15：历史签名计数负例仍寻找 11，新源为 13，替换没有发生，测试正确报 Missing expected exception。已改为针对当前 13 计数破坏，仍断言签名缺失必须失败，没有删除负例。

修正后连同 scripts/audited-ocr-image.test.mjs、scripts/gate.test.mjs 共 31 项通过，退出 0。Windows 无 GNU Make，真实 Make 执行留给 Linux CI；不将该平台局限记为已验证。远端完整 CI、实际合并状态待验，不能称已全量通过。

## 完整 CI 第一轮：进程测试失败，未进入镜像扫描

运行 48214958450（025bd91）在 check 阶段阻断；解析核心、40 份语料、HTTP、健康和子进程取消通过。active 停机场景服务 PID1 在 152ms 正常退出 0、非 OOM，但同容器 docker exec 客户端退出 137。原件摘录见 ci-first-failure.json；audit/secret-scan/verify 未执行。

测试客户端与被停服务共用 PID 命名空间，会在 PID1 退出时被容器运行时终止，不能稳定观察服务已发出的响应。按 DI-SC-14/19 改成独立只读客户端容器，仅共享被测服务的无外网网络命名空间；64MiB、0.25 CPU、16 PID、1MiB 临时空间。无宿主端口或业务卷。服务五场景、4/9秒停机检查、18秒客户端总期限和 503/worker_interrupted 断言不变，另显式检查客户端退出 0 及完整响应；双方均按实际创建资源清理。

新增脚本反例覆盖客户端 137、服务 137、错误响应、清理失败，均必须阻断。`node --test scripts/independent-checks.test.mjs scripts/toolchain-maintenance.test.mjs scripts/ocr-runtime-context.test.mjs` 19 项通过；真实五场景和整轮门禁仍待新的 Linux CI，不将注入测试当实际容器结果。

## 完整 CI 第二轮：停机通过，构建目录引用遗漏阻断

运行 48215885641（493b1d0）实测五种停机场景全部通过；active 为 158ms、503/worker_interrupted，客户端与服务正常退出且清理成功。原件摘录见 ci-second-result.json。

该轮整体仍失败：本次补丁生成了新 OCR 上下文，但遗漏 compose.yaml 和 deploy/service-batches.json 的旧路径引用。补齐后在独立工作树按原摘要逐个核验并展开 109 个归档输入，生成当前 Dockerfile 和模型网关上下文；同一检查还发现网关的旧摘要目录引用，已一并同步。这些引用只改构建输入，不启动课堂服务。

实际执行 `node scripts/check-service-batches.mjs` 退出0（当前7默认服务、8课堂服务及历史证据全部校验）；`node --test scripts/independent-checks.test.mjs scripts/toolchain-maintenance.test.mjs scripts/ocr-runtime-context.test.mjs scripts/audited-ocr-image.test.mjs` 20项通过。完整 Linux CI 待第三轮，仍不称镜像扫描或全量已通过。

## 完整 CI 第三轮及本地补验

运行 48216613168（0dc7fee）在历史合同校验中拒绝新的 compose.yaml 摘要，原 check 阻断，后续三阶段未执行。这是安全补丁与历史投影未同步的遗漏，不是报告正文问题。新增 image-context-bindings-20261209 合同：只允许两个构建路径替换，并对替换前后完整字节摘要核对；Dockerfile 的历史读取只反向还原已冻结的补丁，旧快照与摘要不改。实际运行入口继续读取当前文件。

补验结果：`npm run check:contracts` 64 项通过；`node --test scripts/semantic-lifecycle.test.mjs scripts/toolchain-maintenance.test.mjs` 29 项通过，覆盖当前/历史漂移拒绝。check:gate、check:service-batches、check:identity-wiring、check:frontend-auth、typecheck、build、check:sample-isolation 全部退出0。本机尝试 check:application-regressions 在 SDK 容器测试处因 Docker Desktop 未运行而停止，没有启动 Docker；不冒称本机完整门禁通过。Linux 完整门禁待后续运行。
