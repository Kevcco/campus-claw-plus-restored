# 可选视觉批改与助手看图合同

关联 OpenSpec：`add-visual-grading-and-quality-evaluation`。本合同为课堂可选扩展，不改变默认版本9、原SQL或原37个current接口。

教师的 `GET/PUT /api/v1/assignments/{id}/visual-grading` 读取/保存当前作业版本的批改方式；PUT仅接受 `mode: ocr|vision|auto` 和 `expected_version`，版本冲突409。班级及教师身份来自会话与作业归属，学生403、跨班资源404。返回 `mode/version/available/auto_available`。开启新方式仅影响后续新提交，旧任务保留方式、rubric和答案快照。

教师的 `GET /api/v1/submissions/{id}/visual-report` 返回 `{report:null}` 或已持久化报告；学生不读取模型报告，只读取另行发布的正式反馈。报告按附件ID、原页号、派生SHA和尺寸映射到原件；逐项证据必须引用本次输入页和rubric ID。没有经过验证的坐标时只标页号，不绘制框。

`identity-admin visual-grading-install` 只追加 `assignment_visual_settings/jobs/reports` 和 `assistant_visual_originals` 四张表。业务进程不运行DDL，关闭开关恢复原文字流程；原件、报告、已发布成绩及账本保留。新表、原表和旧会话必须随整库加密备份恢复验证。

助手配置 `visual_mode` 可缺省/`ocr`，或显式 `vision`；新上传图像/PDF原件仍绑定本人当前会话，最多6份、4MiB/份。旧会话只有识别文字时不伪称可以看原图。助手与作业共用授权后的页图及供应商接口，但上下文分别为本人会话与固定作业rubric；聊天结果不产生正式成绩。

私有 `/internal/vision-generations` 接受 `attempt_id/purpose/question/sources/pages`；page严格为`file_id/page/sha256/png_base64`。`purpose`仅grading、personal-tutor及隔离能力探针。页图最多12、单页最多200万像素、原图片仍12MP、总正文32MiB；累计60秒。页级原尺寸及`text_only`分类保留在应用端，后者只有页对象全部为文字才为true。自动路由仅对完整纯文字PDF沿用文字模型，图片及混合页走视觉；默认自动开关必须等质量评估通过。

配置仅在网关私有环境注入：`VISION_ENABLED`、`VISION_API_KEY`、`VISION_BASE_URL`、`VISION_APPROVED_PROFILE_SHA256`。后者绑定镜像内 `vision-profile.json`，与[已核价profile](../assistant-v1/qwen3-vl-plus.profile.json)精确一致，漂移拒绝启动。后端独立开关为`VISUAL_GRADING_ENABLED`及通过评估后才可设置的`VISUAL_GRADING_AUTO_APPROVED`。密钥不进入浏览器、镜像层或日志。

所有付费发送复用项目20元账本；单次Qwen最高预留50480微元，开发/正式/必要探针合计本轮最多5元。发送后断开或退出保持sent/unknown占用且禁止同标记重发；输出失败不会自动重新付费。供应商输出及图片文字不能变更评分标准、权限、工具目录或发起任意URL访问。

测试证据分列：免费解析/授权/进程中断、真实能力、小规模业务链、D4开发20/正式40四路径对照、教师学生浏览器、恢复与原完整gate。某一项通过不能替代其他项。评测失败仍保留手动试用，禁止把失败正式题改成开发题后宣称正式达标。
## VI-04 学生上传图片转录

视觉课堂的PNG/JPEG上传先保存原件，页面自动POST `assignment-files/{id}/transcription`，模型仍为已配置Qwen。GET仅回读；PUT以`version`保存学生文字。一个文件只建立一次持久模型尝试，刷新和重复POST不重发；识别失败可以手动填写或直接提交原件。模型原文与学生修改分别保存，提交后禁止覆盖。模型只转录、不纠错或评分，图片指令视作原文。

新增可选表通过`identity-admin assignment-transcriptions-install`安装；部署前必须备份。默认SQL1–9和既有视觉DDL不改。仅本接口POST累计75秒、代理/浏览器80秒，模型仍60秒；其他时限保持。90秒未终结显示中断，绝不自动重发或释放旧unknown。源码开启视觉的课堂需先安装此表，未开启视觉的默认整站不使用该表。

