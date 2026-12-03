# 作业与提交页面实施记录

2026-11-18，`codex/usable-system-2026-11-18`，当前HEAD d005b5e（本地安装原始基线345071b），工作树含先前FPS未提交修改，本轮保留。用户明确说“实施这个提案”，对应 `complete-assignment-frontend`，以2026-11-16统一负责人授权推进；未虚构其他成员批准。实现使用已有02身份、05九current接口和默认Target6部署，G2/G3沿用合同入口及05归档真实主干记录；没有增加HTTP、配置、SQL或批改执行器。

| 操作 | 页面用途 | 角色 |
| --- | --- | --- |
| GET/POST /api/v1/assignments | 本班分页列表、布置 | 师生读，教师写 |
| GET /api/v1/assignments/{id} | 作业要求、版本、截止时间 | 本班师生 |
| GET/POST /api/v1/assignments/{id}/submissions | 20条分页历史、原键提交 | 教师读本班全部，学生读写本人 |
| GET /api/v1/submissions/{id} | 原答案、task_id | 本人/本班教师 |
| GET /api/v1/tasks/{id} | 当前真实任务状态 | 本人/本班教师 |
| POST /api/v1/tasks/{id}/cancel、retry | 当前version显式动作 | 仅本人且合法状态 |

页面：`/app/assignments`、`/app/assignments/new`、`/app/assignments/{id}`、`/app/submissions/{id}`。ID保留字符串；文本转义并保留原始空白；JSON整体64KiB/20000码点校验；截止时间说明本地时区并发送UTC毫秒时间戳。读401只恢复一次，写401恢复后仅提示，不自动重发。写入互斥、429冷却、AbortSignal/身份epoch及页面卸载共同保护旧上下文；未确认的提交只在内存持有原答案/版本/键，切班、退出、离页清理。

| Requirement / Scenario | 本轮验证 |
| --- | --- |
| AFF-01 / AFF-SC-01 | 教师真实201创建、说明转义；学生直访布置页零写请求；非法输入保留。无幂等的教师创建结果不明后锁定并引导列表核对。 |
| AFF-02 / AFF-SC-02、03 | 原答案/19位ID/字段与JSON字节边界；双击只一写、真实写入后丢失响应、手动原键202重放，SQL确认一记录。刷新、历史和保留卷容器重建找回原答案及task。409草稿保留、429冷却、无自动重发。 |
| AFF-03 / AFF-SC-04 | pending真显示待处理；真实旧version409仅刷新，新版本人工取消；隔离05库构造合法failed后真实UI重试至pending、三次耗尽隐藏重试。默认生产不装执行器。 |
| AFF-04 / AFF-SC-05 | 两班四个真实账号：教师、学生、同班第二学生、外班学生；提交/task隐私404、跨班三资源404、教师只读、学生列表仅本人。客户端迟到响应/取消、401恢复和角色守卫另由单元覆盖。 |
| AFF-04 / AFF-SC-06，FEF-SC-01、02 | 32隔离样板截图及33生产路由合成故障图，360/1440/桌面原生200%，长内容与键盘顺序、真实空态、错误重读、取消处理中；任务读失败保留原答案。匿名深链登录恢复、资料/身份入口回归。 |

本轮命令：`openspec validate complete-assignment-frontend --strict`、`npm run typecheck`、`npm run build`、`npm run check:sample-isolation`、`npm run check:frontend-auth`（49项）、`python scripts/verify-assignment-browser.py output/assignment-frontend-fixture`（14项真实浏览器检查）、`node frontend/tests/assignments-browser.mjs --playwright <外置Playwright路径> --chromium <现有Chromium路径>`（65图），均已执行退出0。字段失焦提示、分页视觉及按钮布局补修后的真实浏览器14项已重新通过；最终65张视觉/故障图复验通过；完整gate另记。

真实环境由当前源码复制到严格限定的 `output/assignment-frontend-fixture`，默认Compose、独立网络/MySQL卷/CA、Firefox私有NSS配置，CA/SAN验证开启。只在这套可丢弃数据库构造failed/版本冲突，不将夹具或测试执行器写入生产。原密码与会话不进入报告；浏览器结束撤销该独立安装全部session。当前工作区本机frontend及独立验收frontend均已更新为最终页面源码。

