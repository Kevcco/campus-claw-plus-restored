// Normalize model TeX delimiters before Markdown consumes their backslashes.
// Literal code is left untouched. No HTML is enabled by this transformation.
export function normalizeMath(text: string): string {
  const literal = /(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\1[^\n]*(?=\n|$)|$)|(`+)[^\n]*?\2/g
  const normalize = (value: string) => value
    .replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, (_, math: string) => '\n$$\n' + math + '\n$$\n')
    .replace(/\\\(([^\n]*?)\\\)/g, (_, math: string) => '$' + math + '$')
    // Some model replies omit the opening delimiter of a standalone TeX line.
    // Recover only lines containing a math command, never prose or code.
    .replace(/^(\s*)([^\n$]*\\(?:frac|sqrt|times|sum|int)\b[^\n$]*?)\s*\\?\]\s*$/gm,
      (_, space: string, math: string) => space + '$$\n' + math.trim() + '\n$$')
  let result = '', from = 0
  for (const match of text.matchAll(literal)) {
    result += normalize(text.slice(from, match.index)) + match[0]
    from = match.index! + match[0].length
  }
  return result + normalize(text.slice(from))
}
