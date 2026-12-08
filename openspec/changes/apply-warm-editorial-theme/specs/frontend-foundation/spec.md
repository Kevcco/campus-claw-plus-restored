## MODIFIED Requirements

### Requirement: FEF-07 Crimson restrained visual language

前端 SHALL 使用持有人选定的 A「暖陶书页」样板作为正式课堂视觉语言，以米纸底色、陶土主操作、衬线标题和细分隔线区分内容层次。

#### Scenario: FEF-SC-16 Brand theme and clear hierarchy

- **WHEN** 师生打开首页、登录或进入课堂
- **THEN** 导航、标题、主要操作采用同一暖色主题，危险、错误与成功均有独立文字提示。

#### Scenario: FEF-SC-17 Contrast and interaction failures

- **WHEN** 用户通过键盘或触屏操作表单、链接和按钮，或遇到错误、空数据与加载状态
- **THEN** 焦点、可读状态和恢复操作清晰，普通文字对比至少 4.5:1，必要控件边界和焦点至少 3:1。

#### Scenario: FEF-SC-18 Restrained responsive layout boundaries

- **WHEN** 在桌面、360px 手机或放大视图打开课堂
- **THEN** 正文、列表和操作随可用宽度排列，长标题可换行，手机以单列阅读，无页面级横向溢出。

#### Scenario: 教师按知识点安排复练

- **WHEN** 教师查看有已发布反馈的学科概览并选择一个已标注的扣分知识点
- **THEN** 书页列出真实扣分和已订正项；教师可以从相邻入口进入同一学科、知识点及时间范围的复练。空态或缺少可布置的知识点时不能误发布。学生页面仅呈现本人可用的学习操作。

#### Scenario: FEF-SC-19 References and visual acceptance are traceable

- **WHEN** 核对候选页面
- **THEN** 视觉规范与所选 A 样板一致，保留已有路由与角色界限；分别记录正式代码浏览器截图、合成数据和联验结果。
