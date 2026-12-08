## Why

完整门禁在前端系统包校验失败。实际 71 个包中，只有 xz-libs 从 5.8.4-r0 更新为 5.8.5-r0，反向恢复该单项后摘要与旧冻结清单完全一致。持有人要求修复并完成完整门禁。

## What Changes

- 固定前端 xz-libs=5.8.5-r0，记录该包的单项变更及源码、清单摘要。
- 校验当前清单后反向核对全部旧清单，覆盖版本回退、缺包、多包及无关变更的拒绝。
- 重跑完整门禁并记录准确结果。

## Capabilities

### New Capabilities

### Modified Capabilities

本次为已有镜像维护及验收工具修复，使用 skip_specs。

## Impact

前端 Dockerfile、清单校验和相关维护回归，沿用原镜像扫描和完整门禁入口。
