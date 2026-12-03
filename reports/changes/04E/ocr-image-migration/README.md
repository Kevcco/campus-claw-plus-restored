# prepared8 图片原件迁移实测

2026-11-18，小张统一负责。默认Target6、28 current与15个active空配置保持；本候选未迁移用户库、未开放图片HTTP或校对页，不属于B整体交付。

冻结依据为 `docs/contracts/ocr-image-originals/migration-profile.json`。原1..7 SQL逐字保持，单原子ALTER的before7/after8结构都须精确核对，校验/历史漂移拒绝repair；没有公开force或生产down。测试专用空库反向操作留dirty8，不能假装旧制品可启动。

真实MySQL8.4.13完成新建、6/7升级8、ALTER前后中断、dirty修复、结构/CHECK/历史漂移拒绝及空库down三组测试；6/7/8均用真实mysqldump恢复到独立库，8源库保留后核对。恢复阶段合计14851ms，原PDF/TXT/原202、OCR原始快照/校对修订/原201和PNG/JPEG原件字节、SHA均通过。这里只用SQL写图片原件，不冒称公开上传通过。

原7号四组回归另在相同资源上限的独占MySQL中完成，6/7独立恢复通过。首轮合并重复测试后后续连接EOF，第二轮恢复8时容器OOM退出137；两次失败原件保留。修正为原7和新8分别使用独占实例，未提高1GiB限制或删断言；新8与原7最终均0。结果和逐阶段日志见 `final-results.json`、`baseline7-results.json` 及同目录原始输出。

严格8号结构相等守卫在忽略目录的隔离代码副本做破坏：移除8号比较后真实失败1，副本逐字恢复后完整新8矩阵与三次独立恢复全0。工作区源码从未替换，见 `structure-guard.json` 与red/green输出。

OCR状态合同另修正原件页数兼容：200页文字PDF的原件元数据有效，OCR修订/出处仍100页。新增双路径回归真实红1→Schema/锁摘要修复绿0；见 `scripts/ocr-public-contract.test.mjs`。本轮完整gate尚待执行，新远端CI/合入受账号暂停403阻断。
