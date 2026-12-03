# FPS 依赖审计修复（2026-11-18）

根仓 OpenSpec 1.13.0 经 fast-glob 和 micromatch 引入 picomatch 2.3.2，前端 Vite 8.3.5 引入 picomatch 4.0.7。两份原审计分别报告 4 项和 5 项 HIGH，同属 [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)。本轮改动构建和规约工具，保留业务合同与门禁阈值。

- 根仓保留 OpenSpec 1.13.0 和原有 strict 规则。npm 仅在该包的 fast-glob 依赖位置解析项目私有的 workspace 适配，版本含 campusclaw 后缀，锁文件解析到 `tooling/openspec-glob`。适配层将两处同步文件匹配调用交给 [glob 14.0.6](https://github.com/isaacs/node-glob)，来源为 npm，BlueOak-1.0.0 许可及校验摘要在上游包和锁文件保留。真实测试覆盖递归发现、排序、忽略隐藏目录、树内链接去重和树外链接拒绝。
- 前端改用 [esbuild 0.28.2](https://esbuild.github.io/)，MIT，npm 供应，继续先运行 TypeScript，再生产散列命名的 JS 和 CSS。普通开发、样板及构建预览保留原命令、环回端口和隔离约束。开发时仍监听文件重建，浏览器刷新后读取新产物。开发工具与样板不进入最终 Nginx 镜像。
- 根仓和前端锁文件中均无 picomatch。两份干净安装及工作区 `npm run audit` 均退出 0，两份审计都报告 0 漏洞。Win32 本机和官方锁定的 Linux Node 22.23.4 / npm 10.9.9 容器都通过严格规约校验（12 项）与文件匹配测试。
- 前端构建与开发、预览、样板三种模式的 Chrome 冒烟通过。独立副本强制把样板带入生产制品时隔离检查退出 1，移除后退出 0。前端真实资料及身份能力继续按 FPS 既有规约验收。
- 首轮门禁的 check、audit、secret-scan 均通过。verify 在读取仍登记在索引中但本地已删除的 `vite.config.ts` 时提前退出。修复后记录删除与新增源码，忽略已列入 Git 忽略文件的本机输入。14 项运行批次验证测试已通过。
- Windows 从两份空目录分别复制相同源码、配置和锁文件，然后各跑一次 `npm ci` 与 `npm run build`。生成的 HTML、JS、CSS、图标四个文件名和 SHA-256 均一致。复现不依赖原工作区已有的 `node_modules` 或 `dist`。
