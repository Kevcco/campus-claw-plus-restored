# 旧版本恢复测试输入

这批文件补齐干净检出环境运行既有 schema8 恢复检查所需的公开输入，不是新安装使用的镜像，也不包含课堂数据库、账号或 TLS 私钥。

原始依据仍是 `reports/changes/10/security-maintenance-20261120/schema8-retention.json` 与 `docs/contracts/semantic-https-rollback8-v1.json`。这些合同的摘要、三个实际镜像 ID、可执行文件摘要以及原始源码 ZIP 的摘要均未修改。

- 三个 `*-image.tar.gz`：原始 backend/admin/frontend 镜像 TAR 的无损 gzip 包。恢复时校验压缩包、解压后的字节数和 SHA256；原验证器继续核验 OCI、可执行文件并进行本轮漏洞扫描。
- `source-recipe.json`：原始 ZIP 的文件头、中央目录和 4,039 个成员的字节摘要。3,849 个成员从仓库中已提交的准确 Git blob 读取，190 个旧成员从 `source-differences.zip` 读取。不是重新编译旧制品。
- `public-source-inputs.json` 和三个 inspect JSON：原样保留的公开清单，仍由既有合同校验。

运行 `python -B scripts/prepare-rollback8-inputs.py` 会在原合同指定的忽略目录重建输入，`npm run verify` 也会自动执行。已有文件逐个检查，任何不一致立即拒绝，绝不覆盖；准备过程不启动容器、不联网、不读取本机课堂数据。原有扫描和 HTTPS 恢复检查继续执行，不用历史结果替代本轮实测。

`python -B scripts/test_prepare_rollback8_inputs.py` 验证完整重建与重复执行、已有内容不覆盖、损坏输入拒绝。重建后的源码 ZIP 为 262,518,217 字节，SHA256 为 `5a19ac321c3b058fa391eb9709556340036cfd77df1b3d76993b7866824f6d8b`。

`synthetic-seed8.sql.gz` 是原合同已冻结的合成迁移种子，只有一个密码为不可用标记的测试教师，没有会话；原始SHA256为 `444c6c9e3a89a0be0c8d927a819dd5329d907d633f07c1fcef11025dd378f082`。它不含持有人数据库内容。准备时在合同指定的忽略目录恢复，任何已有差异都拒绝覆盖。完整验证还需要 Python Firefox 工具：`python -m pip install -r scripts/browser-check-requirements.txt`、`python -m playwright install --with-deps firefox`；Linux另需 `libnss3-tools`，CA只导入本轮临时profile。
