import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  DEFAULT_AGENT_IMAGE_SOURCES,
  AGENT_STATE_FILE_NAME,
  readAgentIdentities,
  readAgentImages,
  resolveAgentImage,
  resolveAgentStateFile,
  resolveUserDataDir
} from '../dist/lib/agent-identity.mjs'

function writeStatusFile(dir, entries) {
  const hooks = join(dir, 'agent-hooks')
  mkdirSync(hooks, { recursive: true })
  writeFileSync(
    join(hooks, AGENT_STATE_FILE_NAME),
    JSON.stringify({ version: 2, entries }),
    'utf8'
  )
  return join(hooks, AGENT_STATE_FILE_NAME)
}

function row({ agent, source, presenceAgent, receivedAt, prompt }) {
  return {
    paneKey: 'pane-1',
    source: source ?? 'hook',
    ...(presenceAgent ? { agentPresence: { agent: presenceAgent } } : {}),
    worktreeId: 'wt-1',
    ...(prompt
      ? {
          payload: {
            state: 'done',
            prompt,
            lastAssistantMessage: 'a secret answer',
            agentType: agent,
            receivedAt
          }
        }
      : { payload: { state: 'done', agentType: agent, receivedAt } })
  }
}

test('resolveUserDataDir follows the platform conventions', () => {
  assert.equal(
    resolveUserDataDir('darwin', { HOME: '/Users/someone' }),
    '/Users/someone/Library/Application Support/Orca'
  )
  assert.equal(
    resolveUserDataDir('win32', { USERPROFILE: 'C:\\Users\\someone' }),
    'C:\\Users\\someone\\AppData\\Roaming\\Orca'
  )
  assert.equal(resolveUserDataDir('linux', { HOME: '/home/someone' }), '/home/someone/.config/Orca')
  assert.equal(
    resolveUserDataDir('linux', { HOME: '/home/someone', XDG_CONFIG_HOME: '/xdg' }),
    '/xdg/Orca'
  )
  assert.equal(resolveUserDataDir('darwin', {}), null)
})

test('resolveUserDataDir honours an absolute override', () => {
  assert.equal(resolveUserDataDir('darwin', { HOME: '/nope' }, '/custom/state'), '/custom/state')
  assert.equal(resolveUserDataDir('darwin', { HOME: '/home/x' }, 'relative'), '/home/x/Library/Application Support/Orca')
})

test('readAgentIdentities maps pane keys to the agent id', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-identity-'))
  writeStatusFile(dir, {
    'pane-1': row({ agent: 'opencode', receivedAt: 1000 }),
    'pane-2': row({ agent: 'omp', receivedAt: 2000, prompt: 'private prompt text' })
  })
  const identities = readAgentIdentities({ agentStateDir: dir })
  assert.deepEqual([...identities.entries()], [
    ['pane-1', { agent: 'opencode', receivedAt: 1000 }],
    ['pane-2', { agent: 'omp', receivedAt: 2000 }]
  ])
  const serialized = JSON.stringify(identities)
  assert.ok(!serialized.includes('private prompt text'))
  assert.ok(!serialized.includes('secret answer'))
})

test('reads agent identity from Orca SQLite status storage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-identity-db-'))
  mkdirSync(join(dir, 'agent-hooks'))
  const transcriptPath = join(dir, 'session.jsonl')
  writeFileSync(transcriptPath, JSON.stringify({
    type: 'custom', customType: 'tool_execution_start',
    timestamp: new Date(2000).toISOString(), data: { intent: 'Checking status' }
  }))
  const db = new DatabaseSync(join(dir, 'agent-hooks', 'last-status.db'))
  db.exec('CREATE TABLE rows (key TEXT PRIMARY KEY, seq INTEGER NOT NULL, value TEXT NOT NULL)')
  db.prepare('INSERT INTO rows VALUES (?, ?, ?)').run(
    'entry:pane-1', 1, JSON.stringify({
      paneKey: 'pane-1', payload: { agentType: 'omp', state: 'working', prompt: 'private prompt' },
      receivedAt: 2000, turnStartedAt: 1500, providerSession: { transcriptPath }
    })
  )
  db.close()
  const identities = readAgentIdentities({ agentStateDir: dir })
  assert.equal(identities.get('pane-1')?.agent, 'omp')
  assert.equal(identities.get('pane-1')?.progress, 'Checking status')
  assert.ok(!JSON.stringify([...identities]).includes('private prompt'))
})

