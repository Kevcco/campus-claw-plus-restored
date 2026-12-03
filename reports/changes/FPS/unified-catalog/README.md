# 统一资料入口验收

2026-11-18，本地分支 `codex/usable-system-2026-11-18`。用户确认将工作台、资料列表、搜索和教师上传合并。前端复用已登记的资料接口，旧列表和上传链接进入统一页面，现有详情和原件路径仍可使用。验证在本机独立 Docker 项目、MySQL 卷与 Firefox 配置中完成。

| 规约场景 | 验证结果 |
| --- | --- |
| FPS-SC-02、03、07 | 键盘登录并进入教师工作台。一个入口进入含 TXT、PDF 和 Word 的列表。360、767、768、1440 像素宽度无横向滚动，旧列表与上传地址进入统一页面。 [混合列表](unified-list-360.png) |
| FPS-SC-07、08 | 同一上传表单分别收到 201、202、202。校验请求条数与对应写入接口，三份下载原件与输入逐字节一致，无效文件未写入。 [上传页](unified-upload-360.png) |
| FPS-SC-07、09 | 用一个关键词搜到三种格式，打开对应出处后高亮原文。教师切到二班呈现空态，同班学生可以下载，跨班详情拒绝访问，两班学生直访上传页均被拒绝且无写请求。 [搜索结果](unified-search-1440.png) |
| FPS-SC-09、10 | 单侧浏览器请求失败时保留可用记录，重试只请求失败侧。单元测试覆盖两侧同号资料、分页数据量不均、重复条目、查询取消和重试复用原字节及幂等键。将去重键临时改为只用 ID 后用例退出 1，恢复后退出 0。 [部分失败](partial-list-360.png) |

`npm run build`、`npm run check:frontend-auth`（38 项）、`npm run check:spec`（12 项规约）、隔离环境的 `node --experimental-strip-types scripts/verify-local-system.mjs` 和 `python scripts/verify-local-seed-browser.py --fixture-uploads` 均退出 0。浏览器核对记录包含 14 项。 [浏览器记录](browser.json)

原资料页面回归通过。模拟故障浏览器覆盖 6 组宽度及缩放组合，共保存 114 张截图，验证上传结果不明时使用原键、切班后旧下载不触发和旧搜索结果丢弃。`npm run verify:materials-browser` 在默认部署的独立 HTTPS 与 MySQL 环境通过 18 项，含教师重新处理、跨标签会话切换和 2000 字符查询。两套隔离容器和测试卷均已清理。当前工作区的本机实例已重建前端并通过 HTTPS 健康检查，返回 200 和 `mysql=up`。

`npm run gate` 于 2026-11-18 14:55 完成。`check`、`audit`、`secret-scan`、`verify` 四项均退出 0。根仓和前端审计各报告 0 个漏洞。容器验证覆盖镜像扫描、默认 HTTPS、MySQL 断开与恢复、保留卷重建、备份回退、持久资料原件及离线解析。机器记录在 `output/verification/gate-results.json` 和 `output/service-batches/results.json`。运行候选工作树指纹为 `4fbbcdce9e4a9e08be926e658d7fc9ecfd89df887cca83d5b21c02d96decc5c9`，验收后更新了文档与 OpenSpec 完成状态。

远端 CI、主干复验和发布待做。 [共享进度表](../../../../docs/project-status.md)
