// Codex rollout files are append-only JSONL. Never persist an index or a copy of chat content.
import { createHash } from 'node:crypto'
import { open, readdir, lstat } from 'node:fs/promises'
import { join } from 'node:path'

const digest = value => createHash('sha256').update(value).digest('hex')
const num = x => Number.isFinite(x) && x >= 0 ? Math.trunc(x) : 0
const ms = x => typeof x === 'number' ? num(x < 1e11 ? x * 1000 : x) : num(Date.parse(x || ''))
const label = (x, max = 128) => typeof x === 'string' ? x.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max) : ''
const toolName = x => typeof x === 'string' && /^[\w.:/-]{1,180}$/.test(x) ? x : ''
const MAX_LINE = 512 * 1024

function metadata(p, t) {
  const spawn = p.source?.subagent?.thread_spawn
  const parent = label(p.parent_thread_id || spawn?.parent_thread_id) || null
  const source = parent || spawn || p.source?.subagent || p.source === 'subagent' ? 'agent'
    : /desktop/i.test(p.originator) || p.source === 'desktop' ? 'desktop'
    : ['cli', 'exec'].includes(p.source) ? 'cli' : 'other'
  const start = ms(p.timestamp) || t
  return {
    id: label(p.id || p.thread_id || p.session_id), parent,
    nickname: label(p.agent_nickname || spawn?.agent_nickname || p.agent_path?.split?.('/').pop(), 64),
    source, account: typeof p.creator_account_id === 'string' && p.creator_account_id
      ? digest(p.creator_account_id).slice(0, 8) : 'unknown',
    cwd: label(p.cwd, 4096), branch: label(p.git?.branch || p.git_branch, 240), model: label(p.model),
    start, updated: start, status: 'idle', plan: [], tools: Object.create(null),
    errors: 0, toolErrors: 0, events: [], context: null, limits: [], outcomes: []
  }
}