test('readAgentIdentities falls back to source and agentPresence.agent', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-identity-'))
  writeStatusFile(dir, {
    'pane-1': row({ agent: undefined, source: 'claude' }),
    'pane-2': row({ agent: undefined, source: 'hook', presenceAgent: 'codex' })
  })
  const identities = readAgentIdentities({ agentStateDir: dir })
  assert.equal(identities.get('pane-1')?.agent, 'claude')
  assert.equal(identities.get('pane-2')?.agent, 'codex')
})

test('readAgentIdentities degrades to empty on every failure mode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-identity-'))
  assert.equal(readAgentIdentities({ agentStateDir: dir }).size, 0)
  writeStatusFile(dir, {}) && writeFileSync(join(dir, 'agent-hooks', AGENT_STATE_FILE_NAME), '{oops')
  assert.equal(readAgentIdentities({ agentStateDir: dir }).size, 0)
  const big = mkdtempSync(join(tmpdir(), 'agent-identity-'))
  writeStatusFile(big, {})
  writeFileSync(join(big, 'agent-hooks', AGENT_STATE_FILE_NAME), 'x'.repeat(64), 'utf8')
  assert.equal(readAgentIdentities({ agentStateDir: big, maxBytes: 32 }).size, 0)
  const blank = mkdtempSync(join(tmpdir(), 'agent-identity-'))
  writeStatusFile(blank, { 'pane-1': { payload: { state: 'done' } } })
  assert.equal(readAgentIdentities({ agentStateDir: blank }).size, 0)
})

test('readAgentIdentities caps the number of rows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-identity-'))
  const entries = {}
  for (let i = 0; i < 20; i++) {
    entries[`pane-${i}`] = row({ agent: 'opencode', receivedAt: i })
  }
  writeStatusFile(dir, entries)
  const identities = readAgentIdentities({ agentStateDir: dir, maxEntries: 5 })
  assert.equal(identities.size, 5)
})

test('resolveAgentImage prefers the override, then the built-in source, then the fallback', () => {
  const agentImages = { omp: 'https://example.com/my-omp.png' }
  assert.equal(
    resolveAgentImage('omp', { agentImages, fallbackImage: 'orca' }).key,
    'https://example.com/my-omp.png'
  )
  assert.equal(
    resolveAgentImage('opencode', { agentImages, fallbackImage: 'orca' }).key,
    DEFAULT_AGENT_IMAGE_SOURCES['opencode']
  )
  assert.deepEqual(resolveAgentImage('some-new-agent', { agentImages, fallbackImage: 'orca' }), {
    key: 'orca',
    text: 'some-new-agent'
  })
})

test('unconfigured OMP uses the animated built-in artwork and explicit overrides still win', () => {
  const animatedImage =
    'https://raw.githubusercontent.com/aditya11201/orca-discord-agent-presence/main/assets/omp-tetris-transparent.webp'
  const override = 'https://example.com/my-omp.png'

  assert.equal(
    resolveAgentImage('omp', {}).key,
    animatedImage
  )
  assert.equal(
    resolveAgentImage('omp', { agentImages: { omp: override } }).key,
    override
  )
})

test('Claude Code uses the animated built-in artwork and is named Claude Code', () => {
  const image = resolveAgentImage('claude', {})
  assert.equal(
    image.key,
    'https://raw.githubusercontent.com/aditya11201/orca-discord-agent-presence/main/assets/claude-code.webp'
  )
  assert.equal(image.text, 'Claude Code')
})

