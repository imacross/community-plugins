// The pull request comment and whether the AI note blocks the merge.

export const MARKER = '<!-- socode-review -->'
export const headMarker = (sha) => `<!-- head ${sha} -->`

/** Text of a stranger or a model, made unable to mention, link or draw. */
export function plain(text, max = 1500) {
  return String(text ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .slice(0, max)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]()#|~!]/g, '\\$&')
    .replace(/@/g, '@\u200b')
    .replace(/(https?):\/\//gi, '$1:\u200b//')
    .trim()
}

/** `review` is the model's answer, or null when there is none and `why` says so. */
export function verdict(review, why) {
  if (!review) return { state: 'error', description: why }
  const blocking = review.blocking || review.findings.some((f) => f.severity === 'blocking')
  return blocking
    ? { state: 'failure', description: 'The AI note found something serious; a reviewer must answer it' }
    : { state: 'success', description: 'The AI note found nothing serious' }
}

export function comment({ sha, checks, review, why }) {
  const lines = [MARKER, headMarker(sha), checks.trim() || 'The automatic checks left no report.', '', '### AI review note', '']
  if (!review) {
    lines.push(plain(why))
  } else {
    lines.push(plain(review.summary), '')
    for (const f of review.findings.slice(0, 20)) {
      const where = f.file ? ` (${plain(f.file, 200)}${Number.isInteger(f.line) ? `:${f.line}` : ''})` : ''
      lines.push(`- **${{ blocking: 'Serious', concern: 'Look at', note: 'Note' }[f.severity] ?? 'Note'}: ${plain(f.title, 200)}**${where} ${plain(f.detail)}`)
    }
  }
  if (verdict(review, why).state !== 'success') {
    lines.push('', 'This blocks the merge. A reviewer can answer it with a comment: `/accept-note <why it is fine>`')
  }
  lines.push('', '<sub>Written by an AI. It advises; a person reviews and approves every plugin.</sub>')
  return lines.join('\n').slice(0, 60_000)
}
