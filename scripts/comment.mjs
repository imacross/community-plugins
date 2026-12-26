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

const SEVERITY = { blocking: 'Serious', concern: 'Look at', note: 'Note' }
const TOLD = { readme: '', manifest: ' (only the manifest says so)', nowhere: ' (**users are not told**)' }

/** Whether the model's answer is a whole review; anything else never passes. */
export function complete(review) {
  return typeof review?.blocking === 'boolean' && typeof review.summary === 'string'
    && Array.isArray(review.findings) && review.findings.every((f) => Object.hasOwn(SEVERITY, f?.severity))
    && Array.isArray(review.behaviour) && review.behaviour.every((b) => Object.hasOwn(TOLD, b?.told))
    && Array.isArray(review.unchecked)
}

/** `review` is the model's answer, or null when there is none and `why` says so. */
export function verdict(review, why) {
  if (!review) return { state: 'error', description: why }
  if (!complete(review)) return { state: 'error', description: 'The AI review came back incomplete.' }
  const blocking = review.blocking || review.findings.some((f) => f.severity === 'blocking')
  return blocking
    ? { state: 'failure', description: 'The AI note found something serious; a reviewer must answer it' }
    : { state: 'success', description: 'The AI note found nothing serious' }
}

const where = ({ file, line }) => (file ? ` (${plain(file, 200)}${Number.isInteger(line) ? `:${line}` : ''})` : '')

export function comment({ sha, checks, review, why }) {
  const lines = [MARKER, headMarker(sha), checks.trim() || 'The automatic checks left no report.', '', '### AI review note', '']
  const { state, description } = verdict(review, why)
  // First, so a long note cannot push it out.
  if (state !== 'success') {
    lines.push('**This blocks the merge.** A reviewer can answer it with a comment: `/accept-note <why it is fine>`', '')
  }
  if (!complete(review)) {
    lines.push(plain(description))
  } else {
    lines.push(plain(review.summary), '')
    const order = Object.keys(SEVERITY)
    const findings = review.findings.slice(0, 20).sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity))
    for (const f of findings) lines.push(`- **${SEVERITY[f.severity]}: ${plain(f.title, 200)}**${where(f)} ${plain(f.detail)}`)
    if (findings.length === 0) lines.push('No findings.')
    if (review.behaviour.length > 0) {
      lines.push('', '**What it does outside its own window**', '')
      for (const b of review.behaviour.slice(0, 15)) lines.push(`- ${plain(b.does, 400)}${where(b)}${TOLD[b.told]}`)
    }
    if (review.unchecked.length > 0) {
      lines.push('', '**Not checked**', '')
      for (const u of review.unchecked.slice(0, 8)) lines.push(`- ${plain(u, 400)}`)
    }
  }
  lines.push('', '<sub>Written by an AI. It advises; a person reviews and approves every plugin.</sub>')
  return lines.join('\n').slice(0, 60_000)
}
