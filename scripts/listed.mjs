// The published entries a review compares with:
//   node scripts/listed.mjs <file with changed paths> <out dir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { changedFolders } from './plan.mjs'

const [changed, out] = process.argv.slice(2)
const url = 'https://plugins.socode.dev/v1'
const get = async (name) => {
  const response = await fetch(`${url}/${name}`, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`${name}: ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}
mkdirSync(path.join(out, 'plugins'), { recursive: true })
const index = await get('index.json')
writeFileSync(path.join(out, 'index.json'), index)
const { plugins } = JSON.parse(Buffer.from(JSON.parse(index).payload, 'base64'))
const keys = new Set(changedFolders(readFileSync(changed, 'utf8').split('\n')).map((f) => f.toLowerCase().replace('/', '.')))
for (const { key } of plugins.filter((p) => keys.has(p.key))) {
  if (/^[a-z0-9.-]+$/.test(key)) writeFileSync(path.join(out, 'plugins', `${key}.json`), await get(`plugins/${key}.json`))
}
