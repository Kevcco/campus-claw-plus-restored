## Context

`gate-wait-v2.json` 定义既有阶段时限，并供 CI 和历史证据继续引用。`gate.mjs` 将解析出的时限传给 `runSequence`。

## Goals / Non-Goals

本地首阶段运行不超过 25 分钟。保留 CI 总预算、四阶段顺序、各子检查及业务判据。

## Decisions

- 使用单独的本地时限合同。`CI` 或 `GITHUB_ACTIONS` 有非空值时使用既有合同。其他运行使用本地合同覆盖 `check` 一项。
- 在运行日志打印生效时限。新回执附 `profile` 和 `limits_ms`，并继续记录实际状态、退出码及未运行阶段。

## Risks / Trade-offs

完整本地运行最多增加 10 分钟。子检查超时或实际失败仍会在原有边界停止。
