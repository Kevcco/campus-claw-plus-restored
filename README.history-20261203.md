# CampusClawPlus

新电脑安装当前课堂，请看 [安装和使用](INSTALL.md)：`python scripts/campus.py up`。并发、越权和事务统一检查：`python scripts/campus.py check`。这两个入口不依赖持有人的私有配置；下方早期部署步骤保留为历史记录。

当前功能、操作入口与待办以 [当前本机版本](docs/current-version.md) 为准（2026-12-03）。课堂运行在 [本机入口](https://localhost:32821/app)，更新后按 **Ctrl + F5**。下文保留早期预览与部署历史，不再代表当前全部功能；历史环境不默认恢复。

## Windows 本机入口

当前课堂已配置为 Docker Compose 本机部署。项目根目录执行 `docker compose -f output/classroom-local/compose.yaml up -d`，然后在浏览器访问 `https://localhost:32821/app`。也可双击“启动课堂.cmd”启动容器。“打开课堂工作台.cmd”使用系统默认浏览器打开页面，并打开本机登录信息文件。教师与学生使用各自账号登录。

此清单对应本机已配置的课堂，包含本机绝对路径和私有配置，保存在忽略目录。账号见 `output/classroom-local/登录信息.txt`。首次访问需确认 localhost 自签名证书。课堂运行独立于浏览器和测试进程。

已有正在运行的版本 6 或 8 预览可用根目录“打开系统.cmd”在 Google Chrome 中访问。`node scripts/local-system.mjs status` 查看本机预览状态，“停止系统.cmd”停止该预览的容器并保留账号和上传文件。

当前工作树构建数据库版本 9，旧版 Windows 启动器以版本 8 为目标。此工作树下“启动系统.cmd”会在读取到版本不匹配时提前退出，已有账号和资料保留。要查看当前教学功能，请使用隔离课堂演练及已保留的浏览器截图。 [课堂演练与截图](reports/changes/13/local-demo.md)

原本机预览的账号见忽略目录 `output/local-system/` 下的“使用说明与账号.txt”。如果已启用快捷入口，可选择教师、一班学生或二班学生，入口有效期为 30 分钟。预览仅通过本机 HTTPS 提供。独立 Chrome 配置把 `campus.test` 解析到 `127.0.0.1`，证书仍需由使用者确认。

登录后，从工作台点“查看资料”。TXT、PDF 和 Word（`.docx`）在同一张列表，可用同一个搜索框查找原文。教师点“上传资料”后直接选文件。资料详情仍可查看出处和下载原件。

从工作台点“查看作业”：教师可以布置本班作业、填写截止时间并查看学生提交；学生可以阅读要求、提交文本答案，并从作业的提交记录回看原答案和任务状态。任务未执行时如实显示“待处理”，符合条件的本人可以手动取消或重试。提交结果不明时，先核对历史，再用“以原内容确认提交”重放原提交标识；教师布置结果不明时先返回列表核对。详见[作业页面验收](reports/changes/06-assignment/README.md)。

旧预览的版本 6 支持 TXT、文本 PDF 和普通 `.docx`，扫描 PDF 显示待识别。版本 8 增加扫描 PDF、PNG 和 JPEG 的文字识别、校对及发布。学生只读本班资料。AI 批改、成绩发布与学习助手可在隔离课堂演练中查看。 [课堂功能与待验项](reports/changes/13/project-report.md)

此入口是本机开发使用版本；完整检查和最新依赖审计的实际状态见共享进度，不代表正式发布或远端合入。


2026-11-16当前状态：#59/#60/#61已获实际批准正常合入，最新main909eefd；本地PNG/JPEG为后续新候选，不在#61批准范围内。本候选已完成PDF/PNG/JPEG私有OCR、原始词框、租约事务/校对检索和prepared7迁移/恢复实测，14开发图片正例CER1.55%、10负例诊断全中；准确私有OpenAPI已补齐。生产仍Target6/28 current/15空active，持有人未部署；本批最终CI、公开版本API/图片上传/校对页、混合页、native闭包与正式质量验收仍待。

本分支已将MySQL、离线迁移/初始化、身份HTTP服务和同源HTTPS接入默认Compose。身份及真实资料页面已在main合入，提供资料列表、检索、上传、原文及下载；小张已完成独立复验，合入及最终主干复验见[共享进度表](docs/project-status.md)和PR #30实际记录为准。

2026-11-13实际状态：05迁移#38、HTTP#40和worker#41已分别由小陈终审并正常合入；实现验收main d06198d完整CI43362518043成功，22 current、精确目标5。生产不绑定批改执行器/结果适配器，任务真实pending；05主规约及完整归档已随#42获小张批准并正常合入main c0f24f3；精确main完整CI43368065979复验通过，原件已核验。06资料归档#37已合入并复验；10-B全量/C、AI、成绩和作业页面仍未验收。

2026-11-13下一阶段已正式安排[04E资料能力扩展](openspec/changes/2026-11-13-materials-document-intelligence/proposal.md)，全部由小张负责。先实现文本PDF/.docx的真实上传、解析、出处与页面；OCR和语义/混合检索有[明确任务](openspec/changes/2026-11-13-materials-document-intelligence/tasks.md)及[量化验收](openspec/changes/2026-11-13-materials-document-intelligence/acceptance.md)。本候选提交A规约与六个frozen合同，尚未部署或启用新操作；运行仍22 current、Target5、仅原TXT资料功能。PDF不等于OCR，持久受理不等于解析完成；后续教学生成/成绩仍按独立前置推进。

2026-11-14本分支私有接线候选：Target6、两个解析键active（共15）、默认document-parser与持久worker、五镜像验收；#52/#53/#54及本候选仍待真实审查/集成，持有人库未升级。公开仍22 current，六个新Document接口和真实PDF/Word页面尚未接线。较早段落是历史快照，现状见[接线报告](reports/changes/04E/document-runtime-2026-11-14.md)和共享表。

## 当前七服务本机验收范围

数据库目标版本为 9，已登记 37 个现行接口、25 个启用配置键。六个常驻服务为 MySQL、后端、前端、文档解析、OCR 和资料向量网关，`admin` 通过 `tools` 配置单独执行离线迁移和校验。接口、配置和依赖分别见[接口登记](docs/contracts/endpoint-register.json)、[配置登记](docs/contracts/config-register.json)和[服务清单](deploy/service-batches.json)。

前端仅向本机发布 HTTPS。匿名 `GET /health` 在 3 秒内检查 MySQL，成功返回 200，故障返回 503。当前资料支持解析、OCR 和有原文出处的检索，正式语义质量与性能仍待验收。默认作业入口已有持久任务回执。自动批改、成绩发布、学生订正和学习助手已在独立课堂叠加配置中通过 DeepSeek 和 Firefox 联验。 [课堂联验](reports/changes/10/B/classroom-deepseek-live-20261124.json)

七服务的告警、备份恢复和停机复验从仓库根运行，所需本机测试输入、命令和实际耗时见[本机演练入口](reports/changes/10/C/README.md)。

## 小组进度与协作入口

- [10-B 运行批次](reports/changes/10/B/README.md)列出本机七服务的配置、镜像、依赖故障与恢复证据及待接服务。`npm run check:service-batches` 核对当前登记和历史运行摘要，`npm run verify` 执行当前候选的运行验收。

- [共享进度表](docs/project-status.md)记录当前验收和交接。G2、G3已成立，身份和真实登录已在主干复验。01、02归档已分别随[#20](https://github.com/zwh9616/campus-claw-plus/pull/20)、[#21](https://github.com/zwh9616/campus-claw-plus/pull/21)合入，02主干完整检查42779317047成功；见[前端主规约](openspec/specs/frontend-foundation/spec.md)。04规约和机器合同已审定并随#23/#25合入；六个资料后端操作已随#26经小张批准合入main6634e51，主干完整CI42987148688成功。[资料主规约](openspec/specs/materials-retrieval/spec.md)与[04归档](openspec/changes/archive/2026-11-10-materials-retrieval/)已随#28经小张批准正常合入main78af20b，主干完整CI43002888185复验通过，见[归档证据](reports/changes/04/archive-review-2026-11-11.md)。
- 公共合同区分现行接口与规划中的教学操作。`npm run check:contracts` 通过根检查入口执行。[接口登记](docs/contracts/endpoint-register.json)
- [当前前端设计规范](docs/standards/frontend-visual.md)：持有人已选定 A 极简效率，白色内容、浅灰导航、蓝色主操作，统一对齐与师生用语。旧主题仅保留历史证据，后续页面沿用当前规范。
- [协作规范](docs/standards/collaboration.md)：按变更两人接力；每组可提交修改必须同提交更新共享表。
- [06资料阶段原change](openspec/changes/archive/2026-11-11-materials-frontend/proposal.md)已随#27获小葛批准，样板#29经小张确认，真实实现#30和严格414修复#31已合入复验。五项MF需求/十二场景完整同步[主规约](openspec/specs/materials-frontend/spec.md)，本候选仅做资料阶段归档与索引，最终head批准/合入仍待实际门禁；作业页面另等05。[归档核对](reports/changes/06/archive-review-2026-11-12.md)。
- 05规约#31、公共冻结#35、迁移#38、HTTP#40和worker#41均已审定合入；实现验收main d06198d完整CI43362518043通过。九个05操作与持久幂等/租约机制可用，生产无执行器而pending；已有4部署先停写、备份、离线升级5。小陈已准备[主规约](openspec/specs/assignment-tasks/spec.md)、[完整归档](openspec/changes/archive/2026-11-12-assignment-tasks/)及[主干证据/下游交接](reports/changes/05/archive-review-2026-11-13.md)，#42已获小张实际批准并正常合入main c0f24f3，精确主干复验见[实际收口](reports/changes/05/archive-main-2026-11-13.md)。

## 版本 6 身份部署步骤（历史记录）

本节及下一节保存版本 6 的部署与回退步骤。当前版本 9 的本机交付验证使用上面的七服务演练入口。

需要Docker、Node>=22.19及持有人提供的数据库/HTTPS可信证书和本机秘密文件。无默认证书或账号口令；不把测试临时CA安装到系统，不跳过TLS校验。准备细节见[身份部署步骤](deploy/identity/README.md)。

1. 获取受审版本；已有目录先保留未提交修改，不能强制覆盖。本04E候选精确要求数据库版本6，已有版本5须先停止写流量并保存一致备份，再离线升级；旧5拒绝数据库6、新6拒绝5，回退须隔离恢复版本5备份，见[迁移恢复](docs/identity-migrations.md)。
2. 在忽略的output/identity-local准备root-password、initialize.sql、数据库TLS材料、backend.env、admin.env和seed.json。应用DML账号与离线DDL账号分离；秘密不发群、不进Git/镜像/截图。
3. 按部署步骤创建本项目独占internal代理网络，选择未占用静态地址。把根.env.example复制为本机.env（已有文件不要覆盖），填写HTTP_PORT、五个IDENTITY_*及HTTPS_CERT_FILE/HTTPS_KEY_FILE；本候选还须在根本机.env填写固定DOCUMENT_PARSER_URL=http://document-parser:8091和用密码学随机32字节生成的无padding base64url DOCUMENT_PARSER_TOKEN，不输出或提交令牌。MYSQL_*和AUTH_TRUSTED_ORIGIN由对应进程env文件提供；AUTH_TRUSTED_PROXY_CIDRS由Compose从代理IP派生为精确/32，不再在多个地方复制秘密。
4. 按顺序构建、迁移、初始化、启动。以下均从仓库根执行，wrapper只校验键与文件，不打印配置值。

```text
node scripts/identity-compose.mjs .env --profile tools build mysql admin backend frontend document-parser
node scripts/identity-compose.mjs .env up -d --wait --wait-timeout 120 mysql
node scripts/identity-compose.mjs .env run --rm -T admin migrate
node scripts/identity-compose.mjs .env run --rm -T admin check
```

PowerShell经标准输入初始化，口令不作为命令行参数：

```powershell
Get-Content -Raw output/identity-local/seed.json | node scripts/identity-compose.mjs .env run --rm -T admin initialize
node scripts/identity-compose.mjs .env up -d --wait --wait-timeout 90 backend frontend document-parser
```

准备完成后，直接docker compose up --build -d --wait也运行同一默认身份入口。访问配置的HTTPS主机/端口；客户端必须信任证书且SAN匹配。/health应为mysql up；浏览器可从首页进入真实登录，登录后进入最小工作台与账号页。使用持有人本机初始化的真实账号；教师可切换其所属班级，学生不能越权，刷新恢复与退出按02身份客户端处理。

重复初始化不覆盖既有口令；SQL/结构/摘要不一致或dirty时拒绝启动，按[迁移恢复](docs/identity-migrations.md)前向修复，不盲目force、不删库。首次卷的initialize.sql不会在已有卷自动重跑。

## 版本 6 停止、恢复与排错

```text
node scripts/identity-compose.mjs .env down --timeout 15
node scripts/identity-compose.mjs .env up -d --wait --wait-timeout 90
```

正常down保留数据卷；真实账号环境禁止加--volumes。只操作自己的Compose项目。缺配置/CA/私钥/有效迁移须非零失败；数据库停机时真实健康503，恢复后重新Ping。不要分享展开的compose config或完整容器inspect，其中可能含密码。

Docker自动地址池耗尽时不要清理无关项目网络：为本项目data网络选不冲突的显式ipam subnet，写在忽略的本机Compose覆盖文件中，并以-f compose.yaml -f 本机覆盖文件启动。隔离验收器会仅为自己的临时data网络选空闲网段，保留原服务、健康和隔离策略。

## 检查与协作

npm run gate串行执行check、audit、secret-scan、verify；失败阻断。verify在随机独占项目验证默认生产server/Compose、可信HTTPS和MySQL、原启动/配置/日志/停止回归，再执行真实身份/迁移测试。临时测试CA和随机秘密随运行清理；它不证明持有人证书已就绪或浏览器真实联验已完成。

[共享进度](docs/project-status.md)、[协作规范](docs/standards/collaboration.md)、[前端视觉](docs/standards/frontend-visual.md)。01/02登录闭环已验收；04资料后端及归档已合入，归档main复验见集成记录；06资料页面规约见#27，其余教学实现按各自批准与依赖推进。下方第7课分工/历史章节保留历史含义，不反向修改归档证据。

## 开发者检查（同伴启动系统无需执行）
要求Node22.19+（推荐22系列最新补丁）、npm、Docker及Compose v2。Go可用本机1.27.4，或自动使用固定摘要的Go1.27.4容器工具链，无需全局安装。
```powershell
npm ci
npm run setup
npm run gate
```
- gate：串行运行check → audit → secret-scan → verify，失败立即非零退出，后续项标记未运行；超时分别为10/3/5/10分钟，取消同样失败。安装仍须先完成上面的ci/setup，安装失败不得继续。单项npm命令保持可用。
- GNU Make用户可等价执行`make setup`后`make gate`；`make check/audit/secret-scan/verify`薄封装对应npm命令。未安装Make时使用上述npm入口，不能把Make缺失记为通过。CI安装后执行同一`make gate`。
- 同一工作区同时运行gate会拒绝第二次调用；异常中止留下`output/verification/gate.lock`时，先确认旧进程及其子进程已停止，再删除该锁并重跑。不同干净目录的verify使用独立项目、镜像标签及Docker原子分配的环回端口，结束时仅清理自己的资源。
- check：基础配置/规则入口、OpenAPI/Schema及语义反例、前端类型和构建、Go vet/test/build、严格OpenSpec。任何失败非零退出。
- audit：需要Docker，使用工具链已固定的Node22镜像，对根与前端精确包元数据执行原两条npm audit命令，high/critical仍阻断。只读挂载五份包元数据和自有启动器，不挂.env、宿主npmrc或Docker socket；保持官方registry及严格TLS，不改全局Node/代理。运行证据在output/npm-audit/，容器只清理自身；不是Go/容器漏洞扫描的替代品。
- secret-scan：官方Gitleaks8.30.1，首次下载验证SHA256；扫描全部Git历史和暂存内容并全量隐藏原值。当前支持Windows/Linux x64，其他平台可手动使用同版本。
- verify：把原启动/配置/健康/日志/停止回归类别迁移到当前默认身份入口，再运行真实身份/迁移测试。使用随机独占项目、临时配置/CA和Docker分配的环回端口，保留唯一MySQL健康合同；只清理自己的测试容器、网络与数据卷，不影响普通运行项目。
- 镜像验收使用固定版本 Trivy 和官方漏洞库。常规验收优先 GHCR，Google 镜像作临时错误备用源。慢网首次下载可先运行 `npm run prepare:scan-db`，优先官方 ECR，并行准备生产与独立解析器两个缓存，每项沿用15分钟上限；成功后运行 `npm run gate`。五个生产制品共享当前工作区的生产库缓存，独立解析器使用另一工作区缓存，分别以进程锁拒绝并发写入；缓存仅保留公开漏洞数据。所有实际制品仍重新扫描，Trivy 正常检查更新时间和必要更新，没有跳过更新或忽略漏洞；准备失败会停止验收。
- 10 A进度与验收边界见[门禁交接](reports/changes/10/A/README.md)。CI绿色不等于主干保护生效；G3还要求有效保护、受控阻断、小葛终审和main集成复验。
- 输出：控制台；本机机器报告在output/verification/（忽略）；可审查结论和SC映射在[验收记录](docs/lesson-07/verification.md)。
- CI在push/PR自动运行同一套检查。按2026-10-29确认的归档范围，采用C已提供的运行/页面/新会话证据和CI结果；已取消的三项前置见[归档记录](docs/lesson-07/archive-record.md)，未执行结果不冒充通过。

开发前端：
```powershell
npm run dev
```
仅本机5173，端口被占用退出；与Compose前端不能同时占用5173。构建产物frontend/dist/。
有本机Go时：
```powershell
cd backend
$env:HTTP_PORT="18080"
go run ./cmd/server
```
后端不会自动读取根.env。配置失败验收使用编译后二进制的真实退出码，不以go run包装器代替。

## 目录与分工
| 目录/文件 | 内容与责任 |
| --- | --- |
| openspec/specs/project-bootstrap/spec.md | 归档同步后的当前主规约 |
| openspec/changes/archive/2026-10-28-project-bootstrap/ | A原始规约、B评审修订及C最终核对，已在本实现分支归档 |
| docs/standards/ | B的五类工程规范，唯一权威内容 |
| AGENTS.md、.agents/skills/ | B的常驻约束和场景流程 |
| frontend/ | B的最小静态页面、独立package-lock.json |
| backend/cmd/server、internal/ | C范围的Go装配、配置、HTTP、日志和探针 |
| compose.yaml、Dockerfile | C范围的构建部署；工具链固定摘要 |
| scripts/、.github/workflows/ | 本机与CI可复用门禁 |
| docs/lesson-07/ | 实际验证、场景映射与待办 |

本次B/C技术工作由请求人授权在同一账号完成，不冒用另一成员的提交身份或批准。C负责最终复核，已有实际评审与运行证据保留；不要求其余成员追加评审作为本轮归档前置。

## 用户与页面
当前只有/，用于展示项目名和启动阶段；未知前端路径显示404页面并可返回首页。不提供假业务导航和健康面板。
产品、后端、安全、测试、部署规范见[AGENTS.md](AGENTS.md)的强制读取映射。资料/班级/出处术语在产品规范统一。

## 协作、发布与轮换
- feat/YYYY-MM-DD-short-name或docs/...分支，通过PR评审；提交说明关联PB/SC，不直接推main。
- 组长核对main保护、教师访问权限；门禁失败即阻断，不伪造他人批准。
- 本轮按[归档记录](docs/lesson-07/archive-record.md)调整验收范围，由C最终核对并直接在B的PR来源分支归档、同步主规约和严格校验。合并PR及发布标签另行处理，不包含在本次归档中。
- 首版无上一已验收运行标签，回滚演练标待办；未来用上一已验收提交/配置重建，不用git reset覆盖协作者工作。
- 密钥误入历史：持有人立即撤销旧值并轮换、更新环境并验证旧值失效，组长再协调历史清理；删除文件不等于撤销。完整流程见[安全规范](docs/standards/security.md)。

课程依据：[第7课任务清单](https://devops.hello1023.com/课程任务清单-第7课.html)。实际完成状态以[验证证据入口](docs/lesson-07/README.md)为准。

## 06资料页面候选的检查

资料路由：`/app/materials`、`/app/materials/upload`、`/app/materials/{id}`。仅可信教师身份可上传/重新处理，学生只读ready。上传结果不确定时手动点击“确认上传结果”，更换内容须确认新上传；刷新、离开或身份变化会清理内存，请先核对列表。

`npm run check:frontend-auth`包含原认证与资料用例。mock页面：使用外部Playwright1.56.0，运行`node frontend/tests/materials-browser.mjs --playwright ABSOLUTE_PLAYWRIGHT_PATH --origin http://127.0.0.1:5197 --output output/material-browser`。Windows可信真实浏览器：`npm run verify:materials-browser -- --playwright ABSOLUTE_PLAYWRIGHT_PATH`，需已安装相应Firefox/Python与Docker；只在临时NSS配置导入测试CA，不改操作系统信任库。完整原门禁仍为`npm run gate`；浏览器证据单列，不用它代替完整门禁。

05首批#38仅提供000005五表与精确目标5迁移基础；本独立2.2/2.3候选实际接线九个已批准操作并同步22 current，提供作业与原子幂等提交。未绑定生产执行器，受理持久保持pending；worker、成绩和作业页面未完成。真实自测及终审状态以共享表为准，不把SQL available当成任一持有人数据库已升级。
06资料阶段已通过#30/#31主干复验，本PR仅同步[资料前端主规约](openspec/specs/materials-frontend/spec.md)与[原change归档候选](openspec/changes/archive/2026-11-11-materials-frontend/)。归档合入按实际PR记录为准，资料现有运行代码保持已验收main，作业页面另等05。
2026-11-12运行批次更新：#32最终510e882获小葛实际批准，用户明确授权后正常合入main b4b13fd，主干完整CI43194409869通过，10-B第一批B1.3完成；[实际原件](reports/changes/10/B/main-32-integration-2026-11-12.md)。B全量/C及其他未就绪服务仍按原准入待验；06资料归档候选见[清单](reports/changes/06/archive-candidate-2026-11-12.md)。

2026-11-13下一阶段04E全部由小张负责，A优先PDF/Word，B OCR和C向量/混合检索已正式列出[任务](openspec/changes/2026-11-13-materials-document-intelligence/tasks.md)与[验收阈值](openspec/changes/2026-11-13-materials-document-intelligence/acceptance.md)。首批合同#45已获实际批准合入main25484d5并复验通过。本组件开始[离线解析核心](document-parser/README.md)：`npm run check:document-parser`实际测试固定40份文件/25类负例并接入原check，verify保留原完整集成后另扫候选解析镜像。当前仍22 current/Target5/四个默认生产镜像；PDF/Word上传HTTP、持久作业和真实页面、OCR/语义检索均未启用，阶段状态见[共享表](docs/project-status.md)。

04E离线核心#46及收口#47已获审合入。私有[接线/配置/准确迁移合同](openspec/changes/2026-11-13-materials-document-intelligence/integration-contract.md)已随#48获小陈实际批准并正常合入main39018c1，精确main完整CI43557491212及原件核验通过；[实际主干记录](reports/changes/04E/integration-contract-main-2026-11-14.md)。小张可按冻结合同实施RPC/迁移6及真实恢复验收；当前仍Target5/22 current，未启用私有RPC或真实PDF/Word页面。`npm run check:document-storage-contract`是候选SQL合同探针，不替代完整gate、运行迁移6或持久HTTP验收。#49隔离样板最终4acd495已获小陈实际批准并正常合入main670ac0c，精确main完整CI43567519679及原件核验通过；[样板审查/主干原件](reports/changes/04E/chen-document-sample-review-2026-11-14.md)。用户方向确认和真实页面验收仍待。 #51私有HTTP组件最终97d4f08获小陈APPROVED5903073379，完整PR CI43574255975及原件核验通过后正常合入main97f25b9，精确main CI43575033114及原件核验通过；[本次实际审查](reports/changes/04E/chen-parser-rpc-review-2026-11-14.md)。默认仍为离线CLI，新私有服务、两键激活/Go客户端、迁移6/恢复与持久上传仍由小张继续，未启用生产PDF/Word功能。

## PDF 与 Word 资料页面样板（04E）

本轮只提供隔离合成样板，真实PDF/Word页面尚未接线；当前生产TXT资料功能保持。[说明与验收](reports/changes/04E/document-sample-2026-11-13.md)。在仓库根执行：

```text
npm run samples --prefix frontend
```

打开 `http://127.0.0.1:5174/samples.html?page=documents`；通过“上传资料”或资料标题查看上传/详情。添加`role=student`查看学生只读视图，`state=loading|empty|error`查看各态，`long=1`查看长内容边界。列表检索“瞬时变化率”可演示页/逻辑块出处定位；上传只检查所选文件的名称和大小，不读取或发送文件内容。普通dev/生产不开放samples或候选业务路由，不需要提供真实账号/证书/文件。

04E持久队列组件：`internal/documentqueue`提供独立资料作业事务和租约/原子结果机制；`npm run check:document-storage-contract`在独占候选schema实际执行10组MySQL并发、回滚、租约和杀进程恢复测试，并保留原SQL探针。它尚未装配到生产server，Target5/22 current/13 active保持；真实迁移6/恢复、私有服务生产激活、授权上传HTTP和页面仍待完成。[本批实际证据](reports/changes/04E/document-queue-2026-11-14.md)。

04E真实迁移6实施候选：当前分支已逐字嵌入已批准000006并令server/admin精确要求6，旧SQL不改。已有5库须停写、一致备份、离线迁移；默认启动不执行DDL，dirty/摘要/完整结构漂移阻断。实际故障与隔离恢复5正在验证，持有人库未升级；解析服务生产接线和新资料HTTP/页面仍待。上文Target5段保留各批历史状态，当前候选进展以共享表为准。

2026-11-15审查同步：#52私有Go客户端与#53独立持久队列已获小陈实际批准并正常合入；本#54候选同步两个组件并保留原10组真实MySQL门禁。当前分支精确目标为6，默认进程不自动迁移；持有人已有5库仍须按停写/备份/离线迁移交接操作。解析服务/两个配置键尚未生产激活，公开仍22 current；最终候选CI、批准和主干复验以共享表为准。

查看本批页面：按上方本机可信HTTPS/初始化/离线migrate步骤运行五服务后，登录进入“资料”，选择“PDF与Word资料”。教师可上传1字节至10MiB的文本PDF或普通.docx，受理后显示异步状态；ready后师生可检索、打开页码/逻辑块原文和下载原件。扫描PDF显示“待文字识别”，当前不执行OCR；Word逻辑块不冒充排版页码。.doc须先另存为.docx。不会自动批改、生成成绩或调用语义模型。
