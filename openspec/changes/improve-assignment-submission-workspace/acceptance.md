# 本机验收

## 2026-11-26 含超链接 DOCX 上传兼容

用户请求 `7b9f78af647862df642fc1a08f72a054` 为作业 3 的上传，返回 400，用时 495.047ms。实际 DOCX 为 71,341 字节，18 个 ZIP 成员、1,080,520 字节解压量、最大压缩比 32.16，CRC 正常、无宏/嵌入对象；10 个标准外部 hyperlink 被旧解析器统一判为 unsupported_content。

现于作业入口生成受限解析副本：保留原 ZIP 的数量/尺寸/压缩比/路径/加密/CRC/宏校验，只移除主文档标准 HTTP/HTTPS/mailto 外部超链接关系。正文、链接显示文字及其他成员逐字节保持，原上传文件不变；不访问任何链接，不执行文档内容。既有资料解析核心和外部关系拒绝用例保持。

固定 Go 工具链离线验证 3 项通过：链接兼容及原件保持、DTD/坏包/压缩比/未知结构拒绝与其他外部关系不被移除、用户原件复现。原件仍在默认解析器失败，副本 ready，提取 27,020 字符，10 处链接显示文字全部在正文中。22 项原作业前端与公共合同通过；类型检查及前后端构建通过，OpenSpec strict 通过。

当前 Docker HTTPS 浏览器使用这份真实原文件验证上传 200、原件下载逐字节一致、刷新后识别文字一致；保留学习助手/技能/MCP 导航。测试只新增并删除自己的临时附件，原草稿集合不变；零作业提交、零付费请求。当前 backend/frontend 为 campus-assignment-docx-v1，八服务健康，未更改数据库或原件。

全文超过既有自动批改 20,000 字符边界，上传页面现明确说明可交原件供教师批阅；人工处理状态不再错误地一律声称识别失败。本轮未扩展模型上下文或自动批改长度，未执行整站门禁。变更本机 14/14。

证据位于 `output/classroom-local/docx-link-fix/`：parser-result.json、go-test.log、browser-result.json、uploaded.png、contracts.log、build.log、frontend-build.log。截图已目视检查。公共回执为本目录 `docx-link-acceptance.json`。

## 2026-11-26 识别、真实批改与反馈全链修复

本轮按用户实际失败继续 apply，当前本机 13/13。下面是最新行为；后续章节保留各历史轮次事实。

实际核对：原提交的 TXT、DOCX、PDF 已有识别文字，两张手机 JPEG 在像素数据后有附加字节，被旧 OCR 准入拒绝；上轮任一文件无文字就将整份提交转人工，丢掉其他可读文件的批改机会。另一个独立错误是当前课堂启动入口只允许个人对话，作业批改直接 503，未调用供应商。教师最新反馈实际只有草稿，未发布；学生读取未发布版本返回 404，旧已发布版本读取正常。

现已完成：作业图片完整解码并以标准 PNG 送识别，原件字节保持；稀疏单行笔迹独立处理，不改冻结 OCR 核心。部分缺失仍送可读正文、学生说明及缺失提示生成模型建议；全部无正文才转人工。课堂改用既有真实 Generation 执行教学用途，继续共享原预算、单次发送与未知占用保护。教师新增“保存并发布给学生”，草稿状态明确；学生当前页面每 10 秒读取已发布反馈，订正草稿不因刷新丢失。

- 两张实际照片现均可产生候选文字。手写照片识别为 `376 = 3.76 m`，仍漏掉原件的 `cm`；不宣称手写全准确，原图及候选均供核对，不作为图像多模态识别已完成的证据。
- 真实联验后免费补验单行中英文模型组合 `eng+chi_sim`：中文标题及数值能读取，手写候选与真实联验输入逐字相同；中文混排单位仍可能误识别，不宣称完整转写。最终 OCR 已重建更新，未再次调用付费模型。
- 当前 Docker HTTPS 五种格式 TXT/DOCX/PDF/PNG/JPG 识别、原件逐字节下载及空白图降级复验通过；测试附件已删，原草稿集合保持。新浏览器输出 `output/classroom-local/chain-formats-browser.log`。
- 独立真实 MySQL 批改/复核、混合附件保留正文、完全无文字零模型、权限、取消、并发、双版本与发布/订正恢复通过；组内 Go 用时 2.571 秒。`chain-grading-mysql.log`。
- 前端及原作业公共合同 22 项通过、前端类型检查及镜像构建通过；学习浏览器原流程和新增保存发布、学生自动读取通过。Linux OCR 12 项通过，包含真实子进程清理、OOM 和新私有端点认证/忙碌/坏输入；Windows 对 Linux-only 两项不作通过声明。网关原 13 项通过，新课堂用途接线反例修复前 503、修复后通过。
- 首次真实批改联验在网关旧用途限制处失败，实际供应商发送和费用为 0；失败原件及 v1 标记保留。修复接线后新 v2 标记只提交一次：真实 DeepSeek 返回建议，任务 4,633ms 完成；教师浏览器发布、学生自动读取及刷新回读均通过。原用户答案、成绩摘要前后相同，独占测试作业及提交已清理。
- 本轮真实供应商结算 1 笔，费用 1,713 微元（0.001713 元）。余额由 charged 97,251 / held 581,632 变为 charged 98,964 / held 581,632 微元；总限额 20 元，可用 19.319404 元。既有 79 unknown 和 1 sent 保持，未释放未知占用。
- 当前 backend/frontend/OCR 为 `campus-assignment-chain-v1`，八服务 healthy；真实供应商镜像未改，仅修正挂载的课堂入口并重启网关。无 SQL 迁移、旧提交自动补跑、真实旧反馈自动发布、暂存、提交或远端操作。本轮为专项验收，未声称重跑整站门禁。

