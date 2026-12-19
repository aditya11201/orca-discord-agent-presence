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

test('the default large image is an animated 512 x 512 WebP with alpha', async () => {
  // Size cap is 1835008 bytes (1.75 MiB): raised on owner request for the smoother 50 fps animation, see CHANGELOG.
  const { DEFAULT_LARGE_IMAGE } = await import('../dist/lib/presence-model.mjs')
  const own = manifest.repository.replace('https://github.com/', 'https://raw.githubusercontent.com/') + '/main/'
  assert.equal(DEFAULT_LARGE_IMAGE, `${own}assets/idle-logo.webp`)

  const buf = readFileSync(fileURLToPath(new URL('../assets/idle-logo.webp', import.meta.url)))
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF')
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP')
  assert.equal(buf.toString('ascii', 12, 16), 'VP8X')
  const flags = buf[20]
  assert.ok(flags & 0x02, 'animation flag is set')
  assert.ok(flags & 0x10, 'alpha flag is set')
  assert.equal(buf.readUIntLE(24, 3) + 1, 512, 'canvas width')
  assert.equal(buf.readUIntLE(27, 3) + 1, 512, 'canvas height')
  assert.ok(buf.length <= 1835008, `idle logo is ${buf.length} bytes`)
})

test('the idle logo loop lasts 5400 ms and runs at 50 fps, not 10 fps', () => {
  // Reads each ANMF frame duration (24-bit little-endian at ANMF payload bytes 12 to 14).
  const buf = readFileSync(fileURLToPath(new URL('../assets/idle-logo.webp', import.meta.url)))
  const durations = []
  let offset = 12
  while (offset + 8 <= buf.length) {
    const type = buf.toString('ascii', offset, offset + 4)
    const size = buf.readUInt32LE(offset + 4)
    if (type === 'ANMF') durations.push(buf.readUIntLE(offset + 8 + 12, 3))
    offset += 8 + size + (size % 2)
  }
  const total = durations.reduce((sum, d) => sum + d, 0)
  assert.equal(total, 5400, 'loop duration in ms')
  // Shortest frames (34 ms or less) must be at least 60 percent of the 167 moving frames at 50 fps (100.2, rounded up to 101). A 10 fps file has none, so it fails.
  const shortFrames = durations.filter((d) => d <= 34).length
  assert.ok(shortFrames >= 101, `only ${shortFrames} frames are 34 ms or shorter`)
})
