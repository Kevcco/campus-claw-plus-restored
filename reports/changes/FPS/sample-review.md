# FPS 样板核对（2026-11-18）

实施分支 codex/usable-system-2026-11-18。Chrome 通过 Playwright 打开 Vite 的 samples 模式，使用隔离数据。对以下四种视图分别在 360×800、1440×900 实际渲染并保存整页截图，八次 documentElement.scrollWidth 均未超过视口。

| 视图 | 窄屏 | 桌面 |
| --- | --- | --- |
| 登录 | [360](samples/login-teacher-360.png) | [1440](samples/login-teacher-1440.png) |
| 教师工作台 | [360](samples/workspace-teacher-360.png) | [1440](samples/workspace-teacher-1440.png) |
| 学生工作台 | [360](samples/workspace-student-360.png) | [1440](samples/workspace-student-1440.png) |
| 教师资料列表 | [360](samples/list-teacher-360.png) | [1440](samples/list-teacher-1440.png) |

核对 FPS-SC-01/02/03/07：手动登录在三个快捷选择前；窄屏按钮换行；工作台教师可见两类上传，学生只有查看；资料页主导航只有一个“资料”，类型切换在主内容内部。样板不提交真实凭据。原生 200%、断点、真实登录及资料服务仍待接线后实测。

本次 typecheck、build、check:sample-isolation、33 项既有身份/资料客户端测试、单项 OpenSpec strict 均退出 0。根目录 npm run audit 退出 1，当前锁中的 picomatch 依赖链报告 4 项 HIGH，完整发布门禁待验。样板及本机合同待负责人明确确认。
