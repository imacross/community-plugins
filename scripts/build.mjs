// Builds one plugin from source, twice, and fails when the results differ:
//   node scripts/build.mjs <plugin folder> <out folder>
// <out> gets the folder with what was built, without node_modules. It runs
// the plugin's own build code, so its job must hold no secrets.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const GO = { 'darwin-arm64': ['darwin', 'arm64'], 'darwin-x64': ['darwin', 'amd64'], 'linux-x64': ['linux', 'amd64'], 'linux-arm64': ['linux', 'arm64'], 'windows-x64': ['windows', 'amd64'] }
const RUST = { 'darwin-arm64': 'aarch64-apple-darwin', 'darwin-x64': 'x86_64-apple-darwin' }

function run(command, args, cwd, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let log = ''
    child.stdout.on('data', (d) => { out += d; log += d })
    child.stderr.on('data', (d) => { log += d })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${command} ${args.join(' ')}: exit ${code}\n${log.slice(-6000)}`))))
  })
}

/** Runs without a network where CI can take it away (Linux with sudo). */
function offline(command, args, cwd) {
  if (process.env.BUILD_OFFLINE !== '1') return run(command, args, cwd)
  const inner = ['-u', userInfo().username, 'env', `PATH=${process.env.PATH}`, `HOME=${process.env.HOME}`, command, ...args]
  return run('sudo', ['unshare', '--net', '--', 'sudo', ...inner], cwd)
}

/** A path from the manifest that stays inside `dir`. */
function inside(dir, relative) {
  const full = path.resolve(dir, relative)
  if (!full.startsWith(dir + path.sep)) throw new Error(`"${relative}" leaves the plugin's folder`)
  return full
}

async function build(dir) {
  const store = JSON.parse(readFileSync(path.join(dir, 'store.json'), 'utf8'))
  const manifest = JSON.parse(readFileSync(path.join(dir, 'socode-plugin.json'), 'utf8'))
  const { kind } = store.build
  if (kind === 'npm') {
    await run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], dir)
    await offline('npm', ['run', store.build.script ?? 'build'], dir)
    rmSync(path.join(dir, 'node_modules'), { recursive: true, force: true })
  } else if (kind === 'go') {
    await run('go', ['mod', 'download'], dir)
    for (const [target, file] of Object.entries(manifest.main)) {
      if (!GO[target]) throw new Error(`unknown target ${target}`)
      const [GOOS, GOARCH] = GO[target]
      await run('go', ['build', '-trimpath', '-buildvcs=false', '-ldflags=-buildid=', '-o', inside(dir, file), '.'], dir, { GOOS, GOARCH, CGO_ENABLED: '0', GOFLAGS: '-mod=readonly' })
    }
  } else if (kind === 'rust') {
    const meta = JSON.parse(await run('cargo', ['metadata', '--no-deps', '--locked', '--format-version', '1'], dir))
    const bins = meta.packages.flatMap((p) => p.targets).filter((t) => t.kind.includes('bin'))
    if (bins.length !== 1) throw new Error(`the crate must have one binary, not ${bins.length}`)
    const target_dir = path.join(dir, 'target')
    for (const [target, file] of Object.entries(manifest.main)) {
      if (!RUST[target]) throw new Error(`Rust plugins can be built for macOS only, not ${target}`)
      await run('cargo', ['build', '--release', '--locked', '--target', RUST[target], '--target-dir', target_dir], dir, { RUSTFLAGS: `--remap-path-prefix=${dir}=/plugin` })
      const to = inside(dir, file)
      mkdirSync(path.dirname(to), { recursive: true })
      cpSync(path.join(target_dir, RUST[target], 'release', bins[0].name), to)
    }
    rmSync(target_dir, { recursive: true, force: true })
  } else {
    throw new Error(`nothing builds "${kind}"`)
  }
  return store.files ?? []
}

/** Path and sha256 of every file that `files` ships. */
export function shipped(dir, files) {
  const lines = []
  const walk = (full) => {
    const meta = lstatSync(full)
    if (meta.isDirectory()) for (const name of readdirSync(full).sort()) walk(path.join(full, name))
    else if (meta.isFile()) lines.push(`${createHash('sha256').update(readFileSync(full)).digest('hex')}  ${path.relative(dir, full)}`)
    else throw new Error(`${path.relative(dir, full)} is a link or special file`)
  }
  for (const name of files) {
    const full = inside(dir, name)
    if (!existsSync(full)) throw new Error(`"${name}" is in "files" but the build did not make it`)
    walk(full)
  }
  return lines.sort()
}

export async function buildTwice(folder, out) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'plugin-build-')))
  try {
    const dirs = ['a', 'b'].map((name) => path.join(root, name))
    for (const dir of dirs) cpSync(folder, dir, { recursive: true, verbatimSymlinks: true })
    const [first, second] = await Promise.all(dirs.map(async (dir) => shipped(dir, await build(dir))))
    const differ = first.filter((line) => !second.includes(line)).concat(second.filter((line) => !first.includes(line)))
    if (differ.length > 0) {
      const names = [...new Set(differ.map((line) => line.slice(66)))]
      throw new Error(`two builds of the same source differ: ${names.join(', ')}`)
    }
    cpSync(dirs[0], out, { recursive: true, verbatimSymlinks: true })
    return first.length
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [folder, out] = process.argv.slice(2)
  console.log(`${await buildTwice(path.resolve(folder), path.resolve(out))} files, the same in both builds`)
}
