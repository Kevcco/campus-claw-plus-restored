# 12 月 8 日主干依赖门禁修复

[主干检查](https://github.com/Kevcco/campus-claw-plus-restored/actions/runs/48031376020)运行于提交 `cdc257dc4f76651c92cef937255b50dea81ac248`。`check` 通过后，根依赖树审计报告 1 项低危、2 项高危，`audit` 退出 1，后续阶段停止。修复遵循[交付与观测规约](../../openspec/changes/2026-11-05-delivery-observability/specs/delivery-observability/spec.md)，使用原有门禁及其判据。

修改根目录 `package.json` 的 OpenSpec 依赖覆盖项，将 `cross-spawn` 从 7.1.0 更新至 7.1.1，并在根锁文件中将 `minimatch` 从 11.0.9 更新至 11.0.11。历史审核读取清单时先验证当前文件的完整 SHA-256，再还原这一次版本替换，以原记录中的 SHA-256 验证历史字节。实际安装、审计及业务命令直接读取当前清单。

在独立工作目录运行：

```powershell
npm.cmd ci
node --test scripts/semantic-formal-preparation.test.mjs scripts/semantic-lifecycle.test.mjs
npm.cmd run audit
```

27 条历史回归用例通过，包含回退依赖版本及改动其他脚本命令的拒绝用例。原审计入口在固定的 Node 22.23.4 容器内验证输入摘要，根目录及前端的审计均报告 0 个漏洞，退出码为 0。此处记录本地专项结果，PR 全部门禁以其提交对应的 Actions 记录为准。
