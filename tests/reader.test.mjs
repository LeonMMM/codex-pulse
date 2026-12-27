import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFile, copyFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Reader } from '../package/plugins/codex-pulse/lib/reader.mjs'

const T = Date.UTC(2026, 5, 1)
const row = (n, type, payload) => JSON.stringify({ timestamp: new Date(T + n * 1000).toISOString(), ordinal: n, type, payload }) + '\n'
const event = (n, type, data = {}) => row(n, 'event_msg', { type, ...data })
const meta = (opts = {}, n = 0) => row(n, 'session_meta', { id: 'root', creator_account_id: 'redact-account', source: 'vscode', originator: 'Codex Desktop', ...opts })
const usage = (n = 1) => ({
  input_tokens: 100 * n, cached_input_tokens: 60 * n, cache_write_input_tokens: 5 * n,
  output_tokens: 10 * n, reasoning_output_tokens: 2 * n, total_tokens: 110 * n
})
const direct = (n, data = {}) => row(n, 'token_usage_record', {
  response_id: 'resp-secret-' + n, thread_id: 'root', model: 'test', usage: usage(), ...data
})
const legacy = (n, last, total, rates) => event(n, 'token_count', {
  info: { last_token_usage: last, total_token_usage: total, model_context_window: 4096 },
  rate_limits: rates
})
async function fixture(t) {
  const dir = await mkdtemp(fileURLToPath(new URL('./.pulse-reader-', import.meta.url)))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const folder = join(dir, 'sessions', '2026', '06', '01')
  await mkdir(folder, { recursive: true })
  const archive = join(dir, 'archived_sessions')
  await mkdir(archive)
  return { reader: new Reader(dir), file: join(folder, 'rollout-a.jsonl'), folder, archive }
}

test('one event per response after compaction, real turn latency, quota keyed by duration', async t => {
  const { reader, file } = await fixture(t)
  const quota = {
    primary: { window_minutes: 10080, used_percent: 62.5, resets_at: 1800000000 },
    secondary: { window_minutes: 300, used_percent: 102, resets_at: 1799000000 }, plan_type: 'test'
  }
  await writeFile(file, meta({ git: { branch: 'feature/reader' } }) +
    event(1, 'task_started', { turn_id: 'turn' }) +
    direct(3, { thread_token_usage: usage() }) + legacy(4, usage(), usage(), quota) +
    direct(8, { thread_token_usage: usage(2) }) +
    legacy(9, { total_tokens: 12 }, usage(), null) +
    direct(10, { thread_token_usage: usage(3), duration_ms: 200 }) +
    legacy(11, usage(), usage(2), null) +
    event(12, 'task_complete', { turn_id: 'turn', time_to_first_token_ms: 320, duration_ms: 11000 }))
  const { sessions: [s], skipped } = await reader.scan()
  assert.equal(skipped, 0)
  assert.equal(s.source, 'desktop')
  assert.equal(s.branch, 'feature/reader')
  assert.equal(s.account, createHash('sha256').update('redact-account').digest('hex').slice(0, 8))
  assert.deepEqual(s.events.map(x => x.ttft), [320, null, null])
  assert.deepEqual(s.events.map(x => x.elapsed), [2000, 4000, 1000])
  assert.deepEqual(s.events.map(x => x.duration), [null, null, 200])
  assert.deepEqual(s.outcomes, [{ status: 'completed', model: 'test', t: T + 12000 }])
  assert.deepEqual(s.context, { used: 110, total: 110, input: 100, cached: 60, cacheWrite: 5, output: 10, reasoning: 2, limit: 4096 })
  assert.deepEqual(s.limits.map(x => [x.minutes, x.used, x.reset]), [[10080, 62.5, 1800000000000], [300, 100, 1799000000000]])
  assert.doesNotMatch(JSON.stringify(s), /redact-account|resp-secret/)
})

