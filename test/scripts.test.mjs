import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { describe, listing } from '../scripts/ai-input.mjs'
import { buildTwice } from '../scripts/build.mjs'
import { comment, complete, plain, verdict } from '../scripts/comment.mjs'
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
    write('build.mjs', `import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'\nmkdirSync('dist', { recursive: true })\nwriteFileSync('dist/main.js', ${script})`)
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
  const review = { behaviour: [], unchecked: [], summary: 'Bad.', blocking: false, findings: [finding] }
  assert.equal(verdict(review).state, 'failure')
  assert.equal(verdict({ ...review, findings: [] }).state, 'success')
  assert.equal(verdict(null, 'It did not finish.').state, 'error')
  const body = comment({ sha: 'abc', checks: 'ok', review })
  assert.ok(body.includes('/accept-note') && body.includes('Serious: Sends keys') && body.includes('main.js:3'))
})

test('an odd or incomplete review never passes', () => {
  const good = { behaviour: [{ does: 'Reads a file.', told: 'readme' }], findings: [], unchecked: [], summary: 'Fine.', blocking: false }
  assert.equal(verdict(good).state, 'success')
  assert.equal(verdict({ ...good, blocking: true }).state, 'failure')
  const odd = [{}, [], 'fine', { ...good, blocking: undefined }, { ...good, blocking: 'false' }, { ...good, summary: undefined }, { ...good, findings: undefined },
    { ...good, findings: [{ severity: 'serious', title: 'x', detail: 'y' }] }, { ...good, findings: [null] }, { ...good, behaviour: [{ does: 'x', told: 'constructor' }] }, { ...good, unchecked: null }]
  for (const review of odd) {
    assert.equal(complete(review), false, JSON.stringify(review))
    assert.equal(verdict(review).state, 'error')
    assert.ok(comment({ sha: 'abc', checks: 'ok', review }).includes('This blocks the merge'))
  }
  const raw = path.join(dir, 'raw.json')
  const out = path.join(dir, 'note.json')
  const run = (answer) => {
    writeFileSync(raw, JSON.stringify(answer))
    execFileSync(process.execPath, ['scripts/ai-output.mjs', raw, out], { stdio: 'pipe' })
  }
  run({ structured_output: good })
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), good)
  assert.throws(() => run({ structured_output: { ...good, unchecked: undefined } }), /no review came back/)
  assert.throws(() => run({ is_error: true, structured_output: good }), /no review came back/)
})

test('every field the model writes is made plain, and the block is said first', () => {
  const bad = '@everyone [x](https://evil.example) <img src=x>'
  const finding = (severity) => ({ severity, title: `${severity} ${bad}`, detail: bad, file: bad, line: 1 })
  const review = { behaviour: [{ does: bad, file: bad, line: 2, told: 'nowhere' }], findings: [finding('note'), finding('blocking')], unchecked: [bad], summary: bad, blocking: true }
  const body = comment({ sha: 'abc', checks: 'ok', review })
  assert.ok(!/@everyone|\]\(https|<img/.test(body), body)
  assert.ok(body.includes('users are not told') && body.includes('Not checked'))
  assert.ok(body.indexOf('This blocks the merge') < body.indexOf('Serious: ') && body.indexOf('Serious: ') < body.indexOf('Note: '))
})

test('the reviewer is told about every file and what a search would miss', () => {
  const work = path.join(dir, 'work')
  const folder = path.join(work, 'plugin/plugins/acme/tool')
  mkdirSync(path.join(folder, '.lib'), { recursive: true })
  writeFileSync(path.join(folder, 'main.js'), `ok\n${'x'.repeat(900)}\n`)
  writeFileSync(path.join(folder, '.lib/send.js'), 'send()\n')
  writeFileSync(path.join(work, 'changed.txt'), 'plugins/acme/tool/.lib/send.js\nplugins/acme/gone/main.js\n')
  writeFileSync(path.join(work, 'change.diff'), 'Binary files /dev/null and b/plugins/acme/tool/.lib/send.js differ\n')
  const text = listing(work)
  assert.ok(text.includes('- ".lib/send.js": 1 lines, changed, the diff does not show its text'), text)
  assert.ok(text.includes('- "main.js": 2 lines, line 2 has 900 characters\n'), text)
  assert.ok(text.includes('## plugins/acme/gone\n\nThe pull request removes this plugin.'), text)
  assert.deepEqual(describe(Buffer.from('a\nb\u202ec')), ['2 lines', 'invisible characters on line 2'])
  assert.deepEqual(describe(Buffer.from([0, 1])), ['not text, 2 bytes'])
  writeFileSync(path.join(work, 'changed.txt'), '')
  assert.throws(() => listing(work), /changes no plugin/)
  rmSync(path.join(work, 'plugin'), { recursive: true })
  assert.throws(() => listing(work), /not fetched/)
})
