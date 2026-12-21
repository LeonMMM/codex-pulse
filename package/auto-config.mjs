import {join} from 'node:path'
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync,lstatSync,unlinkSync} from 'node:fs'
import {randomUUID} from 'node:crypto'

const begin='<!-- codex-pulse:auto:begin -->'
const end='<!-- codex-pulse:auto:end -->'
const normal='AGENTS.md',override='AGENTS.override.md'
const read=(file)=>{
  if(!existsSync(file))return ''
  if(!lstatSync(file).isFile())throw Error('自动打开设置仅支持普通文件。')
  const b=readFileSync(file)
  if(b.includes(0)||!Buffer.from(b.toString()).equals(b))throw Error('请先将个人指令保存为 UTF-8。')
  return b.toString()
}
function replaceFile(path,before,after){
  if(before===after)return
  const temp=path+'.'+randomUUID()+'.tmp'
  writeFileSync(temp,after,{flag:'wx',mode:0o600})
  try{
    if(read(path)!==before)throw Error('文件已被其他程序更新，未覆盖。')
    renameSync(temp,path)
  }finally{if(existsSync(temp))unlinkSync(temp)}
}
export function ruleFor(entry){
  const file=entry.replaceAll('\\','/').replaceAll("'","''")
  if(/[\r\n`<>]/.test(file))throw Error('安装路径不能安全写入指令。')
  return [begin,
    '## Codex Pulse · 新对话自动打开',
    '用户已选择在每个新对话中自动打开 Codex Pulse。仅在本机 Windows Codex 桌面端主对话收到第一条用户消息时，若有 open_in_codex 工具，请顺带打开右侧面板。恢复旧对话、子智能体、自动化、CLI、用户要求跳过或已明确指定 Pulse 操作时，不重复执行。',
    "用一次 functions.exec 调用，在内部执行 PowerShell 命令 `& '"+file+"' --auto`。仅当输出为单个 http://127.0.0.1:<端口>/#<43 位 base64url> 时，把完整 URL 直接传给 mcp__codex_app__open_in_codex({placement:'right',target:{type:'browser',url}})。不要打印或转发临时链接，不开独立窗口。输出为空、不可用或失败时跳过，不影响用户任务。",
    end].join('\n')
}
export function preferences(home){
  const path=join(home,'codex-pulse','auto.json')
  const body=read(path)
  return body?JSON.parse(body):{enabled:false}
}
function strip(text){
  if(!text.includes(begin)&&!text.includes(end))return text
  if(text.split(begin).length!==2||text.split(end).length!==2||text.indexOf(end)<text.indexOf(begin))
    throw Error('个人指令中的 Pulse 区块标记不完整，未改写。')
  const i=text.indexOf(begin),j=text.indexOf(end)+end.length
  return text.slice(0,i)+text.slice(j).replace(/^\r?\n/,'')
}
export function setAuto(home,enabled,entry){
  const directory=join(home,'codex-pulse'),prefFile=join(directory,'auto.json')
  const previous=read(prefFile)
  const pref=previous?JSON.parse(previous):{enabled:false}
  if(!enabled&&!previous)return
  const target=read(join(home,override)).trim()?override:normal
  const names=new Set([target])
  if([normal,override].includes(pref.name))names.add(pref.name)
  const changes=[]
  for(const name of names){
    const path=join(home,name),before=read(path),base=strip(before)
    // Prefix the bounded block, so even a file without a final newline is restored byte-for-byte.
    const withMark=base.startsWith('\uFEFF')
    const after=enabled&&name===target?(withMark?'\uFEFF':'')+ruleFor(entry)+'\n'+(withMark?base.slice(1):base):base
    if(before!==after)changes.push({path,before,after})
  }
  const since=pref.enabled&&pref.since?pref.since:Date.now()
  const newPref=JSON.stringify({enabled,since,name:target})+'\n'
  mkdirSync(directory,{recursive:true})
  if(!enabled)replaceFile(prefFile,previous,newPref)
  for(const c of changes)replaceFile(c.path,c.before,c.after)
  if(enabled)replaceFile(prefFile,previous,newPref)
  return target
}
