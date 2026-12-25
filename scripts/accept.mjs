// "/accept-note <why>": a reviewer answers a serious AI note.
import { headMarker, MARKER } from './comment.mjs'
import { github, pages, setStatus } from './github.mjs'

const { NUMBER, COMMENT, AUTHOR } = process.env
const why = COMMENT.replace(/^\/accept-note/, '').trim()
const { permission } = await github(`collaborators/${encodeURIComponent(AUTHOR)}/permission`)
if (!['admin', 'write'].includes(permission)) throw new Error(`${AUTHOR} is not a reviewer`)
if (why.length < 10) throw new Error('say why it is fine: /accept-note <reason>')
const pull = await github(`pulls/${NUMBER}`)
const note = (await pages(`issues/${NUMBER}/comments`)).find((c) => c.user.login === 'github-actions[bot]' && c.body.startsWith(MARKER))
// Only the commit the note is about; a newer one gets its own note.
if (!note?.body.includes(headMarker(pull.head.sha))) throw new Error('there is no note about the newest commit yet')
await setStatus(pull.head.sha, { state: 'success', description: `Accepted by ${AUTHOR}: ${why}` })
