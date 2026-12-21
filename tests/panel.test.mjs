import test from 'node:test'
import assert from 'node:assert/strict'
import { ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

test('embedded sidebar serves authenticated local data and refuses native window controls', async t => {
  const empty = await mkdtemp(fileURLToPath(new URL('./.pulse-panel-', import.meta.url)))
  t.after(() => rm(empty, { recursive: true, force: true }))
  for (const key of ['CODEX_HOME', 'LOCALAPPDATA', 'SystemRoot', 'CODEX_THREAD_ID']) {
    const old = process.env[key]
    t.after(() => {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    })
    if (key === 'CODEX_THREAD_ID') delete process.env[key]
    else process.env[key] = empty
  }
  // Prevent real PowerShell or browser launches even if the route regresses.
  const spawn = t.mock.method(ChildProcess.prototype, 'spawn', () => {
    throw new Error('Unexpected child process in embedded panel mode')
  })
  const { start } = await import('../package/plugins/codex-pulse/pulse.mjs')
  const { server, url } = await start({ quiet: true, embedded: true, mode: 'side' })
  t.after(() => new Promise(resolve => server.close(resolve)))
  const { origin, hash } = new URL(url)
  assert.equal(origin, 'http://127.0.0.1:' + server.address().port)
  assert.ok(hash.length > 1)
  const headers = { Authorization: 'Bearer ' + hash.slice(1), Origin: origin }
  const post = action => fetch(origin + '/window?action=' + action, { method: 'POST', headers })
  assert.equal((await post('unknown')).status, 403)
  const page = await fetch(origin + '/')
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.match(html, /data-embedded="true"/)
  assert.match(html, /data-mode="side"/)
  assert.ok(!html.includes(hash.slice(1)))
  assert.equal((await fetch(origin + '/api')).status, 403)
  assert.equal((await fetch(origin + '/live')).status, 403)
  const abort = new AbortController()
  try {
    const stream = await fetch(origin + '/live', { headers, signal: abort.signal })
    assert.match(stream.headers.get('content-type'), /text\/event-stream/)
    const chunk = await stream.body.getReader().read()
    assert.match(new TextDecoder().decode(chunk.value), /connected/)
  } finally {
    abort.abort()
  }
  const response = await fetch(origin + '/api', { headers })
  assert.equal(response.status, 200)
  const data = await response.json()
  assert.equal(data.embedded, true)
  assert.deepEqual(data.sessions, [])
  for (const action of ['pin', 'unpin', 'overview', 'side', 'mini']) {
    assert.equal((await post(action)).status, 403, action)
  }
  assert.equal(spawn.mock.callCount(), 0)
})
