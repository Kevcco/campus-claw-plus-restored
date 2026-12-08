## ADDED Requirements

### Requirement: 本地门禁首阶段时限独立记录

统一本地门禁 SHALL 对 `check` 使用 1,500,000 毫秒总时限。`CI` 或 `GITHUB_ACTIONS` 有非空值时，`check` SHALL 使用原有的 900,000 毫秒。所有运行 SHALL 使用现行的 `audit`、`secret-scan` 和 `verify` 时限，保留四阶段顺序和全部子检查。门禁回执 SHALL 记录本轮使用的时限及实际退出状态。

#### Scenario: 本地运行

- **WHEN** 在没有 CI 标记的终端执行统一门禁
- **THEN** `check` 总时限为 25 分钟，回执标记为本地并列出四阶段时限

#### Scenario: CI 运行

- **WHEN** 任一 CI 标记有非空值
- **THEN** `check` 总时限为 15 分钟，其他阶段和原有 CI 工作流保持原约定

#### Scenario: 子项失败或超时

- **WHEN** 任一阶段失败或达到各自时限
- **THEN** 原退出状态继续传播，后续阶段记录为未运行
