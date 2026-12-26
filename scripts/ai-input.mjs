// Lists the files of the plugins a pull request changes, for the AI review:
//   node scripts/ai-input.mjs <work folder>
// Reads changed.txt, change.diff and plugin/ there and writes files.md. The
// reviewer's search skips files an ignore file names and leaves out long
// lines, and an author can keep a file's text out of the diff, so what they
// could miss is said here.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { changedFolders } from './plan.mjs'

const MOST = 1000
const LONG = 400
// Zero-width, direction-changing and tag characters; not the emoji joiner.
const INVISIBLE = /[\u00ad\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u{e0000}-\u{e007f}]|(?<!^)\ufeff/u

/** What a reviewer should know about one file before reading it. */
export function describe(bytes) {
  if (bytes.subarray(0, 8000).includes(0)) return [`not text, ${bytes.length} bytes`]
  const lines = bytes.toString('utf8').replace(/\n$/, '').split('\n')
  const facts = [`${lines.length} lines`]
  const longest = lines.reduce((best, line, i) => (line.length > lines[best].length ? i : best), 0)
  if (lines[longest].length > LONG) facts.push(`line ${longest + 1} has ${lines[longest].length} characters`)
  const hidden = lines.findIndex((line) => INVISIBLE.test(line))
  if (hidden >= 0) facts.push(`invisible characters on line ${hidden + 1}`)
  return facts
}

export function listing(work) {
  const changed = readFileSync(path.join(work, 'changed.txt'), 'utf8').split('\n').filter(Boolean)
  const unseen = new Set([...readFileSync(path.join(work, 'change.diff'), 'utf8').matchAll(/^Binary files .* and "?b\/(.*?)"? differ$/gm)].map((m) => m[1]))
  const folders = changedFolders(changed)
  if (!existsSync(path.join(work, 'plugin', 'plugins'))) throw new Error('the repository was not fetched')
  if (folders.length === 0) throw new Error('the pull request changes no plugin')
  const out = []
  for (const folder of folders) {
    const top = `plugins/${folder}`
    const dir = path.join(work, 'plugin', top)
    out.push(`## ${top}`, '')
    if (!existsSync(dir)) {
      out.push('The pull request removes this plugin.', '')
      continue
    }
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
      .map((e) => path.relative(dir, path.join(e.parentPath, e.name))).sort()
    for (const file of files.slice(0, MOST)) {
      const name = `${top}/${file}`
      const facts = describe(readFileSync(path.join(dir, file)))
      if (changed.includes(name)) facts.push('changed')
      if (unseen.has(name) && !facts[0].startsWith('not text')) facts.push('the diff does not show its text')
      out.push(`- ${JSON.stringify(file)}: ${facts.join(', ')}`)
    }
    if (files.length > MOST) out.push(`- and ${files.length - MOST} more files that are not listed`)
    out.push('')
  }
  return out.join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const work = process.argv[2]
  writeFileSync(path.join(work, 'files.md'), listing(work))
}
