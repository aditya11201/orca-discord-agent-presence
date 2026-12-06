import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL('../orca-plugin.json', import.meta.url)), 'utf8')
)
const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')
)

test('the manifest entry point exists in the committed plugin tree', () => {
  assert.ok(
    existsSync(fileURLToPath(new URL(`../${manifest.main}`, import.meta.url))),
    `${manifest.main} is missing: run \`npm run build\``
  )
})

test('capabilities include required worker access without terminal sending', () => {
  const declared = new Set(manifest.capabilities.map((entry) => entry.kind))
  for (const required of [
    'workspace:read',
    'agent:read',
    'storage:own',
    'settings:own',
    'notifications:show'
  ]) {
    assert.ok(declared.has(required), `missing capability: ${required}`)
  }
  assert.ok(!declared.has('terminal:send'))
})

test('no keybindings are contributed', () => {
  assert.deepEqual(manifest.contributes.keybindings ?? [], [])
})



test('package and plugin manifest versions agree', () => {
  assert.equal(pkg.version, manifest.version)
})


test('the shipped plugin has no runtime dependencies', async () => {
  const { readdirSync } = await import('node:fs')
  const { join } = await import('node:path')
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [])
  assert.deepEqual(Object.keys(pkg.optionalDependencies ?? {}), [])
  assert.deepEqual(Object.keys(pkg.peerDependencies ?? {}), [])

  const dist = fileURLToPath(new URL('../dist', import.meta.url))
  const files = readdirSync(dist, { recursive: true }).filter((file) => file.endsWith('.mjs'))
  assert.ok(files.length > 0)
  for (const file of files) {
    const source = readFileSync(join(dist, file), 'utf8')
    const specifiers = [...source.matchAll(/(?:\bfrom|\bimport\s*\(?|\)\s*\()\s*['"]([^'"]+)['"]/g)].map((match) => match[1])
    for (const specifier of specifiers) {
      assert.match(specifier, /^(?:node:|\.\.?\/)/, `${file} imports ${specifier}`)
    }
  }
})

test('built-in artwork is served from this repository or from Orca itself', async () => {
  const { DEFAULT_AGENT_IMAGE_SOURCES } = await import('../dist/lib/agent-identity.mjs')
  const { DEFAULT_LARGE_IMAGE } = await import('../dist/lib/presence-model.mjs')
  const own = manifest.repository.replace('https://github.com/', 'https://raw.githubusercontent.com/') + '/main/'
  const orca = 'https://raw.githubusercontent.com/stablyai/orca/main/'
  for (const url of [DEFAULT_LARGE_IMAGE, ...Object.values(DEFAULT_AGENT_IMAGE_SOURCES)]) {
    if (url.startsWith(own)) {
      const file = fileURLToPath(new URL(`../${url.slice(own.length)}`, import.meta.url))
      assert.ok(existsSync(file), `${url} points at a file this repository does not have`)
    } else {
      assert.ok(url.startsWith(orca), `${url} is served from neither this repository nor stablyai/orca`)
    }
  }
})
