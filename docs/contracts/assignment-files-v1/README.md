# 作业原文件扩展 v1（本机课堂）

仅在显式安装课堂扩展表并启用个人助手的运行入口提供。原公开文本提交接口、schema 9 和已发布 SQL 不变。离线 assistant-install 新增安装 assignment_files 扩展表，已有记录不改写。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET / POST | /api/v1/assignments/{id}/files | 本人草稿列表 / 上传答案原件 |
| POST | /api/v1/assignments/{id}/file-submissions | 原件与文本答案原子提交 |
| GET | /api/v1/submissions/{id}/files | 已提交原件列表 |
| GET | /api/v1/assignment-files/{id} | 鉴权读取原件 |
| POST | /api/v1/assignment-files/{id}/remove | 删除本人未提交原件 |

所有响应 no-store，使用原 Bearer 会话、班级与角色检查。写入校验 Origin；MySQL 事务重新核验用户、会话与当前成员资格。跨学生与跨班读取返回 404，匿名 401，角色不允许 403。

上传 JSON：name、data（严格 Base64）、assignment_version。支持 UTF-8 TXT、DOCX、PDF、PNG、JPG/JPEG，单文件最多 4 MiB，请求最多 6 MiB。解析/OCR 使用现有服务，失败返回错误、不保存成功附件。单人单作业最多 6 个未提交文件，可主动删除；同名同内容同版本的未提交上传重试复用原文件。上传与识别请求限时 50 秒，响应写入 51 秒，其余原时限不改。

文件响应：id（32 位小写十六进制）、name、media_type、size_bytes、sha256、text。仅单原件读取额外返回 data；下载后浏览器核验 SHA256 与字节数。图片通过本地 Blob 预览，文档通过下载保存，不执行上传内容。

文件提交 JSON：answer、assignment_version、file_ids（最多 6 个，不重复）。仍遵循原答案 20000 字、请求 64 KiB、幂等键与截止时间限制。文件 ID 参与摘要；不含文件时原 Go JSON 摘要逐字节保持。文件绑定、提交、任务、outbox 与回执同事务，绑定他人的、其他作业/版本的或已被其他提交绑定的文件返回 404，并回滚整次事务。显式文件提交入口使用学生提交限流（该入口每用户每分钟 12 次），没有自动重试。复用原提交幂等命名空间以防跨入口绕过同键保护。

教师只可读本班已提交附件，不可读学生草稿；提交学生可读本人原件。删除仅限本人未提交文件，已提交原件保持不可变。文件不会放入共享技能、模型配置或公开静态目录。

识别文字需要学生核对，可编辑后用于批改；图片公式、复杂版式和手写字可能不准确，教师应结合原件审阅。上传失败不会自动触发模型调用。学生未提供可读答案时仍需补充文字后提交。
