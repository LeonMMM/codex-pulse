import { createServer } from 'node:http'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { realpathSync } from 'node:fs'
import { report } from './lib/report.mjs'
import { example } from './lib/example.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
const home=process.env.CODEX_HOME||join(homedir(),'.codex')
const prefs=join(process.env.LOCALAPPDATA||join(homedir(),'.local','share'),'CodexPulse')
const layouts=['overview','side','mini']
const themes=['auto','dark','light']
const args=process.argv.slice(2)
const demo=args.includes('--demo')
const script=fileURLToPath(import.meta.url)
const id=randomBytes(4).toString('hex')
const title='Codex Pulse · '+id
const readPrefs=async()=>{
  try{
    const {theme}=JSON.parse(await readFile(join(prefs,'settings.json'),'utf8'))
    if(themes.includes(theme))return theme
  }catch{}
  return 'auto'
}
let lastCheck=-Infinity, appearance='system'
async function clientTheme(){
  if(demo||Date.now()-lastCheck<12000)return appearance
  lastCheck=Date.now()
  let db
  try{
    const {DatabaseSync}=await import('node:sqlite')
    db=new DatabaseSync(join(home,'.codex-global-state.sqlite'),{readOnly:true})
    const modes=db.prepare(`SELECT DISTINCT json_extract(json_extract(j.value,'$.fingerprint'),'$.configuredMode') AS mode
       FROM settings s,json_each(s.value) j WHERE s.key='appearance-analytics-snapshots-v1'`).all()
    const mode=modes.length===1?modes[0].mode?.split('_').at(-1)?.toLowerCase():'system'
    appearance=['light','dark'].includes(mode)?mode:'system'
  }catch{appearance='system'}finally{db?.close()}
  return appearance
}
async function windowControl(action,url){
  if(process.platform!=='win32')return false
  if(![...layouts,'pin','unpin'].includes(action))return false
  const executable=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
  try{
    const psArgs=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',join(root,'win','window.ps1'),'-Mode',action,'-Title',title]
    if(url)psArgs.push('-Url',url)
    await promisify(execFile)(executable,psArgs,{windowsHide:true,timeout:20000})
    return true
  }catch(err){return !!url && err.code===2}
}
function summary(r){
  const {metrics:m,focus:f}=r
  return {periodStart:new Date(r.start),through:new Date(r.now),fallbackTo7Days:r.weekFallback,
    sessionCount:r.active,requests:m.count,tokens:m.total,cacheHitPercent:m.hit,
    estimatedStandardApiUSD:m.cost,pricedRequests:m.priced,firstTokenMs:m.ttft,limits:r.limits.map(q=>q?.expired?null:q),
    thread:f?{model:f.model,status:f.status,context:f.context,completedSteps:f.plan.filter(s=>s.status==='completed').length,
      steps:f.plan.length,tools:f.tools,agents:f.agents.length}:null, skipped:r.skipped}
}
export async function start({mode='overview',launch=false,quiet=false,embedded=false}={}){
  if(embedded && launch)throw Error('内嵌模式无需打开独立窗口')
  if(!layouts.includes(mode))throw Error('未知视图')
  const sample=demo?example():null
  const reader=sample?null:new (await import('./lib/reader.mjs')).Reader(home)
  let previous,scanning,lastRead=0,activity=Date.now(),pinned=false,changing=false
  let visited=false
  const livePages=new Set()
  let theme=demo?'auto':await readPrefs()
  const snapshot=async()=>{
    if(sample)return sample
    if(Date.now()-lastRead<1200&&previous)return previous
    scanning??=reader.scan().then(result=>{lastRead=Date.now();previous=result;return result}).finally(()=>{scanning=null})
    return scanning
  }
  const threadId=demo?undefined:process.env.CODEX_THREAD_ID
  if(args.includes('--summary')){
    console.log(JSON.stringify(summary(await report(await snapshot(),{threadId})),null,2))
    return
  }
  const secret=randomBytes(32).toString('base64url')
  const files=new Map()
  for(const [file,type] of Object.entries({'index.html':'text/html','app.js':'text/javascript','style.css':'text/css','pulse.svg':'image/svg+xml'})){
    const body=(await readFile(join(root,'web',file),'utf8')).replaceAll('@@TITLE@@',embedded?'Codex Pulse':title)
      .replaceAll('@@MODE@@',mode).replaceAll('@@EMBEDDED@@',String(embedded))
    files.set(file==='index.html'?'/':'/'+file,{type,body})
  }
  let origin
  const server=createServer(async(req,res)=>{
    const send=(status,data,type='application/json')=>{
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
      res.end(typeof data==='string'?data:JSON.stringify(data))
    }
    try{
      if('http://'+req.headers.host!==origin||(req.headers.origin&&req.headers.origin!==origin))return send(403,{})
      const u=new URL(req.url,origin),route=u.pathname
      if(req.method==='GET'&&files.has(route)){
        const {body,type}=files.get(route);return send(200,body,type)
      }
      if(req.headers.authorization!=='Bearer '+secret)return send(403,{})
      const get=k=>u.searchParams.get(k)
      if(req.method==='GET'&&route==='/live'){
        visited=true
        livePages.add(res)
        res.on('close',()=>{livePages.delete(res);activity=Date.now()})
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
        res.write(': connected\n\n')
        return
      }
      if(req.method==='GET'&&route==='/api'){
        visited=true
        activity=Date.now()
        const data=await snapshot()
        const r=await report(data,{account:get('account'),period:get('period'),source:get('source'),session:get('session'),threadId})
        return send(200,{...r,theme,clientTheme:await clientTheme(),pinned,embedded})
      }
      if(req.method==='POST'&&route==='/theme'&&themes.includes(get('value'))){
        theme=get('value')
        if(!demo){
          await mkdir(prefs,{recursive:true})
          await writeFile(join(prefs,'settings.json'),JSON.stringify({theme}),'utf8')
        }
        return send(200,{theme})
      }
      if(req.method==='POST'&&route==='/window'){
        if(embedded)return send(403,{ok:false})
        if(changing)return send(409,{ok:false})
        const action=get('action')
        changing=true
        const ok=await windowControl(action).finally(()=>{changing=false})
        if(ok && ['pin','unpin'].includes(action))pinned=action==='pin'
        return send(200,{ok,pinned})
      }
      return send(404,{})
    }catch{send(500,{error:'读取本地数据失败'})}
  })
  server.listen(0,'127.0.0.1')
  await new Promise((yes,no)=>{server.once('listening',yes);server.once('error',no)})
  origin='http://127.0.0.1:'+server.address().port
  const url=origin+'/#'+secret
  // A hidden Codex chat can queue a preview. A background tab can suspend JS timers.
  const idle=setInterval(()=>{
    for(const page of livePages)if(!page.writableNeedDrain)page.write(': pulse\n\n')
    const timeout=embedded&&!visited?60*60*1000:180000
    if(!scanning&&!livePages.size&&Date.now()-activity>timeout)server.close()
  },15000)
  idle.unref()
  server.on('close',()=>clearInterval(idle))
  if(launch){
    if(!await windowControl(mode,url)){server.close();throw Error('无法启动 Edge 或 Chrome，请检查浏览器安装。')}
    if(process.connected)process.send({opened:true},()=>process.disconnect())
  }else if(embedded && process.connected && !quiet){
    process.send({opened:true,url},()=>process.disconnect())
  }else if(!quiet)console.log(url)
  return {server,url}
}
// Windows Codex homes and plugin caches can be directory junctions.
function isEntrypoint(){
  if(typeof import.meta.main==='boolean')return import.meta.main
  try{return !!process.argv[1] && realpathSync(process.argv[1])===realpathSync(script)}
  catch{return false}
}
if(isEntrypoint()){
  const auto=args.includes('--auto')
  if(auto){
    if(args.length!==1)process.exit(0)
    const {claimAuto}=await import('./lib/auto.mjs')
    if(!await claimAuto({home}))process.exit(0)
  }
  const panel=auto||args.includes('--panel')
  const mode=args.find(a=>layouts.includes(a))||(panel?'side':'overview')
  if(panel||args.includes('--open')){
    const child=spawn(process.execPath,[script,panel?'--embedded':'--launch',mode,...(demo?['--demo']:[])],
      {detached:true,stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,cwd:root})
    let ok=false
    child.once('message',message=>{
      ok=message.opened===true
      if(ok)console.log(panel?message.url:'Codex Pulse 已启动')
      child.unref()
    })
    child.once('error',()=>{console.error('无法启动面板');process.exitCode=1})
    child.once('exit',()=>{if(!ok){console.error('启动失败，请检查 Node.js、Edge 或 Chrome。');process.exitCode=1}})
  }else start({mode,embedded:args.includes('--embedded'),launch:args.includes('--launch')}).catch(e=>{console.error(e.message);process.exitCode=1})
}