test('legacy snapshots, repeated counters, cumulative-only usage and account fallback', async t => {
  const { reader, file } = await fixture(t)
  await writeFile(file, meta({ creator_account_id: null, source: 'exec', originator: null }) +
    row(1, 'turn_context', { model: 'legacy-model' }) + legacy(2, usage(), usage()) +
    legacy(3, usage(), usage()) + legacy(4, undefined, usage(3)) +
    event(5, 'token_count', { info: null, rate_limits: { primary: { window_minutes: 10080, used_percent: 2 } } }))
  const [s] = (await reader.scan()).sessions
  assert.equal(s.account, 'unknown')
  assert.equal(s.source, 'cli')
  assert.deepEqual(s.events.map(e => [e.model, e.total, e.elapsed]), [['legacy-model', 110, null], ['legacy-model', 220, null]])
  assert.equal(s.limits.length, 1)
  assert.equal(s.limits[0].reset, null)
  assert.equal(s.context.used, 220)
})

test('skip inherited history, deduplicate response ids and preserve child identity', async t => {
  const { reader, file, folder } = await fixture(t)
  await writeFile(file, meta() + direct(1) + direct(1))
  const child = meta({ id: 'agent', session_id: 'root', parent_thread_id: 'root', source: { subagent: { thread_spawn: { agent_nickname: 'Nova' } } }, subagent_history_start_ordinal: 5 })
  await writeFile(join(folder, 'rollout-b.jsonl'), child + meta() + direct(1) +
    row(2, 'response_item', { type: 'function_call', name: 'inherited' }) +
    event(3, 'turn_aborted') + legacy(4, usage(), usage()) +
    event(5, 'task_started') + direct(6, { thread_id: 'agent' }) +
    row(7, 'response_item', { type: 'custom_tool_call', name: 'exec', input: 'hidden command' }))
  const { sessions } = await reader.scan()
  assert.equal(sessions.length, 2)
  const agent = sessions.find(s => s.source === 'agent')
  assert.equal(agent.parent, 'root')
  assert.equal(agent.nickname, 'Nova')
  assert.equal(agent.events.length, 1)
  assert.equal(agent.events[0].t, T + 6000)
  assert.deepEqual(agent.tools, { exec: 1 })
  assert.equal(agent.status, 'running')
  assert.deepEqual(agent.outcomes, [])
  assert.equal(sessions.flatMap(s => s.events).length, 2)
})

test('legacy forks discard parent snapshots but not identical usage in unrelated threads', async t => {
  const { reader, file, folder } = await fixture(t)
  const shared = legacy(2, usage(), usage())
  await writeFile(file, meta() + shared)
  await writeFile(join(folder, 'b.jsonl'), meta({ id: 'fork', forked_from_id: 'root' }) + shared + legacy(3, usage(), usage(2)))
  await writeFile(join(folder, 'c.jsonl'), meta({ id: 'other' }) + shared)
  const { sessions } = await reader.scan()
  assert.equal(sessions.length, 3)
  assert.equal(sessions.find(s => s.id === 'fork').events[0].t, T + 3000)
  assert.equal(sessions.flatMap(s => s.events).length, 3)
})

test('tail fragments, UTF-8 boundaries, large lines, no trailing newline, concurrent scans', async t => {
  const { reader, file } = await fixture(t)
  assert.deepEqual(await reader.scan(), { sessions: [], skipped: 0 })
  const cli = row(2, 'response_item', { type: 'function_call', name: 'update_plan', arguments: JSON.stringify({ plan: [{ step: '核对结果', status: 'pending' }] }) })
  const bytes = Buffer.from(cli)
  const cut = bytes.indexOf('核') + 1
  await writeFile(file, meta() + 'bad json\n' + 'x'.repeat(5 * 1024 * 1024) + '\n')
  await appendFile(file, bytes.subarray(0, cut))
  assert.deepEqual((await reader.scan()).sessions[0].plan, [])
  await appendFile(file, bytes.subarray(cut))
  await appendFile(file, direct(3).trimEnd())
  const [a, b] = await Promise.all([reader.scan(), reader.scan()])
  assert.deepEqual(a, b)
  assert.equal(a.sessions[0].plan[0].step, '核对结果')
  assert.equal(a.sessions[0].events.length, 1)
  await appendFile(file, '\n' + direct(4))
  assert.equal((await reader.scan()).sessions[0].events.length, 2)
  assert.equal(a.sessions[0].events.length, 1)
})

