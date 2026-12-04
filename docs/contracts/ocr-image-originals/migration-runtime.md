# Prepared8执行与恢复冻结

2026-11-18，按用户完成04E的授权继续实施；本阶段仅将已冻结原子ALTER8接入可用迁移执行器，默认server/admin继续精确Target6，不替持有人升级。原1..7 SQL逐字不改。准确up/down与MySQL8.4.13结构快照SHA见migration-profile.json；snapshot来自只执行冻结SQL的独占空测试库，不能从待验库动态学习。

000008只有一个原子ALTER，扩充原件format到png/jpeg并替换ck_document_state；旧PDF/DOCX状态规则、原件v1/摘要/字节不改，图片必须needs_ocr/attempts0/单页/bodyNULL，不产生假解析或自动OCR任务。真实OCR显式排队及修订另走现有prepared7表。

dirty8可能处于两个合法边界：ALTER未执行时必须精确符合7；ALTER已提交但校验/记账中断时必须精确符合8。显式repair8先检查1..7不可变历史，再接受这两个精确状态之一；只有完整8结构/约束校验通过且记录准确8摘要后才清dirty。漂移、历史摘要冲突、第三种结构均拒绝。不能要求已ALTER后的documents同时符合旧7，也不能忽略旧表漂移；不开放force或自动修复。

停写、一致备份、离线升级、保留新库、在另一个库恢复6/7备份并实测旧制品/授权/原件/原回执仍为正式接线前必验。逆向SQL只供带ocrmigration标签的测试方法，必须显式确认ocr_image_migration_*且全部Document/OCR表为空；执行后仍dirty8，不当成生产回退。生产CLI无down/指定升级8入口，后续原子激活Target8须另完成配置、公开兼容、真实备份恢复与默认服务接线。

2026-11-18 登记兼容冻结：Document集成登记新增准确prepared8 up/down与结构摘要，manifest改为精确12个active SQL加7/8两组4个prepared SQL；原baseline、1..7 SQL、Target6及15个active配置不变。不允许任意新增文件或重哈希消除漂移。原完整门禁已真实拒绝遗漏登记，先保留失败，再同步准确单源登记与拒绝用例。