function readPlan(input) {
  if (typeof input === 'string') {
    try { input = JSON.parse(input) } catch { return null }
  }
  if (!Array.isArray(input?.plan)) return null
  return input.plan.slice(0, 100).flatMap(entry => {
    const { step, status } = entry || {}
    if (typeof step !== 'string' || !step.trim() || !['pending', 'in_progress', 'completed'].includes(status)) return []
    // Only explicit plan labels are eligible. Omit likely commands, credentials or pasted output.
    const sensitive = /[\r\n`]|https?:\/\/|(?:sk-|gh[pousr]_|Bearer\s|[\w.-]+@\w)|(?:password|token|secret|key)\s*[:=]|^\s*(?:[$>]|cmd|powershell|pwsh|npm|git|node|python|bash|curl)\s/i.test(step)
    return [{ step: sensitive ? '已隐藏步骤内容' : label(step.trim(), 160), status }]
  })
}

function tokens(u) {
  const input = num(u?.input_tokens), output = num(u?.output_tokens)
  return {
    input, cached: Math.min(input, num(u?.cached_input_tokens)),
    cacheWrite: num(u?.cache_write_input_tokens),
    output, reasoning: Math.min(output, num(u?.reasoning_output_tokens)),
    total: num(u?.total_tokens) || input + output
  }
}

function limits(s, r, t) {
  if (!r || (r.limit_id && r.limit_id !== 'codex')) return
  for (const window of [r.primary, r.secondary]) {
    const minutes = num(window?.window_minutes)
    if (!minutes || !Number.isFinite(window.used_percent)) continue
    s.limits.push({
      t, minutes, used: Math.min(100, Math.max(0, window.used_percent)),
      reset: ms(window.resets_at) || null, plan: label(r.plan_type, 48)
    })
  }
}

function usage(f, p, t, direct) {
  const s = f.session
  const info = p.info
  const cumulative = direct ? p.thread_token_usage : info?.total_token_usage
  const sum = cumulative ? tokens(cumulative) : null
  const previous = f.total
  const last = direct ? p.usage : info?.last_token_usage
  const value = tokens(last)
  if (!last && sum) {
    for (const k of Object.keys(sum)) value[k] = Math.max(0, sum[k] - (previous?.[k] || 0))
  }
  if (!direct) {
    limits(s, p.rate_limits, t)
    f.limit = num(info?.model_context_window) || f.limit
  }
  if (sum) f.total = sum
  const prior = s.events.at(-1)
  // New rollouts store one precise record and one post-tool token_count per request.
  // Older clients also repeat the last cumulative counters on quota-only notifications.
  const same = sum && previous && previous.total === sum.total && previous.input === sum.input
  const mirror = prior && prior.input === value.input && prior.output === value.output && prior.total === value.total
  const paired = f.direct && !direct
  if (direct) f.modern = true
  f.direct = direct
  if (direct && p.thread_id && p.thread_id !== s.id) return
  if (value.total && (!same || direct || mirror)) {
    s.context = { ...value, used: value.total, limit: f.limit || null }
  } else if (s.context && f.limit) s.context.limit = f.limit
  // Compaction may reset only the legacy counter. After the first explicit record,
  // legacy snapshots still carry context and quota, but never another billable response.
  if (!direct && (same || f.modern || !value.total || (last?.input_tokens === 0 && last?.output_tokens === 0))) {
    if (paired) f.since = t
    return
  }
  if (!value.total) return
  const rid = p.response_id
  const id = typeof rid === 'string' && rid ? 'r-' + digest(rid).slice(0, 24)
    : 'l-' + digest([s.id, sum?.total ?? f.line, t, value.input, value.output, value.total].join('|')).slice(0, 24)
  if (f.ids.has(id) || (direct && !rid && same && mirror)) return
  const upgrade = direct && same && mirror && prior.id.startsWith('l-')
  const elapsed = direct && f.since && t > f.since ? t - f.since : null
  f.since = direct ? null : t
  if (p.model) s.model = label(p.model)
  f.ids.add(id)
  const event = {
    id, t, model: s.model || 'unknown', ...value, elapsed,
    duration: num(p.duration_ms) || null, ttft: num(p.time_to_first_token_ms) || null
  }
  if (upgrade) s.events[s.events.length - 1] = event
  else s.events.push(event)
  if (f.first == null) f.first = s.events.length - 1
}

function finish(f, t, status) {
  const s = f.session
  if (s.status === 'failed' && status === 'failed' && f.finished) return
  s.status = status
  if (status === 'failed') s.errors++
  const outcome = { t, model: s.model || 'unknown', status }
  if (f.finished && f.turn && s.outcomes.length) s.outcomes[s.outcomes.length - 1] = outcome
  else s.outcomes.push(outcome)
  f.finished = true
  f.since = f.first = null
}

function consume(f, row) {
  const p = row?.payload
  if (!p || typeof p !== 'object') return
  const t = ms(row.timestamp)
  if (row.type === 'session_meta') {
    if (f.session) { f.inherited = true; return }
    f.session = metadata(p, t)
    f.boundary = num(p.subagent_history_start_ordinal)
    f.fork = label(p.forked_from_id || f.session.parent)
    return
  }
  const s = f.session
  if (!s || !t) return
  if (f.boundary) {
    if ((row.ordinal ?? f.line - 1) < f.boundary) return
    f.inherited = false
  } else if (f.fork) {
    // Older forks may have copied the parent's metadata and earlier turns verbatim.
    if (t < s.start || (p.thread_id && p.thread_id !== s.id)) return
    if (f.inherited) {
      if (p.thread_id !== s.id && !(row.type === 'event_msg' && p.type === 'task_started')) return
      f.inherited = false
    }
  }
  switch (row.type) {
    case 'turn_context':
      if (p.model) s.model = label(p.model)
      if (p.cwd) s.cwd = label(p.cwd, 4096)
      if (p.git?.branch) s.branch = label(p.git.branch, 240)
      return
    case 'response_item': {
      if (!['function_call', 'custom_tool_call'].includes(p.type)) return
      const name = toolName(p.name)
      if (!name) return
      const ns = toolName(p.namespace)
      const key = ns ? ns + '.' + name : name
      s.tools[key] = (s.tools[key] || 0) + 1
      if (/(^|\.)update_plan$/.test(name)) s.plan = readPlan(p.arguments ?? p.input) ?? s.plan
      break
    }
    case 'token_usage_record':
      usage(f, p, t, true)
      break
    case 'event_msg':
      switch (p.type) {
        case 'task_started':
        case 'turn_started':
          s.status = 'running'
          s.plan = []
          f.since = t
          f.first = null
          f.direct = false
          f.finished = false
          f.turn = p.turn_id
          f.limit = num(p.model_context_window) || f.limit
          break
        case 'task_complete':
        case 'turn_complete':
        case 'turn_completed': {
          if (p.turn_id && f.turn && p.turn_id !== f.turn) return
          const ttft = num(p.time_to_first_token_ms)
          // Turn timing reports a single first token, not a sample per model request.
          if (ttft && f.first != null) s.events[f.first] = { ...s.events[f.first], ttft }
          finish(f, t, 'completed')
          break
        }
        case 'task_failed':
        case 'turn_failed':
        case 'error':
          finish(f, t, 'failed')
          break
        case 'turn_aborted':
        case 'task_aborted':
          finish(f, t, 'aborted')
          break
        case 'item_completed':
          if (String(p.item?.status).toLowerCase() === 'failed') s.toolErrors++
          if (p.item?.type === 'PlanUpdate') s.plan = readPlan(p.item) ?? s.plan
          break
        case 'plan_update':
        case 'plan_updated':
          s.plan = readPlan(p) ?? s.plan
          break
        case 'token_count':
          usage(f, p, t, false)
          break
        default: return
      }
      break
    default: return
  }
  s.updated = Math.max(t, s.updated)
}

function parse(f, bytes, final) {
  if (!bytes.length) return true
  // Avoid parsing chat, images, tool output and compacted history on the usual JSONL layout.
  if (!final) {
    const prefix = bytes.toString('latin1', 0, Math.min(360, bytes.length))
    if (/"type":"(?:world_state|compacted|inter_agent_communication_metadata)"|"payload":\{"type":"(?:reasoning|message|agent_message|additional_tools|(?:custom_tool|function)_call_output)"|"item":\{"type":"(?:UserMessage|AgentMessage|Reasoning)"/.test(prefix)) return true
  }
  let row
  try { row = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')) } catch { return false }
  consume(f, row)
  return true
}

function chunk(f, buf) {
  let start = 0
  while (start < buf.length) {
    const end = buf.indexOf(10, start)
    const piece = buf.subarray(start, end < 0 ? buf.length : end)
    if (!f.drop && f.tail.length + piece.length > MAX_LINE) f.drop = true
    if (end < 0) {
      if (!f.drop) f.tail = Buffer.concat([f.tail, piece])
      return
    }
    f.line++
    if (!f.drop) parse(f, f.tail.length ? Buffer.concat([f.tail, piece]) : piece, false)
    f.tail = Buffer.alloc(0)
    f.drop = false
    start = end + 1
  }
}

// Detect a replaced/truncated file even if it has already grown beyond the previous EOF.
async function fingerprint(handle, size) {
  const n = Math.min(256, size)
  const marker = Buffer.alloc(2 * n)
  await handle.read(marker, 0, n, 0)
  await handle.read(marker, n, n, size - n)
  return digest(marker)
}

async function refresh(path, previous, buffer) {
  const stat = await lstat(path, { bigint: true })
  if (!stat.isFile()) return null
  const size = Number(stat.size)
  const identity = stat.dev + ':' + stat.ino
  const revision = stat.mtimeNs + ':' + stat.ctimeNs
  let f = previous?.identity === identity && size >= previous.size ? previous : null
  if (f && size === f.size && revision === f.revision) return f
  const handle = await open(path, 'r')
  try {
    if (f && (size === f.size || await fingerprint(handle, f.size) !== f.marker)) f = null
    f ??= { identity, size: 0, line: 0, ids: new Set(), tail: Buffer.alloc(0) }
    while (f.size < size) {
      const n = Math.min(buffer.length, size - f.size)
      const { bytesRead } = await handle.read(buffer, 0, n, f.size)
      if (!bytesRead) throw new Error('rollout changed while reading')
      chunk(f, buffer.subarray(0, bytesRead))
      f.size += bytesRead
    }
    // Accept a valid final object without LF. Retain an unfinished UTF-8 record for the next scan.
    if (!f.drop && f.tail.length) {
      f.line++
      if (parse(f, f.tail, true)) { f.tail = Buffer.alloc(0); f.drop = true }
      f.line--
    }
    f.revision = revision
    f.marker = await fingerprint(handle, size)
    return f
  } finally { await handle.close() }
}

function snapshot(files) {
  // A resumed thread can span several files with the same id and different start times.
  // A concurrently archived copy retains its original start time.
  const segments = new Map()
  const parents = new Map()
  for (const { session: s, fork, boundary } of files.values()) {
    if (!s?.id) continue
    if (fork && !boundary) parents.set(s.id, fork)
    const key = s.id + ':' + s.start
    const other = segments.get(key)
    if (!other || other.updated < s.updated || (other.updated === s.updated && other.events.length < s.events.length)) segments.set(key, s)
  }
  const seen = new Set(), threads = new Map()
  const legacyKey = e => [e.t, e.total, e.input, e.cached, e.output, e.reasoning].join('|')
  // Before response ids and history boundaries, older forks could copy exact snapshots.
  // Match only against a known parent, never against unrelated sessions.
  const inherited = new Map([...parents.values()].map(id => [id, new Set()]))
  for (const s of segments.values()) {
    const keys = inherited.get(s.id)
    if (keys) for (const e of s.events) keys.add(legacyKey(e))
  }
  for (const s of [...segments.values()].sort((a, b) => a.start - b.start)) {
    const old = threads.get(s.id)
    const tools = { ...s.tools }
    const copied = inherited.get(parents.get(s.id))
    const events = s.events.filter(e => {
      const { id } = e
      if (copied && id.startsWith('l-') && copied.has(legacyKey(e))) return false
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    const merged = {
      ...s, tools, events, context: s.context && { ...s.context },
      plan: s.plan.slice(), limits: s.limits.slice(), outcomes: s.outcomes.slice()
    }
    if (old) {
      for (const [k, count] of Object.entries(old.tools)) {
        Object.defineProperty(tools, k, { value: (Object.hasOwn(tools, k) ? tools[k] : 0) + count, enumerable: true, configurable: true })
      }
      merged.start = old.start
      merged.context ??= old.context
      merged.model ||= old.model
      merged.branch ||= old.branch
      if (merged.account === 'unknown') merged.account = old.account
      merged.errors += old.errors
      merged.toolErrors += old.toolErrors
      merged.events = old.events.concat(events)
      merged.limits = old.limits.concat(s.limits)
      merged.outcomes = old.outcomes.concat(s.outcomes)
    }
    threads.set(s.id, merged)
  }
  return [...threads.values()]
}

// Enrich known session IDs only. Missing or incompatible desktop tables are optional.
async function enrich(home,sessions) {
  if(!sessions.length)return
  let db
  try {
    const file=(await readdir(home)).filter(n=>/^state_\d+\.sqlite$/.test(n))
      .sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))[0]
    if(!file)return
    const {DatabaseSync}=await import('node:sqlite')
    db=new DatabaseSync(join(home,file),{readOnly:true})
    const projects=new Map(), roots=[]
    try{
      for(const p of db.prepare('SELECT id, name FROM projects').all())projects.set(p.id,label(p.name,90))
      for(const p of db.prepare('SELECT project_id, path FROM project_roots').all()){
        if(p.path&&projects.has(p.project_id))roots.push({id:p.project_id,path:folderKey(p.path)})
      }
      roots.sort((a,b)=>b.path.length-a.path.length)
    }catch{}
    let query
    try {query=db.prepare('SELECT substr(title,1,100) AS title,project_id FROM threads WHERE id=?')}
    catch {query=db.prepare('SELECT substr(title,1,100) AS title FROM threads WHERE id=?')}
    for(const s of sessions){
      const info=query.get(s.id)
      const title=label(info?.title,90).trim()
      if(title&&!/(?:sk-|gh[pousr]_|Bearer\s|[\w.-]+@\w)|(?:password|secret|token|key)\s*[:=]/i.test(title))s.title=title
      const folder=folderKey(s.cwd)
      const id=info?.project_id||roots.find(r=>r.path&&(folder===r.path||folder.startsWith(r.path+'/')))?.id
      if(id){s.projectId=id;s.projectName=projects.get(id)}
    }
  }catch{}finally{db?.close()}
}
export function folderKey(cwd){
  return (cwd||'').replaceAll('\\','/').replace(/^\/\/\?\//,'').replace(/\/+$/,'').toLowerCase()
}

export class Reader {
  #home
  #files = new Map()
  #busy
  #buffer = Buffer.allocUnsafe(4 * 1024 * 1024)

  constructor(home) { this.#home = home }

  async scan() {
    this.#busy ??= this.#scan().finally(() => { this.#busy = null })
    return this.#busy
  }

  async #scan() {
    let skipped = 0
    const files = new Map()
    const visit = async (dir, depth = 0) => {
      let entries
      try { entries = await readdir(dir, { withFileTypes: true }) }
      catch (error) { if (error.code !== 'ENOENT') skipped++; return }
      for (const entry of entries) {
        const path = join(dir, entry.name)
        if (entry.isDirectory() && depth < 8) await visit(path, depth + 1)
        if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue
        try {
          const f = await refresh(path, this.#files.get(path), this.#buffer)
          if (f) files.set(path, f)
          if (!f?.session?.id) skipped++
        } catch { skipped++ }
      }
    }
    await visit(join(this.#home, 'sessions'))
    await visit(join(this.#home, 'archived_sessions'))
    this.#files = files
    const sessions=snapshot(files)
    await enrich(this.#home,sessions)
    return { sessions, skipped }
  }
}
