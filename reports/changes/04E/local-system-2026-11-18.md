# 本地可用资料系统交付

2026-11-18，执行者小张 / AI辅助。开发基线345071b，分支`codex/usable-system-2026-11-18`。关联IDF-SC-18、FEF-SC-01/02/10/16..19、MF-SC-01..12和DI-SC-11..15。此记录属于本机使用交付，不是远端合入或完整OCR验收。

## 解决的问题

之前只有阶段代码和会自动清理的验收环境，用户没有可持续访问的系统。现在显式建立独立本机安装，默认Compose的真实前端、Go、Python解析服务和MySQL连续运行；提供“启动系统.cmd”“打开系统.cmd”“停止系统.cmd”。使用Google Chrome独立配置，正常资料操作仍走已有受保护HTTP接口。

本机地址为`https://campus.test:8443`，只发布127.0.0.1。数据库卷、随机初始化账号、TLS材料和上传原件保留；停止命令不删除卷。DML与离线DDL账号分离，server仍不自动DDL。初始化仅在显式本机启动脚本通过离线admin执行，重复运行不覆盖密码。

## 实际检查

| 手段与判据 | 本轮结果 |
| --- | --- |
| `npm ci`、`npm run setup` | 成功；实际审计发现HIGH，见下节，不把安装成功当审计通过 |
| `npm run build` | 通过，真实26个前端模块构建 |
| `npm run check:frontend-auth` | 原33项全部通过，没有移除或放宽断言 |
| `node --test scripts/local-system.test.mjs` | 3项通过；正常安装可恢复，其他项目/目录/来源及非法端口/版本均拒绝 |
| `node --experimental-strip-types scripts/verify-local-system.mjs` | 真实HTTPS/已有前端认证客户端/Go/Python/MySQL的8组全部通过 |
| 实际主机HTTPS健康、匿名身份拒绝、错误CA/SAN拒绝 | 200/mysql up、401、两类TLS错误拒绝通过；非跳过证书验证 |
| 原完整`npm run check` | 本轮退出0，所有既有子项保留通过 |
| 完整一键gate / 本批远端CI | 未通过/未执行，不挪用345071b旧结果 |

八组真实闭环包含教师登录，TXT上传/关键词/出处/原件SHA，文本PDF与DOCX真实解析/搜索/原件SHA，同班学生读取下载，外班404，教师切班后隔离及退出。固定语料通过公开上传接口写入，并明确命名为示例；没有直接往业务表塞入假ready结果。私有原件和JSON结果在忽略的`output/local-system/acceptance.json`、`health.json`，账号与密钥不写本报告。

## Chrome实际观察

Chrome已安装并成功以原生窗口控制；连接器的`createBrowserTab('chrome')`不可用，随后通过实际Chrome窗口继续，未沿用不受支持的Firefox控制途径。

第一次普通Chrome访问`campus.test`出现ERR_CONNECTION_CLOSED，系统DNS读取为ENOTFOUND。启动入口改为本安装独立Chrome配置，通过进程内域名解析连接127.0.0.1，不修改系统DNS/代理。随后出现NET::ERR_CERT_AUTHORITY_INVALID；用户本人完成该本机地址的首次安全提示。AI之后实际读取到真实首页和完整截图，标题、登录入口、资料使用流程及师生说明均显示。

Chrome窗口仍提示命令行域名解析标记；浏览器显示本机证书未受公共CA信任，不记为生产可信证书。没有使用ignore-certificate-errors/SPKI豁免、没有自动点击安全警告或安装系统根证书。用户实际登录后，AI已在Chrome实测PDF/Word真实列表、正文关键词“跨班资料”检索、Word逻辑块原文和PDF第1页原文高亮，并实际点击下载。下载PDF 15493字节、DOCX 1019字节，分别重算SHA与原件完全相同。随后AI在真实上传页填写标题并通过原生文件选择框选择PDF；工具检测到用户输入后停止AI点击，由用户实际提交，AI回读资料ID3为ready、attempt1、1页。此次属于用户登录/提交与AI页面核验的协同验收，不冒称AI独立自动化完成登录或提交。新分支360/1440矩阵、原生200%、学生浏览器和退出链路本批未复跑。

## 当前安全阻断

本轮安装实际发现根4项、前端5项HIGH，均追溯到picomatch正则拒绝服务问题。[官方公告GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)于2026-11-17更新，影响<=4.0.7，公告当时无修复版本。Registry读取latest为4.0.7，4.0.8不存在；未盲目force降级工具或放宽扫描规则。

本机运行的是默认服务的静态前端制品，Vite/OpenSpec不是公开运行服务，但这不豁免仓库既有HIGH阻断约定。修复或经过明确审定的处理完成前，不合并、不宣称发布完成。

## 剩余边界

OCR公开页面/默认识别接线、语义检索、真实AI批改、作业页面及最终发布未完成。原开发目录的12份待提交文件保留，本批在独立工作区修改。本次实际结果见[结构化核验](local-system-2026-11-18/verification.json)、[完整check输出](local-system-2026-11-18/check.txt)、[独立目录保护红绿](local-system-2026-11-18/scope-guard.json)。受控变异只在隔离副本移除安装目录保护，原3项测试真实红1；原源码未改，恢复原件绿0。不得把本机可使用、脚本通过、远端合入或最终验收混为一项。

## 左侧资料入口合并

用户指出“资料”和“PDF与Word”重复后，删除独立PDF/Word侧栏项，统一使用原contentRoute判定“资料”选中。格式切换仍在资料页内；列表、上传及详情原路径保持。前端构建及原33项客户端检查通过，只重建并更新独立本机frontend；真实HTTPS页面引用本轮新JS，容器资源SHA与本机dist一致，见[本轮记录](local-system-2026-11-18/sidebar.json)。专用Chrome窗口已被用户关闭，本次不声称新的浏览器视觉检查；完整gate未重跑，既有审计阻断保留。
