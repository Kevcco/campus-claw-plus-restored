## MODIFIED Requirements

### Requirement: FEF-07 Crimson restrained visual language
前端 SHALL 以当前课堂已采用的深青/暖白主题为基线使用统一主题变量、简约布局和按任务分配的宽屏空间；本条保留历史标识以便追溯，取代原固定 #94070A 和正文最大 1120px 限制。参考来源与取舍 MUST 可追溯，不扩大未批准业务或倒改历史证据。

#### Scenario: FEF-SC-16 Brand theme and clear hierarchy
- **WHEN** 生成登录、工作台、师生账号及已批准教学页和公共组件
- **THEN** 复用单一主题变量，主按钮白字且满足对比度，每任务区域最多一个实心主操作；标题、间距、输入和选择控件统一，无页面自创第二套主题
- **AND** 无满屏品牌色、渐变大海报、玻璃拟态、嵌套卡片或假统计；退出为次操作，错误有明确文字。

#### Scenario: FEF-SC-17 Contrast and interaction failures
- **WHEN** 检查按钮/输入/导航的默认、悬停、按下、焦点、禁用、忙碌和错误状态，或修改颜色/背景/透明度
- **THEN** 可读文字对比度至少 4.5:1，必要边界/焦点/状态图形至少 3:1；焦点可见，错误有文字，忙碌和禁用有语义说明；不足即修复，不以静态色板或 CI 绿色替代浏览器验收。

#### Scenario: FEF-SC-18 Restrained responsive layout boundaries
- **WHEN** 在 360×800、1440×900、1920×1080、767/768px 断点及 200% 缩放查看长 ID、长错误和四态
- **THEN** 桌面主要工作区使用可用宽度和 24px 页边距、窄屏 16px 单列；纯阅读文字约 72ch，技能/工具卡按宽度 1–4 列，批阅宽屏并排窄屏分面板；无页面横向溢出、重叠、裁切或遮挡
- **AND** 长文可读可复制，44px 触控目标与键盘操作可达；聊天底部输入不盖住消息，历史栏收放可拖动也可键盘操作。

#### Scenario: FEF-SC-19 References and visual acceptance are traceable
- **WHEN** 交付代表样板或参考竞品扩展已批准页面
- **THEN** 记录参考取舍、同候选源码指纹截图、实际对比度及检查清单，由 Codex 技术检查、项目持有人体验；不冒称其他成员审查
- **AND** 沿用已批准路由和真实统计，mock、真实联验和视觉证据分列，未验证项不勾完成；样板体验反馈落实后再扩展。
