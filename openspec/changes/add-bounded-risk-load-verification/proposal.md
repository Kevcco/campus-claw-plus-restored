## Why

已有20次并发幂等测试能验证正确性，但不能说明持续负载下的吞吐、尾延迟和内存。持有人要求把压测、越权、事务检查合成一个命令，实际执行，并据实重写课程报告。

## What Changes

- 新增 `npm run verify:risk`，串行执行专项自检、隔离数据库准备、三类风险检查与分档HTTPS负载。
- 增加容器内存/CPU硬限额、开跑容量检查、运行中低内存/超时停止、仅清理本轮资源。
- 保存每档请求数、吞吐、p50/p95/p99、错误、数据一致性与内存采样；失败返回非零，不修改原业务门禁。
- 参考公开课程报告和系统评测的写法，重写两页正文，补方法、数据与范围限制。

## Capabilities

### New Capabilities

无。本次为本机验收工具与报告补充，使用 `skip_specs: true`。

### Modified Capabilities

无。不改变业务API、并发配额、权限、数据库结构或模型调用逻辑。

## Impact

新增 `scripts/verify-risk.mjs`、风险检查策略及测试、Go integration 压测用例和报告；修改 package.json 增加入口。复用已有测试fixture和本机MySQL制品，仅两个临时容器，无新增依赖、模型调用、课堂部署或远端操作。
