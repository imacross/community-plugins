// Posts the checks' report and the AI note as one comment, and sets the
// "AI review note" status that branch protection asks for.
import { existsSync, readFileSync } from 'node:fs'
import { comment, MARKER, verdict } from './comment.mjs'
import { github, pages, setStatus } from './github.mjs'

const { NUMBER, HEAD_SHA, OUTSIDE, TEAM, AI_REVIEW, NOTE_RESULT, CHECKS } = process.env
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8').slice(0, 40_000) : '')
let review = null
let checks = ''
let why = 'The AI review did not finish.'
let result
if (OUTSIDE === 'yes') {
  why = 'This pull request changes files outside plugins/, so it was not reviewed automatically.'
  if (TEAM === 'yes') result = { state: 'success', description: 'Not a plugin: a change of the repository by its team' }
} else {
  checks = read('report/checks.md')
  if (CHECKS !== 'success') why = 'The AI review runs once the automatic checks pass.'
  else if (AI_REVIEW === 'off') why = 'The AI review is turned off for now.'
  else if (NOTE_RESULT === 'success') review = JSON.parse(read('note/note.json'))
}
result ??= verdict(review, why)
const body = comment({ sha: HEAD_SHA, checks, review, why })
const mine = (await pages(`issues/${NUMBER}/comments`)).find((c) => c.user.login === 'github-actions[bot]' && c.body.startsWith(MARKER))
if (mine) await github(`issues/comments/${mine.id}`, { method: 'PATCH', body: { body } })
else await github(`issues/${NUMBER}/comments`, { method: 'POST', body: { body } })
await setStatus(HEAD_SHA, result)
console.log(result)
