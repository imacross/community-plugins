// Finds the pull request a finished check run belongs to and refuses to go
// on when it touches anything but plugins: such a pull request could have
// changed the checks themselves. Prints workflow outputs.
import { github, pages } from './github.mjs'

const { HEAD_SHA, HEAD_OWNER, HEAD_BRANCH } = process.env
const open = await pages(`pulls?state=open&head=${encodeURIComponent(`${HEAD_OWNER}:${HEAD_BRANCH}`)}`)
const pull = open.find((p) => p.head.sha === HEAD_SHA)
if (!pull) {
  console.log('found=no') // closed, or a newer commit has its own run
} else {
  const files = await pages(`pulls/${pull.number}/files`)
  const outside = files.length >= 3000 || files.some((f) => ![f.filename, f.previous_filename ?? f.filename].every((n) => n.startsWith('plugins/')))
  const { permission } = await github(`collaborators/${encodeURIComponent(pull.user.login)}/permission`).catch(() => ({ permission: 'none' }))
  const team = ['admin', 'write'].includes(permission)
  console.log(`found=yes\nnumber=${pull.number}\noutside=${outside ? 'yes' : 'no'}\nteam=${team ? 'yes' : 'no'}`)
}
