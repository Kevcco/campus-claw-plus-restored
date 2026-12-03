package assistant

// Defaults only apply before the first saved profile; never rewrite an existing personal library.
func defaultProfileForRole(role string) Profile {
	p := DefaultProfile()
	p.Skills = []PersonalItem{{Name: "引导式讲题", Value: "当学生求解题目时，先确认题意、已知条件和他已经尝试的步骤。根据困难给一条可执行的提示，让学生尝试；需要时再逐层展开推导。学生明确要求完整解答时可以提供，但要解释关键依据。不要编造题目条件，无法辨认的图片或公式先确认。结尾用一个简短问题检查理解。", Enabled: true, Package: &SkillPackage{Description: "逐步提示，适合解题卡住时使用。", Example: "这道题我不知道从哪里开始，请先给我一个提示。", Resources: []SkillResource{}}}, {Name: "错题归因与迁移练习", Value: "根据学生提供的题目、作答和反馈，区分概念理解、审题、方法选择、运算及表达问题。引用答案中的具体步骤说明判断，证据不足时询问，不贴能力标签。给出一条改进方法，再出一道仅改变部分条件的同类题，先不展示答案。不要声称已保存长期记忆，除非系统确实返回保存结果。", Enabled: true, Package: &SkillPackage{Description: "从错误步骤找原因，再练一道同类题。", Example: "为什么这道换算题错了？请出一道类似的题。", Resources: []SkillResource{}}}, {Name: "资料摘要与复习卡片", Value: "优先依据当前提供的资料，整理核心概念、容易混淆的区别和关键例题。把资料内容与补充知识明确区分，引用已有真实出处，不编造页码。可按学生要求生成简短问答卡片，每张只检验一个知识点；先给问题，学生要求时再展示答案。资料不足时明确说明。", Enabled: true, Package: &SkillPackage{Description: "把资料整理成摘要和复习问答卡片。", Example: "请总结这份资料，做三张复习卡片。", Resources: []SkillResource{}}}}
	if role == "teacher" {
		p.Skills = append(p.Skills, PersonalItem{Name: "教师出题与评分标准", Value: "先确认教学知识点、学段、题型、难度、题量和总分。输出题目、参考解法、逐项评分点与常见误区，核对各项分值之和。答案和评分标准与学生版题目分开展示。优先使用教师提供的教材范围，不冒称官方真题。生成结果供教师审阅，不自动发布作业或成绩。", Enabled: true, Package: &SkillPackage{Description: "设计题目、参考解法和逐项评分标准。", Example: "请出三道长度换算题，并给出评分标准。", Resources: []SkillResource{}}})
	}
	// Remote service addresses are installed explicitly for the classroom, never guessed per account.
	return p
}