证据：`output/classroom-local/assignment-chain/result.json`（v1 失败保留）、`result-v2.json`、`student-published.png`、`teacher-published.png`，两张最新截图已目视检查。公共回执见同目录 `chain-acceptance.json`。

使用入口仍为 https://localhost:32821/app 。旧提交保留原来的处理结果；重新上传并新提交才使用新识别与批改。未提交的旧失败附件可移除后重传。教师已有草稿点击“发布成绩与反馈”，学生打开对应那一次提交查看。

## 2026-11-26 学生图片答案与作答布局

用户请求编号对应 POST /api/v1/assignments/3/files 返回 400（863.396ms），发生在上传阶段。旧实现将 OCR 失败当成整个上传失败，前端空答案失焦检查又叠加文字长度错误。现先校验真实 PNG/JPEG，合法图片识别失败仍保存原件并明确提示教师批阅；损坏或伪装图片继续拒绝。支持附件 ID 加空文字提交，识别完整时从自己的附件提取答案；未识别附件（含附加文字）不发送模型、不生成自动分数。重复上传回读已保存的识别状态，避免瞬时 OCR 结果与数据库不一致。

学生详情改为紧凑的作业要求、上传工具栏、附件卡片、较短文字框及右侧提交操作；上传错误与作答校验分别展示，刷新后仍可直接提交附件。

- 前端类型检查、22 项作业前端与原公共合同测试通过；Go assignments 单元检查通过。
- 独立 HTTPS/MySQL 附件验收通过：图片 OCR 缺失时原件保留、空文字受理与幂等重放、空无附件拒绝、跨学生访问拒绝、老师下载字节一致。原七份文本文件恢复断言保留，另验图片原件与提交绑定随备份恢复。
- 独立批改/复核验收通过：无文字及有说明的两种未识别附件均完成处理，额外模型调用 0、grade_result 保持 NULL、第 2 版标准仍可供教师批阅。原版本 1 的三个任务、历史成绩、取消和中断场景保持；新版重复上传返回持久状态。最终该组 Go 用时 3.097 秒。
- 真实浏览器合同场景通过：上传错误不触发空文字提示、刷新后保留附件、空文字提交、人工批阅状态；原评分修改、发布、订正及助手流程通过。
- 当前 Docker HTTPS 实测 TXT、DOCX、PDF、PNG、JPG 五种正常识别与逐字节下载，另测空白 PNG 的识别降级、刷新保留和可提交状态。1500px/390px 页面截图目视通过；专属测试附件已移除、用户原草稿集合保持，无新提交和模型调用。
- 当前 backend/frontend 已更新为 campus-answer-image-v1，八服务健康，无数据库迁移或用户评分改动。

证据：output/classroom-local/attachment-storage-check.log、attachment-grade-final.log、attachment-ui-check.log、attachment-live-check.log、answer-image-fix/result.json 及该目录桌面/手机截图。首个并行批改测试因 Docker 默认地址池耗尽未启动；附件测试释放专属网络后顺序复验通过，未删除其他网络或放宽检查。本变更本机 10/10，仅本次专项，不宣称整站门禁重新通过；无暂存、提交或远端操作。

## 2026-11-26 评分标准可修改

按用户反馈补齐“修改评分标准”、已有内容回填、保存修改与取消。修改追加版本，GET 显示当前版本；新提交绑定最新版本，旧提交的批改、教师复核和已发布成绩继续使用旧版本。保存冲突保留草稿并要求重新读取，禁止自动覆盖。此前“保存后不能覆盖”的记录属于旧实现，本版支持追加修改。

