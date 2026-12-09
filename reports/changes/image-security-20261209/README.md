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