test('Antigravity bots and chats publish the built-in Antigravity artwork', () => {
  const image = resolveAgentImage('antigravity', {})
  assert.equal(
    image.key,
    'https://raw.githubusercontent.com/aditya11201/orca-discord-agent-presence/main/assets/antigravity-gradient-smaller.webp'
  )
  assert.equal(image.text, 'Antigravity')
})

test('a rejected override falls through to the next source', () => {
  assert.equal(
    resolveAgentImage('omp', { agentImages: { omp: '/tmp/logo.png' } }).key,
    DEFAULT_AGENT_IMAGE_SOURCES['omp']
  )
  assert.equal(
    resolveAgentImage('omp', { agentImages: { omp: 'https://example.com/logo.svg' } }).key,
    DEFAULT_AGENT_IMAGE_SOURCES['omp']
  )
  assert.deepEqual(
    resolveAgentImage('shepherd', { agentImages: { shepherd: '/tmp/x.png' }, fallbackImage: 'orca' }),
    { key: 'orca', text: 'shepherd' }
  )
})

test('readAgentImages keeps only usable entries', () => {
  assert.deepEqual(
    readAgentImages({
      omp: 'https://example.com/omp.png',
      opencode: 'my-asset',
      claude: 'https://example.com/claude.svg',
      broken: 42,
      nested: { deep: 'https://example.com/x.png' }
    }),
    { omp: 'https://example.com/omp.png', opencode: 'my-asset' }
  )
})

test('resolveAgentStateFile joins the host state path', () => {
  assert.equal(resolveAgentStateFile('/custom'), join('/custom', 'agent-hooks', 'last-status.json'))
  const home = process.env['HOME']
  if (process.platform === 'darwin' && typeof home === 'string' && home) {
    assert.equal(
      resolveAgentStateFile(undefined),
      join(home, 'Library', 'Application Support', 'Orca', 'agent-hooks', 'last-status.json')
    )
  }
})

test('every built-in image source is an https image url', () => {
  for (const [agent, url] of Object.entries(DEFAULT_AGENT_IMAGE_SOURCES)) {
    assert.match(url, /^https:\/\/\S+\.(?:png|jpe?g|gif|webp)$/i, `${agent} -> ${url}`)
  }
})

