import {folderKey} from './reader.mjs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'

const HOUR = 3600000, DAY=24*HOUR
// Standard USD per million tokens: uncached, cached, output, 30m cache write.
// https://developers.openai.com/api/docs/pricing and /api/docs/models/<model>
export const rates = new Map(Object.entries({
  'gpt-6.3-astra':[8,.4,40,10], 'gpt-6.2-astra':[8,.4,40,10],
  'gpt-6.2-sol':[2,.1,10,2.5], 'gpt-6.1-sol':[2,.1,10,2.5],
  'gpt-6.1-terra':[1,.05,5,1.25], 'gpt-6-luna':[.1,.01,.5,.125],
  'gpt-5.6-luna':[.2,.02,1.2,.25], 'gpt-5.5':[5,.5,30], 'gpt-5.4':[2.5,.25,15],
  'gpt-5.3-codex':[1.75,.175,14], 'gpt-5.2-codex':[1.75,.175,14],
  'gpt-5-codex':[1.25,.125,10], 'gpt-5.1-codex-mini':[.25,.025,2]
}))
export function estimate({model, input, cached, output, cacheWrite=0}){
  const name=String(model).toLowerCase().replace(/-\d{4}-\d\d-\d\d$/,'')
  const price=rates.get(name)
  if(!price || (cacheWrite>0 && !price[3])) return null
  const [fresh,read,out,write=0]=price
  const long=input>272000 && !name.includes('codex')
  const base=Math.max(0,input-cached-cacheWrite)*fresh + cached*read + cacheWrite*write
  return (base*(long?2:1)+output*out*(long?1.5:1))/1e6
}
function group(){
  return {count:0, input:0,cached:0,output:0,reasoning:0,total:0,cost:0,priced:0,
    first:0, timed:0, last:0}
}
function record(g,e,cost){
  g.count++
  for(const k of ['input','cached','output','reasoning','total']) g[k]+=e[k]||0
  if(cost!=null){g.cost+=cost;g.priced++}
  if(e.ttft>0){g.first+=e.ttft;g.timed++}
  g.last=Math.max(g.last,e.t)
}
function finish(g){
  g.hit=g.input?g.cached/g.input*100:null
  g.ttft=g.timed?g.first/g.timed:null
  if(!g.priced)g.cost=null
  return g
}
function point(e){
  const ms=e.duration||e.elapsed
  return {t:e.t,speed:ms>0 && e.output>0?1000*e.output/ms:null,hit:e.input>0?100*e.cached/e.input:null}
}
function quota(sessions,now){
  const buckets=new Map()
  for(const s of sessions) for(const q of s.limits){
    if(![300,10080].includes(q.minutes) || !Number.isFinite(q.used) || q.t>now+60000)continue
    const old=buckets.get(q.minutes)
    if(!old||q.t>old.t) buckets.set(q.minutes,q)
  }
  return [300,10080].map(minutes=>{
    const q=buckets.get(minutes)
    if(!q) return null
    const expired=q.reset? q.reset<=now : now-q.t>=minutes*60000
    return {minutes,used:Math.min(100,Math.max(q.used,0)),t:q.t,reset:q.reset,plan:q.plan,expired}
  })
}
function localDay(t){const date=new Date(t);date.setHours(0,0,0,0);return +date}
function offset(day,n){const d=new Date(day);d.setDate(d.getDate()+n);return +d}
const keyOf=s=>createHash('sha256').update(String(s.id)).digest('hex').slice(0,12)
const projectOf=s=>path.win32.basename(s.cwd||'')||'未命名项目'
const shortSession=s=>({key:keyOf(s),name:s.nickname||projectOf(s),source:s.source,updated:s.updated,
  status:s.status,model:s.model,total:s.events.reduce((sum,e)=>sum+e.total,0)})
