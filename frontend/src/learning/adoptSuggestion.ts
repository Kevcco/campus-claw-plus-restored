import type { Grade, Review } from './client'

// Scores remain integer hundredths; adopting a suggestion never rounds model data.
export function suggestedReview(grade: Grade) {
  const { suggestion, criteria } = grade
  if (!suggestion || !grade.version || !criteria.length || criteria.length > 8 ||
      suggestion.items.length !== criteria.length || new Set(criteria.map(c => c.criterion_id)).size !== criteria.length ||
      new Set(suggestion.items.map(c => c.criterion_id)).size !== criteria.length) return undefined
  const ordered = criteria.map(c => suggestion.items.find(i => i.criterion_id === c.criterion_id))
  if (ordered.some((item, index) => !item || !Number.isSafeInteger(item.score) || item.score < 0 ||
      item.max_score !== criteria[index].max_score || item.score > item.max_score ||
      !Number.isSafeInteger(item.max_score) || item.max_score < 0 || !item.reason.trim())) return undefined
  const rows = ordered.map(item => item!)
  if (rows.reduce((sum, i) => sum + i.score, 0) !== suggestion.total_score ||
      rows.reduce((sum, i) => sum + i.max_score, 0) !== suggestion.max_total ||
      suggestion.max_total <= 0 || suggestion.max_total > 100000) return undefined
  const sections = rows.map((row, index) => `第 ${index + 1} 项：${row.reason.trim()}`)
  const prefix = '教师已确认采用 AI 批改建议。\n'
  const abbreviated = [...prefix + sections.join('\n\n')].length > 2000
  const header = abbreviated ? prefix + '以下为各项点评节选。\n' : prefix
  const budget = Math.floor((2000 - [...header].length - (rows.length - 1) * 2) / rows.length)
  const reason = header + sections.map(s => {
    const chars = [...s]
    return chars.length <= budget || !abbreviated ? s : chars.slice(0, budget - 6).join('') + '…（节选）'
  }).join('\n\n')
  return { items: rows.map(({ criterion_id, score }) => ({ criterion_id, score })), reason, abbreviated }
}

export function matchesSuggestion(review: Review | undefined, suggested: ReturnType<typeof suggestedReview>) {
  return !!review && !!suggested && review.reason === suggested.reason && review.items.length === suggested.items.length &&
    suggested.items.every(item => review.items.some(row => row.criterion_id === item.criterion_id && row.score === item.score))
}