test('OMP progress comes only from fresh tool markers in its linked session', async () => {
  const { rmSync } = await import('node:fs')
  const dir = mkdtempSync(join(tmpdir(), 'omp-progress-'))
  try {
    const transcriptPath = join(dir, 'session.jsonl')
    const marker = (time, intent) => JSON.stringify({
      type: 'custom', customType: 'tool_execution_start',
      timestamp: new Date(time).toISOString(), data: { intent, args: { secret: 'PRIVATE' } }
    })
    writeFileSync(transcriptPath, [
      JSON.stringify({ type: 'message', message: { prompt: 'PRIVATE'.repeat(30000) } }),
      marker(1000, 'Old turn label'),
      marker(2000, '\u001b[31mChecking ep\u001b[0m\nGKE deployment state'),
      '{"incomplete":'
    ].join('\n'))
    const entry = {
      payload: { agentType: 'omp', state: 'working', prompt: 'PRIVATE' },
      receivedAt: 2100, turnStartedAt: 1500, providerSession: { transcriptPath }
    }
    writeStatusFile(dir, { pane: entry })
    const read = () => readAgentIdentities({ agentStateDir: dir }).get('pane')
    assert.equal(read().progress, 'Checking ep GKE deployment state')
    assert.doesNotMatch(JSON.stringify(read()), /PRIVATE|args|prompt/)
    writeFileSync(transcriptPath, marker(2500, 'Checking ' + '🚀'.repeat(80)))
    assert.equal(Array.from(read().progress).length, 64)
    assert.ok(read().progress.endsWith('...'))
    entry.turnStartedAt = 3000
    writeStatusFile(dir, { pane: entry })
    assert.equal(read().progress, undefined)
    entry.turnStartedAt = 1500
    for (const state of ['done', 'waiting', 'blocked']) {
      entry.payload.state = state
      writeStatusFile(dir, { pane: entry })
      assert.equal(read().progress, undefined)
    }
    entry.payload.state = 'working'
    entry.payload.agentType = 'opencode2'
    writeStatusFile(dir, { pane: entry })
    assert.equal(read().progress, undefined)
    entry.payload.agentType = 'omp'
    entry.providerSession.transcriptPath = join(dir, 'missing.jsonl')
    writeStatusFile(dir, { pane: entry })
    assert.equal(read().progress, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('OpenCode progress comes from the running tool title in its session store', async () => {
  const { rmSync } = await import('node:fs')
  const dir = mkdtempSync(join(tmpdir(), 'opencode-progress-'))
  try {
    const openCodeDbPath = join(dir, 'opencode.db')
    const oc = new DatabaseSync(openCodeDbPath)
    oc.exec(`CREATE TABLE session_part (
      message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL,
      type TEXT NOT NULL, call_id TEXT, time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL, data TEXT NOT NULL,
      PRIMARY KEY (message_id, ordinal))`)
    const insert = oc.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    const tool = (state) => JSON.stringify({ type: 'tool', name: 'bash', state })
    insert.run('msg_1', 'ses_x', 1, 'tool', 'c1', 1000, 1000,
      tool({ status: 'completed', metadata: { title: 'Old turn command' } }))
    insert.run('msg_2', 'ses_x', 1, 'tool', 'c2', 2000, 2000,
      tool({ status: 'running', input: { command: 'PRIVATE' }, metadata: { title: 'Checking ep GKE deployment state' } }))
    oc.close()
    const entry = {
      paneKey: 'pane', payload: { agentType: 'opencode', state: 'working', prompt: 'PRIVATE' },
      receivedAt: 2100, turnStartedAt: 1500, providerSession: { key: 'session_id', id: 'ses_x' }
    }
    writeStatusFile(dir, { pane: entry })
    const read = () => readAgentIdentities({ agentStateDir: dir, openCodeDbPath }).get('pane')
    assert.equal(read().progress, 'Checking ep GKE deployment state')
    assert.doesNotMatch(JSON.stringify(read()), /PRIVATE|command|prompt/)

    entry.turnStartedAt = 3000
    writeStatusFile(dir, { pane: entry })
    assert.equal(read().progress, undefined)
    entry.turnStartedAt = 1500
    writeStatusFile(dir, { pane: entry })

    const long = new DatabaseSync(openCodeDbPath)
    long.prepare('UPDATE session_part SET data = ? WHERE message_id = ?').run(
      tool({ status: 'running', metadata: { title: 'Checking ' + '🚀'.repeat(80) } }), 'msg_2')
    long.close()
    assert.equal(Array.from(read().progress).length, 64)
    assert.ok(read().progress.endsWith('...'))

    const noTitle = new DatabaseSync(openCodeDbPath)
    noTitle.prepare('UPDATE session_part SET data = ? WHERE message_id = ?').run(
      tool({ status: 'running', input: { command: 'PRIVATE' } }), 'msg_2')
    noTitle.close()
    assert.equal(read().progress, undefined)

    entry.payload.state = 'done'
    writeStatusFile(dir, { pane: entry })
    assert.equal(read().progress, undefined)
    entry.payload.state = 'working'
    writeStatusFile(dir, { pane: entry })
    assert.equal(readAgentIdentities({ agentStateDir: dir, openCodeDbPath: join(dir, 'missing.db') }).get('pane').progress, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('OMP progress reads a 128 KiB tail that starts inside a multi-byte character', async (t) => {
  const { rmSync } = await import('node:fs')
  const dir = mkdtempSync(join(tmpdir(), 'omp-tail-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const transcriptPath = join(dir, 'session.jsonl')
  const marker = (time, intent) => JSON.stringify({
    type: 'custom', customType: 'tool_execution_start', timestamp: new Date(time).toISOString(), data: { intent }
  })
  const filler = (pad) => JSON.stringify({ type: 'message', text: 'a'.repeat(pad) + 'é'.repeat(2_000) })
  const head = Array.from({ length: 40 }, () => filler(0))
  const cut = marker(4000, '🚀'.repeat(25_000))
  const tail = (pad) => [marker(2000, 'Fresh label'), filler(pad),
    ...Array.from({ length: 14 }, () => filler(0)), marker(1000, 'Old turn label')]

  let content
  let offset
  for (let pad = 0; pad < 4; pad += 1) {
    content = Buffer.from([...head, cut, ...tail(pad)].join('\n'), 'utf8')
    offset = content.length - 128 * 1024
    if ((content[offset] & 0xc0) === 0x80) break
  }
  const cutStart = Buffer.byteLength([...head, ''].join('\n'))
  assert.ok(content.length > 290 * 1024, `transcript is ${content.length} bytes`)
  assert.equal(content[offset] & 0xc0, 0x80, 'the tail must start on a UTF-8 continuation byte')
  assert.ok(offset > cutStart && offset < cutStart + Buffer.byteLength(cut), 'the cut must land in the fresh marker line')
  writeFileSync(transcriptPath, content)

  const entry = {
    payload: { agentType: 'omp', state: 'working' },
    receivedAt: 5000, turnStartedAt: 1500, providerSession: { transcriptPath }
  }
  writeStatusFile(dir, { pane: entry })
  const read = () => readAgentIdentities({ agentStateDir: dir }).get('pane')
  assert.equal(read().agent, 'omp')
  assert.equal(read().progress, 'Fresh label')

  entry.turnStartedAt = 2500
  writeStatusFile(dir, { pane: entry })
  assert.equal(read().agent, 'omp')
  assert.equal(read().progress, undefined, 'stale markers and the cut line must not surface')
})

// Synthetic Claude Code transcript fixtures. Timestamps are ISO strings, as the OMP fixtures use.
const at = (ms) => new Date(ms).toISOString()
const toolUse = (time, id, name, extra = {}) => ({
  type: 'assistant', timestamp: at(time), ...extra,
  message: { content: [{ type: 'tool_use', id, name, input: { command: 'PRIVATE' } }] }
})
const toolResult = (time, id) => ({
  type: 'user', timestamp: at(time),
  message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'PRIVATE output' }] }
})
const claudeEntry = (transcriptPath, overrides = {}) => ({
  payload: { agentType: 'claude', state: 'working' },
  receivedAt: 3000, turnStartedAt: 1500, providerSession: { transcriptPath }, ...overrides
})
function writeClaudeTranscript(dir, lines, name = 'claude-session.jsonl') {
  const transcriptPath = join(dir, name)
  writeFileSync(transcriptPath, lines.map((line) => JSON.stringify(line)).join('\n'))
  return transcriptPath
}

test('Claude Code progress names the pending Bash tool and never surfaces transcript text', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'claude-progress-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const transcriptPath = writeClaudeTranscript(dir, [
    { type: 'user', timestamp: at(1000), message: { content: 'PRIVATE prompt' } },
    toolUse(1600, 'toolu_0', 'Read'),
    toolResult(1700, 'toolu_0'),
    { type: 'last-prompt', timestamp: at(1800), lastPrompt: 'PRIVATE last prompt' },
    { type: 'ai-title', timestamp: at(1800), aiTitle: 'PRIVATE title' },
    { type: 'assistant', timestamp: at(1900), message: { content: [{ type: 'text', text: 'PRIVATE reply' }] } },
    toolUse(2000, 'toolu_1', 'Bash')
  ])
  writeStatusFile(dir, { pane: claudeEntry(transcriptPath) })
  const identity = readAgentIdentities({ agentStateDir: dir }).get('pane')
  assert.equal(identity.agent, 'claude')
  assert.equal(identity.progress, 'Running command')
  assert.doesNotMatch(JSON.stringify(identity), /PRIVATE/)
})

test('Claude Code progress maps each allowlisted built-in tool and nothing else', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'claude-map-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const mapping = [
    ['Bash', 'Running command'], ['Read', 'Reading file'], ['Write', 'Editing file'],
    ['Edit', 'Editing file'], ['Grep', 'Searching files'], ['Glob', 'Searching files']
  ]
  for (const [name, label] of mapping) {
    const transcriptPath = writeClaudeTranscript(dir, [toolUse(2000, 'toolu_1', name)])
    writeStatusFile(dir, { pane: claudeEntry(transcriptPath) })
    assert.equal(readAgentIdentities({ agentStateDir: dir }).get('pane').progress, label, name)
  }
})

test('Claude Code progress is undefined unless a built-in tool is pending in this turn', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'claude-undefined-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'claude-session.jsonl')
  const cases = {
    'tool_use already has a tool_result': {
      lines: [toolUse(2000, 'toolu_1', 'Bash'), toolResult(2100, 'toolu_1')]
    },
    'state is not working': {
      lines: [toolUse(2000, 'toolu_1', 'Bash')], entry: { payload: { agentType: 'claude', state: 'done' } }
    },
    'turnStartedAt is missing': {
      lines: [toolUse(2000, 'toolu_1', 'Bash')], entry: { turnStartedAt: undefined }
    },
    'transcript path is relative': {
      lines: [toolUse(2000, 'toolu_1', 'Bash')], entry: { providerSession: { transcriptPath: 'claude-session.jsonl' } }
    },
    'transcript path is not .jsonl': {
      lines: [toolUse(2000, 'toolu_1', 'Bash')], file: 'session.json'
    },
    'transcript is malformed JSON': {
      raw: '{"type":"assistant","timestamp":'
    },
    'tool name is not allowlisted': {
      lines: [toolUse(2000, 'toolu_1', 'WebSearch')]
    },
    'tool name is an MCP tool': {
      lines: [toolUse(2000, 'toolu_1', 'mcp__github__search_code')]
    },
    'tool name is an Object prototype key': {
      lines: [toolUse(2000, 'toolu_1', 'constructor')]
    },
    'last pending tool is an MCP tool': {
      lines: [toolUse(2000, 'toolu_1', 'Bash'), toolUse(2100, 'toolu_2', 'mcp__x__y')]
    },
    'record is a sidechain': {
      lines: [toolUse(2000, 'toolu_1', 'Bash', { isSidechain: true })]
    },
    'tool_use is before the turn started': {
      lines: [toolUse(1000, 'toolu_1', 'Bash')]
    },
    'only last-prompt and ai-title records exist': {
      lines: [
        { type: 'last-prompt', timestamp: at(2000), lastPrompt: 'PRIVATE' },
        { type: 'ai-title', timestamp: at(2000), aiTitle: 'PRIVATE' }
      ]
    }
  }
  for (const [name, spec] of Object.entries(cases)) {
    if (spec.raw !== undefined) writeFileSync(path, spec.raw)
    else writeClaudeTranscript(dir, spec.lines, spec.file ?? 'claude-session.jsonl')
    const transcriptPath = spec.file ? join(dir, spec.file) : path
    const entry = claudeEntry(transcriptPath, spec.entry ?? {})
    writeStatusFile(dir, { pane: entry })
    assert.equal(readAgentIdentities({ agentStateDir: dir }).get('pane').progress, undefined, name)
  }
})

test('Claude Code progress reads a tool_use that sits in the last 128 KiB of a larger transcript', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'claude-tail-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const filler = { type: 'progress', timestamp: at(1000), data: 'a'.repeat(1000) }
  const transcriptPath = writeClaudeTranscript(dir, [
    ...Array.from({ length: 300 }, () => filler),
    toolUse(2000, 'toolu_9', 'Grep')
  ])
  assert.ok(statSync(transcriptPath).size > 128 * 1024)
  writeStatusFile(dir, { pane: claudeEntry(transcriptPath) })
  assert.equal(readAgentIdentities({ agentStateDir: dir }).get('pane').progress, 'Searching files')
})
