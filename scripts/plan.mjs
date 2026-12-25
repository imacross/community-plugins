// What has to be built for a pull request or a publish:
//   node scripts/plan.mjs <plugins dir> [<file with changed paths>]
// Prints a GitHub Actions matrix. Without a file, every plugin. Everything
// that reaches a workflow from here is checked: it comes from strangers.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LOGIN = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const VERSION = /^\d{1,4}(?:\.\d{1,4}){0,2}$/
const SCRIPT = /^[A-Za-z0-9_:-]{1,64}$/

/** `login/id` of the folders that changed paths are in. */
export function changedFolders(paths) {
  const folders = new Set()
  for (const name of paths) {
    const [top, login, id, ...rest] = name.split('/')
    if (top === 'plugins' && rest.length > 0 && LOGIN.test(login) && ID.test(id)) folders.add(`${login}/${id}`)
  }
  return [...folders].sort()
}

export function allFolders(plugins) {
  const dirs = (dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  return dirs(plugins).filter((l) => LOGIN.test(l))
    .flatMap((login) => dirs(path.join(plugins, login)).filter((id) => ID.test(id)).map((id) => `${login}/${id}`))
    .sort()
}

/** One matrix entry, or null when there is nothing to build. */
export function entry(plugins, folder) {
  const file = path.join(plugins, folder, 'store.json')
  if (!existsSync(file) || !lstatSync(file).isFile()) return null // the review says what is missing
  let build
  try {
    build = JSON.parse(readFileSync(file, 'utf8')).build
  } catch {
    return null
  }
  const kind = build?.kind
  if (kind === 'npm') {
    if (!VERSION.test(build.node) || !SCRIPT.test(build.script ?? 'build')) return null
    return { folder, kind, version: build.node, os: 'ubuntu-latest' }
  }
  if (kind === 'go' || kind === 'rust') {
    if (!VERSION.test(build[kind])) return null
    return { folder, kind, version: build[kind], os: 'macos-latest' }
  }
  if (kind === 'zig') throw new Error(`${folder}: Zig builds are not set up yet; ask in an issue`)
  return null
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [plugins, changed] = process.argv.slice(2)
  const folders = changed ? changedFolders(readFileSync(changed, 'utf8').split('\n').filter(Boolean)) : allFolders(plugins)
  const present = folders.filter((f) => existsSync(path.join(plugins, f)))
  const include = present.map((f) => entry(plugins, f)).filter(Boolean)
  // Views are drawn by the smoke test, which needs a plugin with a worker.
  const smoke = present.filter((f) => {
    try {
      return ['script', 'native'].includes(JSON.parse(readFileSync(path.join(plugins, f, 'socode-plugin.json'), 'utf8')).execution)
    } catch {
      return false
    }
  })
  console.log(`build=${JSON.stringify({ include })}`)
  console.log(`builds=${include.length}`)
  console.log(`smoke=${JSON.stringify(smoke)}`)
  console.log(`smokes=${smoke.length}`)
}
