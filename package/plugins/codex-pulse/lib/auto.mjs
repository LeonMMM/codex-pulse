import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'

const desktop = name => /^(?:Codex Desktop|codex_work_desktop)$/i.test(name||'')
const isId = id => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id||'')

function enabledIn(config){
  let pulse=false
  for(const input of config.split(/\r?\n/)){
    const line=input.replace(/#.*/,'').trim()
    if(line.startsWith('['))pulse=/^\[\s*plugins\s*\.\s*["']codex-pulse@pulse-local["']\s*\]$/.test(line)
    if(pulse&&/^enabled\s*=/.test(line))return /^enabled\s*=\s*true$/.test(line)
  }
  return false
}
function latest(files,pattern){
  const names=files.filter(n=>pattern.test(n))
  return names.sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))[0]
}

async function isNewRoot(home,id,since,now){
  const { DatabaseSync }=await import('node:sqlite')
  const files=await readdir(home)
  const state=latest(files,/^state_\d+\.sqlite$/)
  const history=latest(files,/^thread_history_\d+\.sqlite$/)
  if(!state||!history)return false
  const query=(name,sql)=>{
    const db=new DatabaseSync(join(home,name),{readOnly:true})
    try{return db.prepare(sql).get(id)}
    finally{db.close()}
  }
  // Query only metadata for this thread. Do not fetch prompts or task text.
  const t=query(state,`SELECT source,originator,thread_source,created_at_ms,
    agent_role,agent_path,attached_thread_parent_id FROM threads WHERE id=?`)
  if(!t || !desktop(t.originator) || !['vscode','desktop'].includes(t.source) ||
     t.thread_source!=='user'||t.agent_path||t.agent_role||t.attached_thread_parent_id)return false
  if(!Number.isFinite(t.created_at_ms)||t.created_at_ms<since||t.created_at_ms>now+30000)return false
  return query(history,'SELECT count(*) AS n FROM thread_turns WHERE thread_id=?').n<=1
}

// A simultaneous duplicate, an unknown schema or a missing preference must fail closed.
export async function claimAuto({home,store=join(home,'codex-pulse'),env=process.env,now=Date.now()}){
  const id=env.CODEX_THREAD_ID
  if(!isId(id)||!desktop(env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE))return false
  try{
    const pref=JSON.parse(await readFile(join(store,'auto.json'),'utf8'))
    if(pref.enabled!==true||!Number.isFinite(pref.since)||pref.since>now)return false
    if(!enabledIn(await readFile(join(home,'config.toml'),'utf8')))return false
    if(!await isNewRoot(home,id,pref.since,now))return false
    const key=createHash('sha256').update(id.toLowerCase()).digest('hex')
    const folder=join(store,'opened')
    await mkdir(folder,{recursive:true})
    await writeFile(join(folder,key),'',{flag:'wx',mode:0o600})
    return true
  }catch{return false}
}
