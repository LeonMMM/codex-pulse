import {dirname,join,resolve,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {homedir} from 'node:os'
import {preferences,setAuto} from './auto-config.mjs'
import {readFileSync,existsSync,statSync,readdirSync,mkdirSync,copyFileSync,writeFileSync} from 'node:fs'

const base=dirname(fileURLToPath(import.meta.url))
const app=process.env.LOCALAPPDATA
const home=process.env.CODEX_HOME||join(homedir(),'.codex')
const market='pulse-local', name='codex-pulse', plugin=name+'@'+market
function locate(){
  const candidates=[process.env.CODEX_APP_RUNTIME_CLI_PATH]
  const roots=[app]
  const packages=join(app,'Packages')
  if(existsSync(packages))roots.push(...readdirSync(packages).filter(n=>/^OpenAI\.Codex_[a-z0-9]+$/i.test(n)).map(n=>join(packages,n,'LocalCache','Local')))
  for(const root of roots){
    const folder=join(root,'OpenAI','Codex','bin')
    if(existsSync(folder))candidates.push(...readdirSync(folder)
      .map(n=>join(folder,n,'codex.exe')).filter(f=>existsSync(f))
      .sort((a,b)=>statSync(b).mtimeMs-statSync(a).mtimeMs))
  }
  return candidates.find(p=>p&&existsSync(p))||'codex.exe'
}
function run(){
  if(process.platform!=='win32'||!app) throw Error('安装程序适用于 Windows。')
  if(process.argv.includes('--disable-auto')){
    setAuto(home,false)
    console.log('已关闭新对话自动打开，手动面板仍可用。')
    return
  }
  const cli=locate()
  let installed=join(app,'CodexPulse','marketplace')
  const invoke=(...args)=>{
    let raw
    try{raw=execFileSync(cli,['plugin',...args,'--json'],{encoding:'utf8',windowsHide:true,timeout:60000,stdio:['ignore','pipe','pipe']})}
    catch(e){throw Error(e.code==='ENOENT'?'找不到 Codex CLI，请安装或更新 Codex 桌面端。':(e.stderr||e.message).toString().slice(0,600))}
    return JSON.parse(raw)
  }
  const source=invoke('marketplace','list').marketplaces.find(m=>m.name===market)
  const normal=p=>resolve(p.replace(/^\\\\\?\\/, '')).toLowerCase()
  // MSIX remaps LocalAppData while Codex is running. Explorer sees the physical directory.
  if(source && normal(source.root)!==normal(installed)){
    const sub=relative(normal(join(app,'Packages')),normal(source.root))
    if(!/^openai\.codex_[a-z0-9]+\\localcache\\local\\codexpulse\\marketplace$/i.test(sub))
      throw Error('检测到其他同名插件源，已停止以保留既有配置。')
    installed=source.root
  }
  const marker=join(installed,'.pulse-origin')
  const owned=existsSync(marker)&&readFileSync(marker,'utf8')===plugin
  if(existsSync(installed)&&!owned)throw Error('目标目录已有其他文件，请先检查 '+installed)
  if(process.argv.includes('--remove')){
    if(!owned||!source)throw Error('未找到由此安装程序管理的插件源。')
    setAuto(home,false)
    const list=invoke('list','--marketplace',market).installed
    if(list.some(p=>p.pluginId===plugin))invoke('remove',plugin)
    invoke('marketplace','remove',market)
    console.log('已移除 Codex 插件与本地源的注册。保留的文件目录为 '+dirname(installed))
    return
  }
  const [major,minor]=process.versions.node.split('.').map(Number)
  if(major<22||(major===22&&minor<13))throw Error('请使用 Node.js 22.13 或更高版本。')
  mkdirSync(installed,{recursive:true})
  writeFileSync(marker,plugin)
  const files=['.agents/plugins/marketplace.json',
    ...['.codex-plugin/plugin.json','skills/pulse/SKILL.md','pulse.mjs','run.cmd','lib/reader.mjs','lib/report.mjs','lib/example.mjs','lib/auto.mjs',
      'win/window.cs','win/window.ps1','web/app.js','web/index.html','web/pulse.svg','web/style.css'].map(p=>'plugins/'+name+'/'+p)]
  for(const file of files){
    const dest=join(installed,file)
    mkdirSync(dirname(dest),{recursive:true})
    copyFileSync(join(base,file),dest)
  }
  if(!source){
    const record=invoke('marketplace','add',installed)
    if(record.marketplaceName!==market)throw Error('Codex 返回的插件源名称不匹配。')
  }
  const item=invoke('add',plugin)
  if(item.pluginId!==plugin)throw Error('Codex 返回的插件名称不匹配。')
  const enabled=invoke('list','--marketplace',market).installed.some(p=>p.pluginId===plugin&&p.installed&&p.enabled)
  if(!enabled)throw Error('Codex 尚未启用插件，请检查插件管理页。')
  for(const file of files.slice(1)){
    const copy=join(item.installedPath,file.split('/').slice(2).join('/'))
    if(!readFileSync(copy).equals(readFileSync(join(base,file))))throw Error('插件缓存校验未通过，文件 '+file)
  }
  console.log('已安装并启用 Codex Pulse '+item.version+'，文件校验通过。\n'+item.installedPath)
  if(process.argv.includes('--manual'))setAuto(home,false)
  if(process.argv.includes('--enable-auto')||preferences(home).enabled===true){
    const file=setAuto(home,true,join(item.installedPath,'run.cmd'))
    console.log('已设置新对话首轮自动尝试打开右侧面板，个人指令位于 '+join(home,file))
  }else console.log('请在 Codex 的新对话里输入 @Codex Pulse 在右侧打开面板。')
}
try{run()}catch(e){console.error(e.message);process.exitCode=1}
