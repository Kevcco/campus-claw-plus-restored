## Why

本地 `check` 在 15 分钟时退出 124。语义探针和剩余三项分别复跑均通过。持有人确认本地总时限调到 25 分钟，以运行同一套完整门禁。

## What Changes

- 本地 `npm run gate` 和 `make gate` 的 `check` 总时限改为 25 分钟。CI 继续使用 15 分钟。
- 门禁回执记录本轮运行环境和实际采用的阶段时限。保留其他阶段、子检查和业务时限以及原失败传播。

## Capabilities

### New Capabilities

### Modified Capabilities

- `delivery-observability` 增加本地 `check` 总时限及其回执要求。

## Impact

影响门禁阶段时限选择、回执和对应测试。沿用四阶段入口和待执行检查，保留已有回执和 CI 工作流。
