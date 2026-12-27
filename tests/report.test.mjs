import test from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { estimate, gitBranch, report } from '../package/plugins/codex-pulse/lib/report.mjs'

const day = 86_400_000
const now = +new Date(2026, 6, 20, 12)
const model = 'gpt-6.3-astra'
const event = (id, t, fields = {}) => ({
  id, t, model, input: 100, cached: 40, output: 10, total: 110, reasoning: 3, ...fields
})
const session = (id, fields = {}) => ({
  id, account: 'a', source: 'desktop', cwd: 'sample', updated: now, start: now - day,
  status: 'completed', model, events: [], limits: [], plan: [], tools: {}, ...fields
})
const snapshot = (sessions, options) => report({ sessions, demo: true }, options, now)
const limit = (minutes, used, reset, t = now - 1000) => ({ minutes, used, reset, t })

async function scratch(t) {
  const dir = await mkdtemp(fileURLToPath(new URL('./.pulse-report-', import.meta.url)))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('prices count each input bucket once, support dated names, and flag missing rates', () => {
  const e = { model: 'GPT-6.3-ASTRA-2026-12-11', input: 1000, cached: 500, cacheWrite: 100, output: 50 }
  assert.equal(estimate(e), (400 * 8 + 500 * .4 + 100 * 10 + 50 * 40) / 1e6)
  assert.equal(estimate({ ...e, model: 'unknown' }), null)
  assert.equal(estimate({ ...e, model: 'gpt-5.3-codex' }), null)
  assert.equal(estimate({ ...e, model: 'gpt-5.6-luna' }), (400 * .2 + 500 * .02 + 100 * .25 + 50 * 1.2) / 1e6)
})

test('long pricing applies to the whole request only above 272000 input tokens', () => {
  const e = { model, input: 272000, cached: 72000, output: 1000 }
  assert.equal(estimate(e), (200000 * 8 + 72000 * .4 + 1000 * 40) / 1e6)
  assert.equal(estimate({ ...e, input: 272001 }), (200001 * 16 + 72000 * .8 + 1000 * 60) / 1e6)
  assert.equal(estimate({ ...e, model: 'gpt-5.3-codex', input: 272001 }),
    (200001 * 1.75 + 72000 * .175 + 1000 * 14) / 1e6)
})

test('weekly quota window uses its reset boundary, independent of the five-hour bucket', async () => {
  const start = now - 2 * day
  const s = session('active', {
    limits: [
      limit(10080, 55, start + 7 * day),
      limit(300, 32, now + 5000),
      limit(10080, 44, now + day, now - 5000),
      limit(10080, 97, now + day, now + day)
    ],
    events: [event('old', start - 1), event('first', start), event('last', now), event('later', now + 1)]
  })
  const r = await snapshot([s])
  assert.equal(r.weekFallback, false)
  assert.equal(r.start, start)
  assert.equal(r.first, start)
  assert.deepEqual(r.limits.map(q => q.used), [32, 55])
  assert.equal(r.metrics.count, 2)
  assert.equal(r.tiles[0].count, 1)
  assert.equal(r.tiles.at(-1).count, 1)
  assert.equal(r.days.flatMap(d => d.hours).reduce((a, b) => a + b, 0), 2)
})

test('missing or expired resets fall back to the last seven days', async () => {
  for (const limits of [[], [limit(10080, 1, null)], [limit(10080, 55, now)], [limit(10080, 4, now + 9 * day)]]) {
    const r = await snapshot([session('no-window', { limits })])
    assert.equal(r.weekFallback, true)
    assert.equal(r.start, now - 7 * day)
    assert.ok(r.days.length <= 9)
    assert.equal(r.limits[0], null)
  }
})

test('calendar today differs from rolling windows; no data leaves rates unavailable', async () => {
  const midnight = +new Date(2026, 6, 20)
  for (const [period, start] of [['today', midnight], ['24h', now - day], ['7d', now - 7 * day], ['30d', now - 30 * day]]) {
    const r = await snapshot([], { period })
    assert.equal(r.start, start)
    assert.equal(r.focus, null)
    assert.equal(r.metrics.cost, null)
    assert.equal(r.metrics.hit, null)
    assert.equal(r.metrics.ttft, null)
    assert.deepEqual(r.limits, [null, null])
  }
})

test('source, account and pinned thread selection keep quota and agents within the right account', async () => {
  const sessions = [
    session('one', { updated: now - 200, events: [event('d', now)], limits: [limit(10080, 75, now + day)] }),
    session('sub', { parent: 'one', nickname: 'Worker', source: 'agent', events: [event('s', now)] }),
    session('two', { account: 'b', source: 'cli', events: [event('c', now)], limits: [limit(10080, 22, now + day)] })
  ]
  const latest = await snapshot(sessions)
  assert.equal(latest.account, 'b')
  assert.equal(latest.metrics.count, 1)
  assert.equal(latest.limits[1].used, 22)
  const pinned = await snapshot(sessions, { threadId: 'one' })
  assert.equal(pinned.metrics.count, 2)
  assert.equal(pinned.limits[1].used, 75)
  assert.deepEqual(pinned.focus.agents.map(a => a.name), ['Worker'])
  const all = await snapshot(sessions, { account: 'all', session: pinned.focus.key })
  assert.equal(all.metrics.count, 3)
  assert.equal(all.limits[1].used, 75)
  const selected = await snapshot(sessions, { account: 'all', source: 'agent' })
  assert.equal(selected.metrics.count, 1)
  assert.equal(selected.active, 1)
  const none = await snapshot(sessions, { account: 'a', source: 'cli' })
  assert.equal(none.metrics.count, 0)
})

test('duplicate responses are counted once; hit rate is token-weighted, TTFT only uses timed events', async () => {
  const shared = event('shared', now - 5000, { duration: 500, elapsed: 5000, ttft: 1400 })
  const r = await snapshot([
    session('thread', { events: [shared, event('new', now, { input: 900, cached: 800, total: 910, elapsed: 1000 })] }),
    session('fork', { events: [shared, event('unknown', now - 1000, { model: 'unpriced', ttft: 600 })] })
  ])
  assert.equal(r.metrics.count, 3)
  assert.equal(r.metrics.total, 1130)
  assert.equal(r.metrics.hit, 80)
  assert.equal(r.metrics.ttft, 1000)
  assert.equal(r.metrics.priced, 2)
  assert.equal(r.models[0].name, model)
  assert.equal(r.models[1].cost, null)
  assert.equal(r.metrics.cost, r.models[0].cost)
  assert.deepEqual(r.chart.map(x => x.speed), [20, null, 10])
})

test('model health uses completed and failed turns in view, excluding cancelled and stale outcomes', async () => {
  const other = 'gpt-5.6-luna'
  const r = await snapshot([session('health', {
    events: [event('a', now - 100), event('b', now - 1, { model: other })],
    outcomes: [
      { t: now - 1, model, status: 'completed' }, { t: now, model, status: 'failed' },
      { t: now, model, status: 'aborted' }, { t: now - day - 1, model, status: 'failed' },
      { t: now, model: other, status: 'completed' }
    ]
  })], { period: '24h' })
  const first = r.models.find(m => m.name === model)
  const second = r.models.find(m => m.name === other)
  assert.equal(first.ok, 1)
  assert.equal(first.failed, 1)
  assert.equal(second.ok, 1)
  assert.equal(second.failed ?? 0, 0)
})

test('Git reads the nearest HEAD, including detached heads and worktree files', async t => {
  const dir = await scratch(t)
  const git = join(dir, '.git')
  const sub = join(dir, 'sub')
  await mkdir(git)
  await mkdir(sub)
  await writeFile(join(git, 'HEAD'), 'ref: refs/heads/feature/usage\n')
  assert.equal(await gitBranch(sub), 'feature/usage')
  const sha = 'abcdf123'.repeat(5)
  await writeFile(join(git, 'HEAD'), sha + '\n')
  assert.equal(await gitBranch(sub), sha.slice(0, 8))
  await mkdir(join(dir, 'metadata'))
  await writeFile(join(sub, '.git'), 'gitdir: ../metadata\n')
  await writeFile(join(dir, 'metadata', 'HEAD'), 'ref: refs/heads/worktree\n')
  assert.equal(await gitBranch(sub), 'worktree')
  assert.equal(await gitBranch('relative'), '')
  assert.equal(await gitBranch('//example.invalid/share'), '')
})

test('local HTTP server isolates the API by bearer, Host and Origin', async t => {
  const dir = await scratch(t)
  for (const key of ['CODEX_HOME', 'LOCALAPPDATA', 'CODEX_THREAD_ID']) {
    const old = process.env[key]
    t.after(() => {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    })
    process.env[key] = key === 'CODEX_THREAD_ID' ? 'isolated-test' : dir
  }
  const { start } = await import('../package/plugins/codex-pulse/pulse.mjs')
  const { url, server } = await start({ quiet: true })
  t.after(() => new Promise(resolve => server.close(resolve)))
  const { origin, hash } = new URL(url)
  assert.equal(server.address().address, '127.0.0.1')
  const auth = { Authorization: 'Bearer ' + hash.slice(1) }
  const get = (path, headers = {}) => new Promise((resolve, reject) => {
    const req = request(origin + path, { headers, agent: false }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', data => { body += data })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
  const page = await get('/')
  assert.equal(page.status, 200)
  assert.ok(!page.body.includes(hash.slice(1)))
  assert.equal((await get('/api')).status, 403)
  assert.equal((await get('/api', { Authorization: 'Bearer wrong' })).status, 403)
  assert.equal((await get('/api', { ...auth, Host: 'example.invalid' })).status, 403)
  assert.equal((await get('/api', { ...auth, Origin: 'https://example.invalid' })).status, 403)
  assert.equal((await get('/lib/reader.mjs', auth)).status, 404)
  const response = await get('/api?period=24h', { ...auth, Origin: origin })
  assert.equal(response.status, 200)
  assert.equal(response.headers['cache-control'], 'no-store')
  const data = JSON.parse(response.body)
  assert.equal(data.period, '24h')
  assert.equal(data.metrics.count, 0)
  assert.deepEqual(data.sessions, [])
})

test('Token breakdown groups nested agents with their owner, respects filters and deduplicates',async()=>{
 const sessions=[
  session('root',{projectId:'one',projectName:'Web',title:'Design',events:[event('1',now),event('old',now-2*day)]}),
  session('nested',{source:'agent',parent:'child',events:[event('2',now)]}),
  session('child',{source:'agent',parent:'root',events:[event('3',now),event('2',now)]}),
  session('another',{projectId:'one',projectName:'Web',cwd:'x',events:[event('4',now)]}),
  session('else',{account:'b',events:[event('5',now)]})]
 const r=await snapshot(sessions,{period:'24h'})
 assert.equal(r.usage.projects.length,1)
 assert.equal(r.usage.projects[0].total,440)
 assert.equal(r.usage.projects[0].chats,2)
 assert.equal(r.usage.chats[0].name,'Design')
 assert.equal(r.usage.chats[0].agentTokens,220)
 assert.equal(r.usage.chats[0].total,330)
 const a=await snapshot(sessions,{source:'agent'})
 assert.equal(a.usage.chats[0].total,220)
 assert.equal(a.usage.projects[0].name,'Web')
 for(const result of [r,a,await snapshot(sessions,{account:'all'})]){
   for(const rows of Object.values(result.usage))for(const k of ['count','input','output','cached','total'])
     assert.equal(rows.reduce((sum,row)=>sum+row[k],0),result.metrics[k])
 }
})
test('same folder variants merge, separate same-named projects and orphan agents stay visible',async()=>{
 const r=await snapshot(['C:/Dev/foo','c:/dev/Foo/','D:/Dev/foo'].map((cwd,i)=>session(String(i),{cwd,parent:'missing',events:[event('x'+i,now)]})))
 assert.equal(r.usage.chats.length,3)
 assert.deepEqual(r.usage.projects.map(p=>p.total),[220,110])
 assert.notEqual(r.usage.projects[0].name,r.usage.projects[1].name)
 assert.ok(!JSON.stringify(r.usage).includes('Dev/'))
})