实际验证：
- `node scripts/verify-assistant-local.mjs --grade-review` 通过。追加第 2 版后原已发布成绩逐字节不变，旧三个第 1 版任务断言保持；新提交的人工复核与 worker 均读取第 2 版。过时版本、学生、匿名、跨班及非法分值拒绝，版本 0/超过安全整数上限实际拒绝。重复安装通过，两版标准与第 2 版提交绑定随独立备份恢复保持一致。
- 浏览器合同流程验证旧内容回填、冲突草稿保留、重新读取、成功保存、刷新和取消，原成绩发布及学生订正继续通过。
- 当前课堂停止后端后留存私有一致备份，显式执行扩展约束升级；原发布 SQL 和基础 schema 9 保持。前端/后端/admin 为 campus-rubric-edit-v1，八个服务健康。
- 当前真实 HTTPS 页面已验证编辑入口、40/40/20 回填、取消及刷新，桌面与手机无横向溢出；未保存改动到用户标准，用户原两份作业标准均保持。付费模型调用 0 次，无新作业提交。

证据：output/classroom-local/rubric-revisions-mysql.log、rubric-revisions-browser.log、rubric-edit-live-check.log，rubric-readback/result.json、teacher-edit-desktop.png 与 teacher-edit-mobile.png。本变更本机任务 9/9，无暂存/提交/远端操作；不是新一轮整站门禁。

## 2026-11-26 评分标准回读与布局修复

用户反馈保存后重进空表单。原因是原 RubricPanel 仅保留当前页面 saved 状态，没有读取数据库标准；本轮新增同作业创建教师的 GET，返回未设置或已保存明细。原创建、不可覆盖、旧提交不追溯及已发布 SQL 均保持。

当前课堂真实读取用户作业 3，三项为换算结果 40 分、换算过程 40 分、单位表达 20 分，共 100 分；旧作业 2 的 100 分标准也保留。刷新与离开后返回均显示原标准。作业要求、评分/作答及提交记录上下排列，空记录不显示分页，1500px 与 390px 实际页面检查通过。学生标准读取仍拒绝 403。

- 固定容器工具链构建前后端通过；新标签 campus-rubric-readback-v1 已更新当前课堂，未做数据库迁移。
- `node scripts/verify-assistant-local.mjs --assignment-grading` 通过真实 HTTPS/MySQL：新增标准空状态、重复读取、匿名/学生/跨班/不存在/非法查询拒绝；原标准绑定、幂等、取消、中断、批改结果及独立恢复场景继续通过。
- `scripts/verify-learning-browser.py` 通过读取失败重试、保存回读、刷新、离开再返回，以及原评分发布、学生订正与助手流程。前两次浏览器检查分别发现测试登录等待缺失、旧宽泛文本定位歧义，修正测试等待与定位后通过，未放宽业务断言。
- `scripts/check_rubric_readback_browser.py` 在当前可信 HTTPS 仅读用户两份作业，无业务写入，无新提交、模型调用或成绩修改。
- 证据：output/classroom-local/rubric-readback/result.json 及 teacher-0-desktop.png、teacher-0-mobile.png、student-assignment.png；rubric-mysql-check.log、rubric-browser-check.log、rubric-live-check.log。截图已目视复核。

本变更本机任务 8/8，本轮仅修复专项，不代表整站门禁重跑。仍保留工作区既有改动，无暂存/提交/远端操作。

2026-11-25，本变更本机 apply 完成 6/6。用户已选择保留作业原件，同时识别文字辅助批改；技能与 MCP 先说明用途，尚未选择启用项。

## 当前页面

- 普通浏览器访问 https://localhost:32821/app ，刷新后在“作业”打开具体作业。
- 作业要求与提交/评分区分栏，提交信息、答案、任务与复核分区；评分要求、分数和操作对齐，手机单列。
- 学生可上传 TXT、DOCX、PDF、PNG、JPG/JPEG，单个 4 MiB、每次提交最多 6 份。核对识别文字后提交；本班教师可下载已提交原件，图片可预览。
- 助手输入框已隐藏可见的“发消息”，保留辅助技术标签。提交页已去掉 64KiB 和请求编码提示。
- 技能说明与六项可导入候选见 docs/assistant-candidates；未自动修改任何用户的助手技能或工具配置。

## 验证范围与结果

1. Go 全包测试通过（固定工具链 Docker 容器、离线网络）；前后端镜像构建通过。
2. 29 项前端作业/身份及原作业公共合同检查通过。原文本提交路径与两字段机器合同保持，新附件走 file-submissions 扩展入口。
3. `node scripts/verify-assistant-local.mjs` 通过独立 TLS/MySQL 场景：匿名/跨学生/跨班拒绝、教师无法读草稿、同班已提交原件可读、坏格式/超容量/截止拒绝、6 个草稿限额、上传去重、提交幂等、失败事务回滚、已提交原件不可删除。
4. 同一专项独立备份恢复验证 7 份原件及 1 个已绑定提交；原字节、摘要、识别文字和学生/班级/提交归属一致。原会话中断恢复断言继续通过。
5. `python scripts/verify-learning-browser.py` 的既有作业、评分和订正浏览器流程通过（隔离合同夹具）。
6. `python scripts/check_assignment_files_browser.py` 在当前 Docker 可信 HTTPS、真实解析/OCR 服务上通过 TXT/DOCX/PDF/PNG/JPG 五种文件。每份均有识别结果，下载与上传逐字节一致；图片预览通过，测试草稿均由接口删除。教师和学生在 1500×950、390×844 检查通过，无横向溢出，评分分值列对齐。
7. 当前八个服务均 healthy。课堂后端、前端为 campus-assignment-files-v2，admin 为 v1（安装逻辑未再改动）。仅当前课堂显式安装扩展表；基础 schema 9 与已发布 SQL 不变。

