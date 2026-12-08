## 1. 实现与回归

- [x] 1.1 接入 25 分钟的本地 `check` 时限，保留 CI 和其他阶段的时限，在日志和回执记录本轮设置。
- [x] 1.2 验证本地与 CI 的时限选择、异常配置拒绝和现有失败传播。OpenSpec 严格校验和 20 项编排回归已通过。

## 2. 本机验证

- [x] 2.1 实际执行四阶段门禁并记录最终退出码；仅在四项均通过后记录整轮通过。

2026-12-08 本地复跑已采用 `check=1500000ms`。`check` 用时 989 秒、`audit` 用时 5.648 秒、`secret-scan` 用时 81.435 秒，三项退出 0。`verify` 在前端镜像系统包清单指纹校验处退出 1，整轮退出 1。准确结果保存在 `output/verification/gate-results.json`，日志为 `output/verification/gate-local-25-windows-20261208.log`。2.1 保持待完成。

同日 16:39（北京时间）续验完成，`gate-complete-env-20261208.log` 四阶段全部退出 0，最终 `gate-results.json` 的 `exitCode=0`、`notRun=[]`。本轮 check 985.593 秒、audit 3.769 秒、secret-scan 83.702 秒、verify 640.459 秒。此前失败日志继续保留。
