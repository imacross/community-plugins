import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { buildTwice } from '../scripts/build.mjs'
import { comment, plain, verdict } from '../scripts/comment.mjs'
import { allFolders, changedFolders, entry } from '../scripts/plan.mjs'

const dir = mkdtempSync(path.join(tmpdir(), 'community-test-'))
after(() => rmSync(dir, { recursive: true, force: true }))

function plugin(name, build, script) {
  const folder = path.join(dir, 'plugins', name)
  mkdirSync(folder, { recursive: true })
  const write = (file, value) => writeFileSync(path.join(folder, file), typeof value === 'string' ? value : JSON.stringify(value))
  write('store.json', { tagline: 'x', build, files: ['dist'] })
  write('socode-plugin.json', { id: 'x', execution: 'script' })
  if (script) {
    write('package.json', { name: 'x', version: '1.0.0', scripts: { build: 'node build.mjs' } })
    write('package-lock.json', { name: 'x', version: '1.0.0', lockfileVersion: 3, packages: { '': { name: 'x', version: '1.0.0' } } })
    write('build.mjs', `import { mkdirSync, writeFileSync } from 'node:fs'\nmkdirSync('dist', { recursive: true })\nwriteFileSync('dist/main.js', ${script})`)
  }
  return folder
}

test('only well-named plugin folders reach the matrix', () => {
  const paths = ['plugins/Acme/tool/main.js', 'plugins/Acme/tool/README.md', 'plugins/$(id)/x/y', 'plugins/a/../b/c', 'plugins/acme/tool', '.github/workflows/check.yml', '']
  assert.deepEqual(changedFolders(paths), ['Acme/tool'])
})

test('a build is planned from checked values only', () => {
  plugin('acme/npm', { kind: 'npm', node: '22' })
  plugin('acme/bad', { kind: 'npm', node: '22; curl evil' })
  plugin('acme/theme', { kind: 'none' })
  plugin('acme/go', { kind: 'go', go: '1.23' })
  const plugins = path.join(dir, 'plugins')
  assert.deepEqual(allFolders(plugins).slice(0, 4), ['acme/bad', 'acme/go', 'acme/npm', 'acme/theme'])
  assert.deepEqual(entry(plugins, 'acme/npm'), { folder: 'acme/npm', kind: 'npm', version: '22', os: 'ubuntu-latest' })
  assert.equal(entry(plugins, 'acme/bad'), null)
  assert.equal(entry(plugins, 'acme/theme'), null)
  assert.equal(entry(plugins, 'acme/go').os, 'macos-latest')
})

test('a build that is not reproducible fails', async () => {
  const same = plugin('acme/same', { kind: 'npm', node: '22' }, "'export {}'")
  const out = path.join(dir, 'out')
  assert.equal(await buildTwice(same, out), 1)
  assert.equal(readFileSync(path.join(out, 'dist/main.js'), 'utf8'), 'export {}')
  const random = plugin('acme/random', { kind: 'npm', node: '22' }, 'String(Math.random())')
  await assert.rejects(buildTwice(random, path.join(dir, 'out2')), /differ: dist\/main.js/)
})

test('a comment cannot mention, link or draw, and serious notes block', () => {
  const text = plain('@everyone [x](https://evil.example) <img src=x> `code`')
  assert.ok(!/@everyone|\]\(https:\/\/|<img|(^|[^\\])`/.test(text), text)
  const finding = { severity: 'blocking', title: 'Sends keys', detail: 'To a server.', file: 'main.js', line: 3 }
  const review = { summary: 'Bad.', blocking: false, findings: [finding] }
  assert.equal(verdict(review).state, 'failure')
  assert.equal(verdict({ ...review, findings: [] }).state, 'success')
  assert.equal(verdict(null, 'It did not finish.').state, 'error')
  const body = comment({ sha: 'abc', checks: 'ok', review })
  assert.ok(body.includes('/accept-note') && body.includes('Serious: Sends keys') && body.includes('main.js:3'))
})