本轮付费模型调用 0 次；当前课堂未新增作业提交、未重试旧失败任务，未改变旧成绩。提交/批改集成由隔离环境验证，不将它表述为新的真实模型批改验收。本轮是变更专项，不代表整站门禁重跑。

## 证据

- output/classroom-local/assignment-files/result.json
- output/classroom-local/assignment-files/browser-check.log
- output/classroom-local/assignment-files/contracts-tests.log
- output/classroom-local/assignment-files/go-tests.log
- output/classroom-local/assignment-files/backend-build.log 与 frontend-build.log
- 同目录 student-answer-desktop.png、student-answer-mobile.png、student-upload-image.png、teacher-rubric-desktop.png、teacher-rubric-mobile.png、teacher-submission-desktop.png，已逐张检查。

识别文字须核对；复杂手写、公式和版式不保证准确。无法识别时上传返回错误，不保留为成功附件，需改用清晰文件或补写答案。原文件不会自动作为多模态模型输入，批改使用学生确认后的文字。

无暂存、提交、远端操作；未修改持有人数据库、旧预览及真实预算账本。

## 已选教学能力预配置

2026-11-26，用户选择已落实，变更本机任务为 7/7。当前课堂学生启用 S1/S2/S3＋M1/M2，教师额外 S6；只通过各自已认证的 profile API 保存，不修改其他账号或全站默认值。原技能库条目保留，未选项不配备，个人提示词及年级/进度/薄弱点前后相同。M2 现有长度换算服务发现成功，未接入外部 M3/M4。

`python scripts/configure_classroom_teaching_presets.py --apply-selected` 完成 HTTPS 保存、逐角色互不影响核验、其他班账号不变核验，教师和学生设置页刷新后分别为 6、5 个配备勾选。证据：output/classroom-local/teaching-presets/result.json 及 student-settings.png、teacher-settings.png。第一次浏览器检查停在默认偏好分区；补充切换“技能与工具”后完成回读，已有正确配置不重复改写。真实模型调用 0 次，无容器重建或数据库迁移。

## 2026-11-26 完整边界复验

补齐文本编码、大小/长度/文件名、坏文件、合并模型上下文、原说明保留、权限、发布失败重试与持久恢复。修复 UTF-16 误拒、合法长答案任务失败、长附件补充文字丢失；作业 OCR 与冻结默认入口分离。当前 Docker 浏览器、真实模型混合附件批改和教师发布至学生刷新通过；新增真实模型一次 0.002016 元，旧未知占用及用户数据保持。

本机 **17/18**。check/audit/secret-scan 同轮通过；verify 所有运行场景通过（版本 8 HTTPS 恢复 37.625 秒），最终镜像清理触及 600 秒总限。后续独立清理 9 项成功，不回写总门禁通过。4.4 仍待完整运行门禁在原时限内收口。[边界矩阵与实际回执](../../../reports/changes/assignment-boundaries-20261126/README.md)。

## 2026-11-26 清理超时收口

2026-11-26，作业边界复验及清理收尾本机 **18/18**。gate-v6 四项同轮通过：check 504.898 秒、audit 12.228 秒、secret-scan 125.043 秒、verify 546.099 秒。准确版本 8 HTTPS 恢复 42.899 秒；恢复与独立 SQL 实际重叠 83.683 秒，最多两组及原时限、全部场景保持。9 项自有镜像清理全部完成，cleanup_pending=false。续办新增真实模型调用 0 次、费用及未知占用不变。另发现课堂一天有效期的数据库证书已过期，已单独更换为本机一年证书；账号、数据库及原密钥保留，教师/学生登录与作业页回读通过，八服务健康。

新增调度、失败传播、取消及拥有权清理专项 23/23；恢复旧串行等待的可逆破坏实际失败，恢复后通过。成功日志只在全部清理结束后打印。旧 gate-v5 失败回执保持。

[同轮门禁、重叠时序与清理原件摘要](../../../reports/changes/assignment-boundaries-20261126/cleanup-success.json)。课堂数据库证书更换仅为本机运行配置维护，源码及镜像未再改动。
