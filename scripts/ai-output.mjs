// Takes the review out of Claude's answer: node scripts/ai-output.mjs <raw> <out>
import { readFileSync, writeFileSync } from 'node:fs'

const [raw, out] = process.argv.slice(2)
const answer = JSON.parse(readFileSync(raw, 'utf8'))
const review = answer.structured_output
if (answer.is_error || typeof review?.blocking !== 'boolean' || !Array.isArray(review.findings)) {
  throw new Error(`no review came back (${answer.subtype ?? 'unknown'})`)
}
const text = JSON.stringify(review)
// The review becomes a public comment.
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN
if ((token && text.includes(token)) || /sk-ant-[A-Za-z0-9_-]{20}/.test(text)) throw new Error('the review holds a token; not posting it')
writeFileSync(out, text)