// Read only .git/HEAD (and worktree metadata). Never run shell commands from a session.
async function headFile(p){
  let file
  try{ file=await open(p,'r');const buf=Buffer.alloc(1024)
    const {bytesRead}=await file.read(buf)
    return buf.toString('utf8',0,bytesRead).trim()
  }catch{return ''}finally{await file?.close()}
}
const local=p=>p && path.isAbsolute(p) && !/^[\\/]{2}/.test(p)
export async function gitBranch(cwd){
  let dir=cwd?.replace(/^\\\\\?\\([A-Za-z]:\\)/,'$1')
  if(!local(dir))return ''
  for(let i=0;i<30;i++){
    const git=path.join(dir,'.git')
    let head=await headFile(path.join(git,'HEAD'))
    if(!head){
      const worktree=(await headFile(git)).match(/^gitdir: (.+)$/)?.[1]
      if(worktree){
        const target=path.resolve(dir,worktree)
        if(local(target))head=await headFile(path.join(target,'HEAD'))
      }
    }
    if(head.startsWith('ref: refs/heads/'))return head.slice(16,176)
    if(/^[\da-f]{40,64}$/i.test(head))return head.slice(0,8)
    const parent=path.dirname(dir)
    if(parent===dir)break
    dir=parent
  }
  return ''
}
function usageGroups(scoped){
  const index=new Map(scoped.map(s=>[s.id,s]))
  const projects=new Map(), chats=new Map(), owners=new Map()
  const totals=()=>({count:0,input:0,output:0,cached:0,total:0})
  function add(s,e){
    let pair=owners.get(s)
    if(!pair){
      let root=s
      const visited=new Set()
      while(root.parent && !visited.has(root.id)){
        const parent=index.get(root.parent)
        if(!parent||parent.account!==root.account&&![root.account,parent.account].includes('unknown'))break
        visited.add(root.id)
        root=parent
      }
      const id=root.projectId?'project:'+root.projectId:'folder:'+folderKey(root.cwd)
      if(!projects.has(id))projects.set(id,{...totals(),key:keyOf({id}),name:root.projectName||projectOf(root),chats:0})
      const project=projects.get(id)
      if(!chats.has(root.id)){
        project.chats++
        chats.set(root.id,{...totals(),key:keyOf(root),name:root.title||root.nickname||'对话',start:root.start||root.updated,
          project:project.key,agentTokens:0})
      }
      pair=[project,chats.get(root.id)]
      owners.set(s,pair)
    }
    for(const row of pair){
      row.count++
      for(const field of ['total','input','output','cached'])row[field]+=e[field]||0
    }
    if(s.source==='agent'||s.parent)pair[1].agentTokens+=e.total||0
  }
  function result(){
    const sorted=map=>[...map.values()].sort((a,b)=>b.total-a.total||a.key.localeCompare(b.key))
    const names=new Set(),dups=new Set()
    for(const p of projects.values()){
      if(names.has(p.name))dups.add(p.name)
      names.add(p.name)
    }
    for(const p of projects.values())if(dups.has(p.name))p.name+=' · '+p.key.slice(0,5)
    return {projects:sorted(projects),chats:sorted(chats)}
  }
  return {add,result}
}
export async function report(data,options={},now=Date.now()){
  const sessions=[...data.sessions].sort((a,b)=>b.updated-a.updated)
  const roots=sessions.filter(s=>!s.parent)
  const active=roots[0]||sessions[0]
  const accounts=[...new Set(sessions.map(s=>s.account))]
  const target=options.threadId && sessions.find(s=>s.id===options.threadId)
  const current=target||active
  const account=accounts.includes(options.account)||options.account==='all'?options.account:(current?.account??'all')
  const scoped=sessions.filter(s=>account==='all'||s.account===account)
  const main=scoped.filter(s=>!s.parent)
  const focus=scoped.find(s=>keyOf(s)===options.session) ||
    (scoped.includes(target)?target:null) || main[0] || scoped[0]
  const selected=focus?.account||current?.account
  const limits=quota(scoped.filter(s=>s.account===selected),now)
  const weekly=limits[1]
  const weekStart=weekly?.reset-7*DAY
  const hasWindow=Number.isFinite(weekly?.reset)&&!weekly.expired&&weekStart<=now
  const period=['today','week','7d','30d','24h'].includes(options.period)?options.period:'week'
  const start=period==='today'?localDay(now):period==='24h'?now-DAY:period==='30d'?now-30*DAY:
    period==='week'&&hasWindow?weekStart:now-7*DAY
  const source=['desktop','cli','agent','other'].includes(options.source)?options.source:'all'
  const filtered=scoped.filter(s=>source==='all'||s.source===source)
  const metrics=group(),models=new Map(),seen=new Set(),days=new Map(),points=[]
  const tiles=Array.from({length:32},group)
  for(let d=localDay(start);d<=now;d=offset(d,1))days.set(d,Array(24).fill(0))
  const activeSessions=new Set(),usage=usageGroups(scoped)
  let first=null
  for(const s of filtered)for(const e of s.events){
    if(e.t<start||e.t>now|| (e.id && seen.has(e.id)))continue
    if(e.id)seen.add(e.id)
    activeSessions.add(s.id)
    usage.add(s,e)
    const name=e.model||s.model||'未知模型'
    if(!models.has(name))models.set(name,{...group(),name})
    const cost=estimate({...e,model:name})
    record(metrics,e,cost);record(models.get(name),e,cost)
    const slot=Math.min(tiles.length-1,Math.floor((e.t-start)/Math.max(1,now-start)*tiles.length))
    record(tiles[slot],e,cost)
    days.get(localDay(e.t))[new Date(e.t).getHours()]++
    if(!first||first>e.t)first=e.t
    points.push(point(e))
  }
  for(const s of filtered)for(const o of s.outcomes||[]){
    const m=models.get(o.model||s.model)
    if(!m || o.t<start || o.t>now)continue
    if(o.status==='completed')m.ok=(m.ok||0)+1
    if(o.status==='failed')m.failed=(m.failed||0)+1
  }
  const chart=points.sort((a,b)=>a.t-b.t).slice(-40)
  const focusData=focus?{...shortSession(focus),project:projectOf(focus),
    account:focus.account, branch:(data.demo?'':await gitBranch(focus.cwd))||focus.branch||'',
    plan:focus.plan, tools:focus.tools,errors:focus.errors,toolErrors:focus.toolErrors||0,
    start:focus.start, context:focus.context, count:focus.events.length,
    agents:scoped.filter(s=>s.parent===focus.id).map(shortSession),
    recent:focus.events.slice(-24).map(point)
  }:null
  return {now,account,accounts,source,period,start,first,weekFallback:period==='week'&&!hasWindow,
    selected,limits,metrics:finish(metrics), models:[...models.values()].map(finish).sort((a,b)=>b.total-a.total),
    usage:usage.result(),active:activeSessions.size,tiles:tiles.map(finish),days:[...days].map(([t,hours])=>({t,hours})),
    chart,focus:focusData,sessions:scoped.map(shortSession),skipped:data.skipped||0,demo:!!data.demo}
}