test('archival, multiple segments, truncation and file replacement', async t => {
  const { reader, file, archive, folder } = await fixture(t)
  await writeFile(file, meta() + direct(3) + event(4, 'turn_aborted'))
  await copyFile(file, join(archive, 'copy.jsonl'))
  assert.equal((await reader.scan()).sessions[0].events.length, 1)
  await writeFile(join(folder, 'rollout-b.jsonl'), meta({}, 6) + direct(7) + event(8, 'task_complete'))
  const [s] = (await reader.scan()).sessions
  assert.equal(s.events.length, 2)
  assert.deepEqual(s.outcomes.map(x => x.status), ['aborted', 'completed'])
  await rename(file, join(archive, 'moved.jsonl'))
  assert.equal((await reader.scan()).sessions.length, 1)
  await writeFile(file, meta({ id: 'updated' }))
  assert.equal((await reader.scan()).sessions.length, 2)
  await writeFile(file, meta({ id: 'changed' }) + direct(8, { thread_id: 'changed' }))
  assert.ok((await reader.scan()).sessions.some(session => session.id === 'changed'))
  await writeFile(file, 'not json\n')
  const snapshot = await reader.scan()
  assert.equal(snapshot.skipped, 1)
  assert.equal(snapshot.sessions.length, 1)
})

test('only explicit plan entries, never tool payloads or chat, clear on new turn', async t => {
  const { reader, file } = await fixture(t)
  await writeFile(file, meta() +
    event(1, 'task_started', { turn_id: 'a' }) +
    row(2, 'response_item', { type: 'message', content: 'hidden chat' }) +
    row(3, 'response_item', { type: 'function_call', name: 'update_plan', arguments: JSON.stringify({
      explanation: 'hidden explanation', plan: [
        { step: '工作中', status: 'in_progress' }, { step: 'git show hidden command', status: 'pending' },
        { step: 'hidden invalid', status: 'nonsense' }
      ] }) }) +
    event(4, 'item_completed', { item: { type: 'CommandExecution', command: 'hidden args', status: 'failed' } }) +
    event(5, 'error', { message: 'hidden error' }) + event(6, 'task_failed'))
  const [s] = (await reader.scan()).sessions
  assert.equal(s.errors, 1)
  assert.equal(s.toolErrors, 1)
  assert.deepEqual(s.outcomes.map(o => o.status), ['failed'])
  assert.equal(s.plan[0].status, 'in_progress')
  assert.equal(s.plan.length, 2)
  assert.doesNotMatch(JSON.stringify(s), /hidden/)
  await appendFile(file, event(7, 'task_started', { turn_id: 'b' }))
  assert.deepEqual((await reader.scan()).sessions[0].plan, [])
})

test('desktop titles and project ID take precedence over the most specific folder match',async t=>{
 const {reader,file,archive}=await fixture(t)
 const {DatabaseSync}=await import('node:sqlite')
 const db=new DatabaseSync(join(archive,'..','state_5.sqlite'))
 try{
   db.exec(`CREATE TABLE threads(id TEXT,title TEXT,project_id TEXT);
     CREATE TABLE projects(id TEXT,name TEXT);
     CREATE TABLE project_roots(project_id TEXT,path TEXT);
     INSERT INTO projects VALUES('a','One'),('b','Two');
     INSERT INTO project_roots VALUES('a','C:/Dev'),('b','C:/Dev/Inner');
     INSERT INTO threads VALUES('root','改进页面','a');`)
   await writeFile(file,meta({cwd:'c:/DEV/inner/web'})+direct(1))
   const first=(await reader.scan()).sessions[0]
   assert.equal(first.projectName,'One')
   assert.equal(first.title,'改进页面')
   db.exec("UPDATE threads SET project_id=NULL,title='token=demo'")
   const second=(await reader.scan()).sessions[0]
   assert.equal(second.projectName,'Two')
   assert.equal(second.title,undefined)
 }finally{db.close()}
})
