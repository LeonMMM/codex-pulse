import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {setAuto,preferences} from '../package/auto-config.mjs'
const p="C:\\示例路径\\O'Brien Demo\\codex-pulse\\1.2.0\\run.cmd"
function home(t){
  const dir=mkdtempSync(fileURLToPath(new URL('./.pulse-pref-',import.meta.url)))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('user instructions are preserved on opt-in, upgrades, and disable',t=>{
  const root=home(t),file=join(root,'AGENTS.md')
  const original='\uFEFF# 项目约定\r\n\r\n保留本行'
  writeFileSync(file,original)
  setAuto(root,true,p)
  const before=preferences(root)
  assert.equal(before.enabled,true)
  setAuto(root,true,p.replace('1.2.0','2.0.0'))
  assert.equal(preferences(root).since,before.since)
  const merged=readFileSync(file,'utf8')
  assert.equal(merged.match(/codex-pulse:auto:begin/g).length,1)
  assert.ok(merged.includes("& 'C:/示例路径/O''Brien Demo/codex-pulse/2.0.0/run.cmd' --auto"))
  assert.ok(merged.includes('open_in_codex'))
  assert.ok(!merged.includes('1.2.0/run.cmd'))
  setAuto(root,false)
  assert.equal(readFileSync(file,'utf8'),original)
  assert.equal(preferences(root).enabled,false)
})
test('existing override gets priority, other edits remain on disable',t=>{
  const root=home(t),file=join(root,'AGENTS.override.md')
  writeFileSync(file,'已有内容')
  assert.equal(setAuto(root,true,p),'AGENTS.override.md')
  writeFileSync(file,readFileSync(file,'utf8')+'\n用户新内容')
  setAuto(root,false)
  assert.equal(readFileSync(file,'utf8'),'已有内容\n用户新内容')
  assert.ok(!existsSync(join(root,'AGENTS.md')))
})
test('incomplete markers are not overwritten',t=>{
  const root=home(t),file=join(root,'AGENTS.md')
  const custom='<!-- codex-pulse:auto:begin -->\n未知内容'
  writeFileSync(file,custom)
  assert.throws(()=>setAuto(root,true,p))
  assert.equal(readFileSync(file,'utf8'),custom)
})