实际失败保留：首次分页解析把Array.map的索引误作为资源ID，3项测试红，修复显式单参回调后48项绿。首次真实浏览器的route.fetch不使用浏览器私有域名解析而悬挂；后改由CA/SAN校验的环回HTTPS转发模拟“已写入、响应丢失”。Python默认严格证书附加要求不接受测试证书缺失AKI，改为标准PROTOCOL_TLS_CLIENT（check_hostname/CERT_REQUIRED保持）通过。首次耗尽夹具epoch未同步attempt，服务端真实503拒绝；修正为合法epoch=attempt后14项全过，未放宽服务端检查。新增canRetry三次上限守卫真实红1→逐字恢复→绿0，见mutation.json及红绿原始输出。npm ci根仓审计0漏洞；首次setup因两个自启预览占用esbuild.exe而EPERM，停止这两个本轮预览后原命令setup退出0/0漏洞。原资料114项合成浏览器与18项默认HTTPS回归已通过，首次外置浏览器版本路径不匹配失败保留；测试通过外置运行器指定本机既有Chromium/Firefox，未放宽旧断言。最终gate/隔离清理原件待补。

机器原件：[真实浏览器](real-browser.json)、[视觉与故障浏览器](visual-browser.json)。同版样板由AI实际查图，沿用用户已定北大红方向；没有声称额外人工视觉批准。远端CI、合并、主干复验、生产发布尚未执行。

最终视觉补记：新增字段失焦错误曾在pointerdown时推移按钮，实际点击断言失败；预留错误空间后恢复。跨标签夹具用多年expires_at导致浏览器32位定时器溢出，校正为真实900秒有效期后原有上下文清理断言通过。一次并发环境下Chromium截图进程关闭失败原件保留（failure.png/日志），最终完整32样板+33生产故障截图及三组原生宽度/缩放全部退出0。原生200%使用CDP截图，避免Playwright全页截图裁切；actualZoom=2及CSS视口/设备像素比均真实断言。

## 最终本机收口

2026-11-18 16:23（Asia/Shanghai），完整 `npm run gate` 退出0：check 345854ms、audit 11059ms、secret-scan 29746ms、verify 518180ms，四段均0、无未运行项。49组前端测试、全部既有Go/合同/OpenSpec/解析器/OCR组件检查与真实SQL/默认HTTPS/5→6备份恢复/五制品扫描、停机及保留卷重建均通过。根仓/前端审计0漏洞，270提交历史及暂存扫描无泄露；额外对未提交差异与新增作业源码/证据的扫描也退出0。

完整运行绑定HEAD `d005b5e89d526842e035394e7bc526d07c1b6a52`、dirty候选指纹 `8da785c07e329faa6194ea09080c93ea94d9686673862086616b402889a35c8e`。本节、最终任务勾选与共享表为运行后的文档收口，未改变运行源码。源码逐文件SHA、根工作区与独立浏览器源码逐字节一致、当前本机HTTPS返回的新作业JS与mysql=up见[source.json](source.json)。

[四段门禁](gate-results.json) · [门禁完整输出](gate-raw.txt) · [实际制品/SQL/恢复原件](service-batches.json) · [独立作业环境清理](cleanup.json) · [受控上限守卫红绿](mutation.json)。独立作业项目/数据库卷/专属网络与旧资料验收环境已清理；用户本机安装及账号、资料保持，最终frontend已更新。

OpenSpec本轮9/9实施及本机验收完成。尚未推送、运行远端CI、合入或做新main复验，也未发布生产；现有运行批次原件中的pending_ge_review是历史登记字段，本轮依2026-11-16统一负责人授权，不冒称其他成员批准或10-B全量/C验收。

清理限制：递归删除 `output/assignment-frontend-fixture/output/local-system` 的命令被工具自动审查拒绝，仅返回blocked by policy，未执行该删除。忽略目录保留；其中所有测试session已在浏览器finally撤销，独立容器、数据库卷和专属网络已实际删除，用户安装未删除。最终报告目录额外Gitleaks扫描退出0、无泄露，见final-evidence-secrets.json。
