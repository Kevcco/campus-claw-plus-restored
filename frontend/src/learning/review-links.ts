export function reviewReturnPath(raw: string | null) {
  if (!raw || raw.length > 2048 || (raw !== '/app/review' && !raw.startsWith('/app/review?')) || /[\p{Cc}#]/u.test(raw)) return undefined
  return raw
}

export function feedbackLink(submission: string, source: string) {
  return '/app/submissions/' + submission + '?' + new URLSearchParams({ review: source })
}
