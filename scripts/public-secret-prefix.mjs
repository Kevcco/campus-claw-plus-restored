// DO-SC-04/13: supplement one demonstrated upstream stopword blind spot.
// Never replaces the original full default-rule/history/staging scanner.
export const projectPrefixRuleId = 'campus-openai-project-key'
export const projectPrefixConfig = `title = "Campus additional project-prefix rule"
[[rules]]
id = "${projectPrefixRuleId}"
description = "Long project credential prefix without generic stopword exemptions"
regex = '''sk-proj-[A-Za-z0-9_-]{64,}'''
keywords = ["sk-proj-"]
`
