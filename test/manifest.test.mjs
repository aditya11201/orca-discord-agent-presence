import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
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

const MARKETPLACE_DIR = 'assets/marketplace/'
const MAX_MARKETPLACE_BUDGET = 2_000_000
const marketplaceImages = [
  { label: 'icon', path: manifest.icon, maxBytes: 256_000, minWidth: 128, minHeight: 128, square: true },
  { label: 'cover', path: manifest.cover?.path, maxBytes: 1_000_000, minWidth: 800, minHeight: 500 },
  ...(manifest.screenshots ?? []).map((shot, index) => ({
    label: `screenshot ${index + 1}`,
    path: shot.path,
    maxBytes: 1_500_000,
    minWidth: 1280,
    minHeight: 800
  }))
]

function imageHeader(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    let width = 0
    let height = 0
    let animated = false
    for (let offset = 8; offset + 8 <= buf.length;) {
      const type = buf.toString('ascii', offset + 4, offset + 8)
      const size = buf.readUInt32BE(offset)
      if (type === 'IHDR') {
        width = buf.readUInt32BE(offset + 8)
        height = buf.readUInt32BE(offset + 12)
      }
      if (type === 'acTL') animated = true
      offset += 12 + size
    }
    return { format: 'PNG', width, height, animated }
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buf.toString('ascii', 12, 16)
    if (kind === 'VP8X') {
      return {
        format: 'WEBP',
        width: buf.readUIntLE(24, 3) + 1,
        height: buf.readUIntLE(27, 3) + 1,
        animated: Boolean(buf[20] & 0x02)
      }
    }
    if (kind === 'VP8L') {
      const [b0, b1, b2, b3] = [buf[21], buf[22], buf[23], buf[24]]
      return {
        format: 'WEBP',
        width: 1 + (((b1 & 0x3f) << 8) | b0),
        height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
        animated: false
      }
    }
    if (kind === 'VP8 ') {
      return { format: 'WEBP', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, animated: false }
    }
  }
  return { format: 'unknown', width: 0, height: 0, animated: false }
}

function marketplaceFile(path) {
  return fileURLToPath(new URL(`../${path}`, import.meta.url))
}

test('marketplace image paths stay inside assets/marketplace and exist', () => {
  for (const image of marketplaceImages) {
    assert.ok(image.path, `${image.label} path is missing`)
    assert.ok(image.path.startsWith(MARKETPLACE_DIR), `${image.label} is outside ${MARKETPLACE_DIR}: ${image.path}`)
    assert.ok(!image.path.split('/').includes('..'), `${image.label} has a .. segment: ${image.path}`)
    assert.ok(existsSync(marketplaceFile(image.path)), `${image.label} file is missing: ${image.path}`)
  }
})

test('marketplace images are static PNG or WebP files', () => {
  for (const image of marketplaceImages) {
    const header = imageHeader(readFileSync(marketplaceFile(image.path)))
    assert.ok(['PNG', 'WEBP'].includes(header.format), `${image.label} is ${header.format}`)
    assert.equal(header.animated, false, `${image.label} is animated`)
    assert.ok(header.width > 0 && header.height > 0, `${image.label} has no readable size`)
  }
})

test('marketplace images meet the minimum pixel size and the file size cap', () => {
  for (const image of marketplaceImages) {
    const file = marketplaceFile(image.path)
    const header = imageHeader(readFileSync(file))
    const bytes = statSync(file).size
    assert.ok(header.width >= image.minWidth && header.height >= image.minHeight,
      `${image.label} is ${header.width}x${header.height}`)
    if (image.square) assert.equal(header.width, header.height, `${image.label} is not square`)
    assert.ok(bytes <= image.maxBytes, `${image.label} is ${bytes} bytes, cap ${image.maxBytes}`)
  }
})

test('marketplace screenshots: at most six, 8 MB in total or less', () => {
  const shots = manifest.screenshots ?? []
  assert.ok(shots.length <= 6, `${shots.length} screenshots`)
  const total = shots.reduce((sum, shot) => sum + statSync(marketplaceFile(shot.path)).size, 0)
  assert.ok(total <= 8_000_000, `screenshots total ${total} bytes`)
})

test('marketplace images have alt text, and captions and screenshot alt stay within limits', () => {
  assert.ok(manifest.cover?.alt?.trim(), 'cover alt is empty')
  for (const [index, shot] of (manifest.screenshots ?? []).entries()) {
    assert.ok(shot.alt?.trim(), `screenshot ${index + 1} alt is empty`)
    assert.ok(shot.alt.length <= 160, `screenshot ${index + 1} alt is ${shot.alt.length} characters`)
    if (shot.caption !== undefined) {
      assert.ok(shot.caption.length <= 120, `screenshot ${index + 1} caption is ${shot.caption.length} characters`)
    }
  }
})

test('all files in assets/marketplace fit the 2 MB budget', async () => {
  const { readdirSync, statSync: stat } = await import('node:fs')
  const dir = marketplaceFile(MARKETPLACE_DIR)
  const total = readdirSync(dir).reduce((sum, name) => sum + stat(`${dir}${name}`).size, 0)
  assert.ok(total <= MAX_MARKETPLACE_BUDGET, `assets/marketplace is ${total} bytes`)
})
