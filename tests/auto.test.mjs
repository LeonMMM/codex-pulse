import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { claimAuto } from '../package/plugins/codex-pulse/lib/auto.mjs'

const originator = 'Codex Desktop'
const section = '[plugins."codex-pulse@pulse-local"]'
const config = section + '\nenabled = true\n'

function writeDb(path, sql, fill) {
  const db = new DatabaseSync(path)
  try {
    db.exec(sql)
    fill(db)
  } finally {
    db.close()
  }
}

// Every fixture gets its own empty home, settings tree, and simulated process environment.
async function fixture(t, options = {}) {
  const root = await mkdtemp(fileURLToPath(new URL('./.pulse-auto-', import.meta.url)))
  t.after(() => rm(root, { recursive: true, force: true }))
  const home = join(root, 'home'), store = join(root, 'settings')
  await Promise.all([mkdir(home), mkdir(store)])
  const now = Date.now()
  const id = randomUUID()
  const env = { CODEX_THREAD_ID: id, CODEX_INTERNAL_ORIGINATOR_OVERRIDE: originator }
  if (options.config !== null) await writeFile(join(home, 'config.toml'), options.config ?? config)
  if (options.settings !== null) {
    const settings = { enabled: true, since: now - (options.sinceAge ?? 60000), ...options.settings }
    await writeFile(join(store, 'auto.json'), options.invalidJSON ? '{bad' : JSON.stringify(settings))
  }
  if (options.state !== false) {
    writeDb(join(home, 'state_5.sqlite'), `
      CREATE TABLE threads (
        id TEXT PRIMARY KEY, originator TEXT, source TEXT, thread_source TEXT,
        created_at_ms INTEGER, agent_path TEXT, agent_role TEXT, attached_thread_parent_id TEXT
      )`, db => {
      const row = {
        id, originator, source: 'vscode', thread_source: 'user',
        created_at_ms: now - (options.age ?? 5000), agent_path: null,
        agent_role: null, attached_thread_parent_id: null, ...options.thread
      }
      db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...Object.values(row))
    })
  }
  if (options.history !== false) {
    writeDb(join(home, 'thread_history_1.sqlite'),
      'CREATE TABLE thread_turns (thread_id TEXT, turn_id TEXT)', db => {
        const insert = db.prepare('INSERT INTO thread_turns VALUES (?, ?)')
        for (let i = 0; i < (options.turns ?? 1); i++) insert.run(id, randomUUID())
        // Unrelated turns must not count against this thread.
        for (let i = 0; i < 3; i++) insert.run(randomUUID(), randomUUID())
      })
  }
  return { home, store, env, now }
}

test('one concurrent claim per new desktop chat, no credentials persisted', async t => {
  const context = await fixture(t)
  const sentinel = 'synthetic-' + randomUUID()
  context.env.OPENAI_API_KEY = sentinel
  context.env.CODEX_PULSE_URL = 'http://127.0.0.1:12345/#' + sentinel
  const claims = await Promise.all(Array.from({ length: 12 }, () => claimAuto(context)))
  assert.ok(claims.every(value => typeof value === 'boolean'))
  assert.equal(claims.filter(Boolean).length, 1)
  assert.equal(await claimAuto({ ...context, now: context.now + 1000 }), false)
  const files = await readdir(context.store, { recursive: true, withFileTypes: true })
  for (const entry of files) {
    assert.ok(!entry.name.includes(sentinel))
    if (entry.isFile()) {
      const data = await readFile(join(entry.parentPath, entry.name))
      assert.ok(!data.includes(sentinel))
    }
  }
})

test('a newly created main chat can be claimed before its first turn', async t => {
  const context = await fixture(t, {
    turns: 0, thread: { agent_path: '', agent_role: '', attached_thread_parent_id: '' }
  })
  assert.equal(await claimAuto(context), true)
})

test('both local opt-in and the correct enabled plugin section are required', async t => {
  const cases = {
    disabled: { settings: { enabled: false } },
    missingSettings: { settings: null },
    malformedSettings: { invalidJSON: true },
    missingConfig: { config: null },
    disabledPlugin: { config: section + '\nenabled = false\n[plugins."other"]\nenabled = true\n' },
    unrelatedPlugin: { config: '[plugins."other"]\nenabled = true\n' },
    commentedKey: { config: section + '\n# enabled = true\n' }
  }
  for (const [name, options] of Object.entries(cases)) {
    assert.equal(await claimAuto(await fixture(t, options)), false, name)
  }
})

test('threads created before opt-in and chats with history do not auto-open', async t => {
  assert.equal(await claimAuto(await fixture(t, { sinceAge: 1000 })), false)
  assert.equal(await claimAuto(await fixture(t, { turns: 2 })), false)
})

test('agent, attached, CLI and non-user threads cannot claim a panel', async t => {
  const cases = [
    { agent_path: '/root/child' },
    { agent_role: 'worker' },
    { attached_thread_parent_id: randomUUID() },
    { source: 'cli' },
    { originator: 'codex_cli_rs' },
    { thread_source: 'subagent' },
    { id: randomUUID() }
  ]
  for (const thread of cases) {
    assert.equal(await claimAuto(await fixture(t, { thread })), false, Object.keys(thread)[0])
  }
})

test('missing, malformed and CLI environment identities are ignored', async t => {
  const context = await fixture(t)
  for (const override of [
    { CODEX_THREAD_ID: '' }, { CODEX_THREAD_ID: 'not-a-uuid' },
    { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: '' }, { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: 'codex_cli_rs' }
  ]) {
    assert.equal(await claimAuto({ ...context, env: { ...context.env, ...override } }), false)
  }
  assert.equal(await claimAuto(context), true)
})

test('missing thread databases fail closed without creating database files', async t => {
  for (const options of [{ state: false }, { history: false }, { state: false, history: false }]) {
    const context = await fixture(t, options)
    const before = await readdir(context.home)
    assert.equal(await claimAuto(context), false)
    assert.deepEqual(await readdir(context.home), before)
  }
})
