'use strict'
const $=s=>document.querySelector(s)
const root=document.documentElement,main=$('#main'),header=$('#header')
const secret=location.hash.slice(1)||sessionStorage.getItem('pulse-key')
if(location.hash){sessionStorage.setItem('pulse-key',secret);history.replaceState(null,'','/')}
const embedded=root.dataset.embedded==='true'
const modes=embedded?{side:'任务',overview:'用量',mini:'指标'}:{overview:'用量概览',side:'任务侧栏',mini:'迷你窗'}
const themes={auto:'自动主题',light:'浅色主题',dark:'深色主题'}
const icons={
 overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 side:'M3 4h18v16H3zM14 4v16M6 9h5M6 13h3',mini:'M3 4h18v16H3zM10 11h8v6h-8z',
 pin:'M8 3h8l-1 8 4 4H5l4-4zM12 15v7',refresh:'M21 11a9 9 0 1 0-2 7M21 4v7h-7',
 auto:'M3 4h18v13H3zM8 21h8M12 17v4',light:'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5',
 dark:'M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z',info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5M12 7.7v.3',
 requests:'M5 6h14l-3-3M19 6l-3 3M19 18H5l3 3M5 18l3-3',
 token:'m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
 cache:'M13 2 4 14h7l-1 8 10-13h-8z',cash:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M15 8H11a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9M12 6v2M12 16v2',
 user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
 date:'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18',filter:'M3 6h18M6 12h12M9 18h6',
 git:'M6 3v12m3 3a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M18 9q0 7-9 8',
 folder:'M2 5h8l2 3h10v12H2z',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
 check:'m4 12 5 5L20 6',down:'m6 9 6 6 6-6',up:'m6 15 6-6 6 6',arrow:'m9 5 7 7-7 7',
 activity:'M2 12h5l3-9 4 18 3-9h5',agent:'M4 7h16v13H4zM12 3v4M8 12v2M16 12v2M2 11v5M22 11v5',
 dots:'M5 11v2M12 11v2M19 11v2'
}
const icon=(name,size=16)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[name]}"/></svg>`
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const n=v=>v==null?'—':v.toLocaleString('en-US',{maximumFractionDigits:1})
const compact=v=>v==null?'—':v>=1e9?n(v/1e9)+'B':v>=1e6?n(v/1e6)+'M':v>=1000?n(v/1000)+'K':n(v)
const pct=v=>v==null?'—':n(v)+'%'
const money=v=>v==null?'—':(v>0&&v<.01?'< $0.01':'$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}))
const duration=ms=>ms==null?'—':ms<1000?n(ms)+' ms':(ms/1000).toFixed(2)+' s'
const pad=i=>String(i).padStart(2,'0')
const date=t=>{const d=new Date(t);return pad(d.getMonth()+1)+'/'+pad(d.getDate())}
const time=(t,full=false)=>{const d=new Date(t);return pad(d.getHours())+':'+pad(d.getMinutes())+(full?':'+pad(d.getSeconds()):'')}
const stamp=t=>date(t)+' '+time(t)
const clamp=v=>Math.min(100,Math.max(0,v||0))
const tip=s=>' data-tip="'+esc(s)+'"'
const label=(txt,v)=>' aria-label="'+esc(txt)+'" title="'+esc(v||txt)+'"'
const control=(key,name,text,cls='')=>`<button data-act="${key}" class="icon ${cls}"${label(text)}>${icon(name,17)}</button>`
const blank=txt=>`<div class="empty">${txt}</div>`
const palette=['var(--blue)','var(--teal)','var(--purple)','var(--orange)','var(--red)']
const swatch=(c=0)=>`<i class="swatch" style="--ink:${palette[c%5]}"></i>`
const statuses={running:'进行中',completed:'已完成',aborted:'已中断',failed:'有错误',idle:'待命'}
const origins={all:'全部来源',desktop:'桌面端',cli:'命令行',agent:'子智能体',other:'其他'}
let mode=root.dataset.mode,state,filters={},sortBy='total',toastTimer,pending=0,busy=false,settingsOpen=false
let showProject=sessionStorage.getItem('showProject')==='yes'
function say(s){
  const t=$('#toast');t.hidden=false;t.textContent=s;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,2800)
}
async function api(url,method='GET'){
  const resp=await fetch(url,{method,headers:{Authorization:'Bearer '+secret},cache:'no-store'})
  if(!resp.ok)throw Error(String(resp.status))
  return resp.json()
}
function select(key,selected,items,ico,title){
  const opts=Object.entries(items).map(([k,v])=>`<option value="${esc(k)}" ${selected===k?'selected':''}>${esc(v)}</option>`).join('')
  return `<label class="selector ${key}">${ico?icon(ico,15):''}<select data-select="${key}" aria-label="${title}">${opts}</select>${icon('down',13)}</label>`
}
function drawHeader(){
  const small=embedded||mode!=='overview',r=state
  const nav=Object.entries(modes).map(([k,t])=>`<button data-act="${k}" class="tab ${mode===k?'active':''}" aria-pressed="${mode===k}" ${label(t)}>${icon(k)}<span>${t}</span></button>`).join('')
  const s=r.focus
  const logo=`<div class="brand"><img src="/pulse.svg" alt=""><strong>Codex Pulse</strong></div>`
  const project=`<div class="project"${tip((s?.project||'')+' · '+(s?.branch||'无分支'))}>${icon('folder',15)}<b>${esc(s?.project||'Codex Pulse')}</b>${s?.branch?icon('git',14)+'<span>'+esc(s.branch)+'</span>':''}</div>`
  header.innerHTML=`<div class="bar">${!embedded&&mode==='mini'?project:logo}${r.demo?'<b class="demo">示例</b>':''}<nav>${nav}</nav>
    <div class="tools">${small?'':`<span class="live" ${tip('每 4 秒检查本地日志增量')}>${time(r.now,true)} 更新</span>${control('refresh','refresh','立即刷新')}<i class="vline"></i>`}
    ${small?'':control('repo','git',showProject?'隐藏项目和 Git 分支':'显示项目和 Git 分支',showProject?'active':'')}
    ${embedded?'':control('pin','pin',r.pinned?'取消置顶':'跨窗口置顶',r.pinned?'active':'')}
    ${control('theme',r.theme,themes[r.theme]+' · 点击切换')}
    ${small&&!embedded?'':control('info','info','统计说明')}</div></div>`
  if(!small&&showProject)header.innerHTML+='<div class="project-strip">'+project+
    (s&&!s.branch?'<span>无 Git 分支</span>':'')+'<span>'+esc(s?.model)+'</span>'+
    '<button data-act="side">查看会话 '+icon('arrow',13)+'</button></div>'
}
function spark(values,col){
  if(values.length<2)return ''
  const max=Math.max(1,...values)
  const points=values.map((v,i)=>[i*200/(values.length-1),31-28*(v||0)/max])
  const line=points.map(([x,y],i)=>(i===0?'M':'L')+x.toFixed(1)+' '+y.toFixed(1)).join(' ')
  return `<svg class="spark" viewBox="0 0 200 34" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="fill${col}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".20"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path fill="url(#fill${col})" d="${line} L200 34H0Z"/><path d="${line}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`
}
function cards(){
  const r=state,m=r.metrics
  const rows=[
    ['requests','请求次数',n(m.count),n(r.usage.chats.length)+' 个活跃对话','count','按已记录用量的模型请求统计，不等于消息条数'],
    ['token','Token 用量',compact(m.total),'输出 '+compact(m.output),'total','合计 '+n(m.total)+' · 输入 '+n(m.input)+' · 输出 '+n(m.output)],
    ['cache','缓存命中率',pct(m.hit),'命中 '+compact(m.cached),'hit','命中输入 '+n(m.cached)+' / 总输入 '+n(m.input)],
    ['cash','参考费用',money(m.cost),m.priced<m.count?'已计价 '+m.priced+' / '+m.count:'API 标准价','cost','美元估算，非订阅账单。仅计入有已知单价的请求']
  ]
  return '<section class="cards">'+rows.map(([ico,title,val,note,k,help],i)=>`<article class="metric" style="--ink:${palette[[0,2,1,3][i]]}" ${tip(help)}>
    <div class="metric-head">${icon(ico,16)}${title}</div><div class="number"><b>${val}</b><span>${note}</span></div>${spark(r.tiles.map(t=>t[k]),i)}</article>`).join('')+'</section>'
}
function heat(){
  const {days,start,now}=state
  const peak=Math.max(1,...days.flatMap(d=>d.hours))
  const shade=v=>v===0?0:1+Math.min(4,Math.floor(5*Math.sqrt(v/peak)))
  const visible=days.length>8?days.slice(-7):days
  const rows=visible.map(({t,hours})=>`<div class="heat-row"><span>${date(t)}</span>${hours.map((v,h)=>{
    const dt=new Date(t);dt.setHours(h)
    const out=+dt>now||+dt+3600000<=start
    return `<i class="cell lvl${out?'x':shade(v)}" ${tip(date(t)+' '+pad(h)+':00 · '+(out?'统计区间外':n(v)+' 次请求'))}></i>`
  }).join('')}</div>`).join('')
  const hours=`<div class="heat-row hours"><span></span>${Array.from({length:24},(_,h)=>`<span>${h%3===0||h===23?pad(h):''}</span>`).join('')}</div>`
  return `<article class="heat"><div class="section-head"><h2>请求热力图</h2><span class="muted">${days.length>8?'最近 7 天 · ':''}本地时间</span></div>
    <div class="matrix">${rows+hours}</div>
    <div class="heat-legend"><span>${state.metrics.count?'单小时峰值 '+n(Math.max(...visible.flatMap(d=>d.hours)))+' 次':'当前区间无请求'}</span><div>少 ${[0,1,2,3,4,5].map(i=>`<i class="cell lvl${i}"></i>`).join('')} 多</div></div></article>`
}
function ring(q,i,size=52){
  const ok=q&&!q.expired, value=ok?100-q.used:null
  const color=ok&&value<=10?'var(--red)':palette[i]
  return `<div class="ring" style="width:${size}px;height:${size}px;color:${color}"${tip(ok?'已用 '+pct(q.used)+' · 剩余 '+pct(value):'无有效额度快照')}>
    <svg viewBox="0 0 42 42"><circle cx="21" cy="21" r="18" pathLength="100" stroke="var(--track)"/><circle cx="21" cy="21" r="18" pathLength="100" stroke="currentColor" stroke-linecap="round" stroke-dasharray="${clamp(value)} 100" opacity="${value>0?1:0}"/></svg>
    <b>${pct(value)}</b></div>`
}
function quota(compactView=false){
  const [short,week]=state.limits
  const plan=(week||short)?.plan
  const pace=week&&!week.expired&&week.reset?clamp(100-(week.reset-state.now)/6048000):null
  const remaining=week&&!week.expired?100-week.used:null
  const rows=state.limits.map((q,i)=>`<div class="quota-row">${ring(q,i,compactView?43:51)}
    <div><b>${i?'每周':'5 小时'}额度</b><span>${!q?'未提供':q.expired?'快照已过期':q.reset?stamp(q.reset)+' 重置':'重置时间未知'}</span></div></div>`).join('')
  const gap=pace==null?null:remaining-(100-pace)
  return `<article class="quota"><div class="section-head"><h2>额度剩余</h2>${plan?`<span class="pill">${esc(plan)}</span>`:''}
    <span class="muted" ${tip('额度来自所选会话账号的最近记录，与来源筛选无关')}>${(week||short)?time(Math.max(week?.t||0,short?.t||0))+' 快照':'暂无快照'}</span></div>
    <div class="quota-body">${rows}</div><div class="pace" ${tip('刻度按 7 天均匀消耗计算，仅作参考。色条为实际剩余额度')}>
    <div><span>7 天匀速参考</span><b>${gap==null?'—':(gap>=0?'节省 ':'超用 ')+n(Math.abs(gap))+' 个百分点'}</b></div>
    <div class="track"><i style="width:${clamp(remaining)}%"></i>${pace==null?'':`<em style="left:${100-pace}%"></em>`}</div></div></article>`
}
function trends(series,small=false){
  const W=320,H=96, left=1, w=W-2
  const max=Math.max(1,...series.map(p=>p.speed||0))
  const x=i=>left+i*w/Math.max(1,series.length-1)
  const y=(v,m)=>H-5-(H-10)*v/m
  function line(k,m,c){
    let valid=false,d=''
    for(const [i,p] of series.entries()){
      if(p[k]==null){valid=false;continue}
      d+=(valid?'L':'M')+x(i)+' '+y(p[k],m)+' ';valid=true
    }
    return `<path d="${d}" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
  }
  const speed=series.findLast(p=>p.speed!=null)?.speed
  const last=series.at(-1)?.hit
  const graph=`<div class="chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${[5,33,62,91].map(a=>`<path stroke="var(--line)" stroke-dasharray="3 3" d="M0 ${a}h${W}"/>`).join('')}
    ${line('hit',100,palette[1])}${line('speed',max,palette[0])}
    ${series.map((p,i)=>`<rect x="${x(i)-w/Math.max(1,series.length-1)/2}" width="${w/Math.max(1,series.length-1)+.1}" height="96" fill="transparent" ${tip(time(p.t,true)+' · '+n(p.speed)+' tok/s · 命中 '+pct(p.hit))}/>`).join('')}
  </svg></div>`
  return `<article class="trend"><div class="section-head"><h2>速度与缓存</h2><span class="muted">最近 ${series.length} 次请求</span></div>
    <div class="legend"><span ${tip('蓝线按采样内峰值归一化，按日志间隔估算，可能包含等待时间')}>${swatch()}约 ${n(speed)} tok/s</span><span>${swatch(1)}命中 ${pct(last)}</span></div>
    ${series.length>=2?graph:blank('至少需要两次请求')}</article>`
}

function models(){
  const {metrics:m,models:list}=state
  const share=(a,b)=>a!=null&&b?100*a/b:null
  const sorted=[...list].sort((a,b)=>(b[sortBy]||0)-(a[sortBy]||0))
  const field=sortBy==='cost'?'费用':'Token'
  const colored=sorted.map(a=>{
    const c=list.indexOf(a)%5
    return `<i style="background:${palette[c]};width:${clamp(share(a[sortBy],m[sortBy]))}%" ${tip(a.name+' · '+pct(share(a[sortBy],m[sortBy])))}></i>`
  }).join('')
  const rows=sorted.map(a=>{
    const c=list.indexOf(a)%5
    const ok=a.ok||0, failed=a.failed||0
    return `<tr><td><div class="modelname" ${tip(a.name+' · '+n(a.count)+' 次请求')}>${swatch(c)}<b>${esc(a.name)}</b></div></td>
    <td ${tip(n(a.total)+' Token')}>${compact(a.total)}</td>
    <td ${tip(a.priced+' / '+a.count+' 次已计价')}>${money(a.cost)}${a.priced&&a.priced<a.count?'*':''}</td>
    <td class="share">${pct(share(a[sortBy],m[sortBy]))}</td><td>${pct(a.hit)}</td>
    <td ${tip(n(a.timed)+' 个首字耗时样本')}>${duration(a.ttft)}</td><td ${tip('本地轮次 · 完成 '+ok+' · 失败 '+failed)}><span class="health ${failed?'warn':ok?'good':''}">${failed?'异常':ok?'正常':'—'}</span></td></tr>`
  }).join('')
  return `<article class="models"><div class="section-head"><h2>模型明细</h2><div class="seg">${[['total','Token'],['cost','费用']].map(([k,v])=>`<button data-act="sort-${k}" class="${k===sortBy?'active':''}">${v}占比</button>`).join('')}</div></div>
  <div class="mix">${colored}</div><div class="scroll"><table><thead><tr><th>模型</th><th>Token</th><th>费用</th><th>${field}占比</th><th>命中率</th><th>首字耗时</th><th>健康</th></tr></thead><tbody>${rows}</tbody></table></div>${rows?'':blank('没有符合条件的模型请求')}</article>`
}
let dimension='chats',projectFilter='',pageIndex=0,expandedRow=''
function tokenUsage(){
  const {chats,projects}=state.usage
  const byKey=new Map(projects.map(p=>[p.key,p]))
  const selected=byKey.get(projectFilter)
  const isProject=dimension==='projects'
  const rows=isProject?projects:selected?chats.filter(c=>c.project===selected.key):chats
  const total=selected?.total??state.metrics.total
  const pages=Math.max(1,Math.ceil(rows.length/5))
  pageIndex=Math.min(pageIndex,pages-1)
  const tabs=[['chats','按对话'],['projects','按项目']].map(([key,name])=>
    `<button data-act="usage-${key}" aria-pressed="${dimension===key}" class="${dimension===key?'active':''}">${name}</button>`).join('')
  const items=rows.slice(pageIndex*5,pageIndex*5+5).map(r=>{
    const share=total?100*r.total/total:0,open=expandedRow===r.key
    const meta=isProject?n(r.chats)+' 个对话 · '+n(r.count)+' 次请求':
      byKey.get(r.project).name+' · '+stamp(r.start)+' · '+r.key.slice(0,5)
    const info='输入 '+n(r.input)+'（含缓存 '+n(r.cached)+'） · 输出 '+n(r.output)+' · '+n(r.count)+' 次请求'+
      (r.agentTokens?' · 其中子智能体 '+n(r.agentTokens)+' Token':'')
    return `<button class="usage-row" data-act="usage-row-${r.key}" ${isProject?'':('aria-expanded="'+open+'"')}>
      <span class="usage-title">${icon(isProject?'folder':'side',14)}<b>${esc(r.name)}</b></span>
      <strong>${n(r.total)}</strong><span class="usage-share">${share>0&&share<.1?'&lt;0.1%':pct(share)}</span>
      ${icon(isProject?'arrow':open?'up':'down',14)}
      <span class="usage-meta">${esc(meta)}</span>
      <span class="track"><i style="width:${clamp(share)}%"></i></span>
      ${open?`<span class="usage-extra">${esc(r.name)}<br>${esc(meta)}<br>${esc(info)}</span>`:''}
    </button>`
  }).join('')
  return `<article class="token-usage"><div class="section-head"><h2>Token 分类</h2><div class="seg">${tabs}</div></div>
    ${selected?`<button class="usage-back" data-act="usage-projects">‹ 全部项目</button> <b class="usage-selected">${esc(selected.name)}</b>`:''}
    <div class="usage-caption">${n(rows.length)} 个${isProject?'项目':'对话'} · ${n(total)} Token · ${selected?'项目内占比':'总量占比'}</div>
    ${selected?`<div class="usage-caption">输入 ${n(selected.input)}（含缓存 ${n(selected.cached)}） · 输出 ${n(selected.output)}</div>`:''}${items||blank('当前筛选范围暂无用量')}
    <div class="usage-bottom"><span>${isProject?'点项目查看所属对话':'含关联子智能体 · 点对话看明细'}</span>
    ${pages>1?`<div><button data-act="usage-prev" aria-label="上一页" ${pageIndex?'':'disabled'}>‹</button>${pageIndex+1} / ${pages}<button data-act="usage-next" aria-label="下一页" ${pageIndex+1===pages?'disabled':''}>›</button></div>`:''}</div></article>`
}
function usageAction(act){
  if(act==='usage-prev'||act==='usage-next'){
    pageIndex+=act==='usage-prev'?-1:1
    expandedRow=''
  }else if(act.startsWith('usage-row-')&&dimension==='chats'){
    const key=act.slice(10)
    expandedRow=expandedRow===key?'':key
  }else{
    projectFilter=act.startsWith('usage-row-')?act.slice(10):''
    dimension=act==='usage-projects'?'projects':'chats'
    pageIndex=0
    expandedRow=''
  }
  render()
}

function overview(){
  const r=state
  const periods={week:r.weekFallback?'本周额度 · 暂用近 7 天':'本周额度周期',today:'今天','24h':'近 24 小时','7d':'近 7 天','30d':'近 30 天'}
  const accts=Object.fromEntries([['all','全部账号'],...r.accounts.map(a=>[a,a==='unknown'?'未知账号':'账号 · '+a])])
  return `<div class="page">
    <div class="heading"><div><h1>用量概览</h1><span class="muted">${stamp(r.start)} — ${stamp(r.now)}</span></div>
    <div class="filters">${select('period',r.period,periods,'date','统计周期')}${select('source',r.source,origins,'filter','来源')}${select('account',r.account,accts,'user','账号')}</div></div>
    ${!r.sessions.length?'<div class="notice">还没有找到会话。完成一次本机 Codex 请求后，面板会自动更新。</div>':''}
    ${r.skipped?`<div class="notice">有 ${n(r.skipped)} 份会话文件无法读取，统计可能不完整。</div>`:''}
    ${cards()}<section class="grid">${tokenUsage()}${heat()}${quota()}${models()}${trends(r.chart)}</section>
    <footer><span>${r.demo?'演示数据 · 不读取本机会话':'仅本机记录 · 费用按 API 标准价估算'}${r.account==='all'&&r.selected?' · 额度与周期取账号 '+esc(r.selected.slice(0,6)):''}</span><button data-act="info">统计说明 ${icon('arrow',13)}</button></footer></div>`
}
function contextData(f){
  const c=f?.context
  if(!c)return {}
  const segments=[['缓存输入',c.cached||0],['新输入',Math.max(0,c.input-c.cached)],['常规输出',Math.max(0,c.output-c.reasoning)],['推理输出',c.reasoning||0]]
  const value=c.limit?100*c.used/c.limit:null
  const bar=`<div class="mix contextbar">${segments.map(([k,v],i)=>`<i ${tip(k+' · '+n(v))} style="background:${palette[i]};width:${clamp(100*v/(c.limit||c.used))}%"></i>`).join('')}</div>`
  return {value,segments,bar,used:compact(c.used)+' / '+compact(c.limit)}
}
function stateTag(s){
  const stale=s.status==='running' && state.now-s.updated>600000
  return `<span class="tag ${stale?'':esc(s.status)}">${stale?'待更新':statuses[s.status]||'未知'}</span>`
}
function side(){
  const {focus:f,sessions}=state
  if(!f)return `<div class="panel">${blank('暂无会话 · 等待本地请求')}${quota(true)}</div>`
  const {bar,segments,value,used}=contextData(f)
  const done=f.plan.filter(p=>p.status==='completed').length
  const tools=Object.entries(f.tools).sort((a,b)=>b[1]-a[1]),total=tools.reduce((n,e)=>n+e[1],0)
  const tasks=f.plan.map(p=>`<div class="step ${esc(p.status)}"><i>${p.status==='completed'?icon('check',12):''}</i><span>${esc(p.step)}</span></div>`).join('')
  const agents=f.agents.map(a=>`<button data-session="${a.key}" class="agent">${icon('agent',15)}<b>${esc(a.name)}</b><span>${compact(a.total)} tok</span>${stateTag(a)}${icon('arrow',14)}</button>`).join('')
  const complete=f.agents.filter(a=>a.status==='completed').length
  const agentBar=agents?`<div class="track"><i style="width:${complete/f.agents.length*100}%"></i></div>`:''
  const sessionList=Object.fromEntries([['auto','自动跟随 · '+(state.demo?'演示':'当前 / 最近会话')],...sessions.map(s=>[s.key,stamp(s.updated)+' · '+s.name+' · '+origins[s.source]])])
  return `<div class="panel"><div class="panel-title"><h1>${embedded?'当前任务':'任务侧栏'}</h1><span class="live">${time(state.now,true)}</span>${control('refresh','refresh','刷新')+(embedded?'':control('info','info','统计说明'))}</div>
    ${select('session',filters.session||'auto',sessionList,'clock','选择会话')}
    <article class="steps"><div class="section-head"><h2 ${tip(f.project)}>${esc(f.project)}</h2>${stateTag(f)}</div>
    <div class="repo">${icon('git',14)}<span>${esc(f.branch||'无 Git 分支')}</span><span>${esc(f.model)}</span></div>
    ${tasks?`<div class="task-count">步骤进度 <b>${done} / ${f.plan.length}</b></div><div class="track"><i style="width:${100*done/f.plan.length}%"></i></div>${tasks}`:`<p class="muted no-plan">本轮未记录步骤清单</p>`}
    <div class="counter"><span>模型请求 <b>${n(f.count)}</b></span><span>工具调用 <b>${n(total)}</b></span><span>错误记录 <b>${n(f.errors+f.toolErrors)}</b></span></div>
    ${tools.length?`<details id="tool-list"><summary>工具明细${icon('down',14)}</summary>${tools.map(([k,v])=>`<div class="tool"><span>${esc(k)}</span><b>${n(v)}</b></div>`).join('')}</details>`:''}</article>
    <article class="agents"><div class="section-head"><h2>关联子智能体</h2><span class="pill">${agents?'已完成 '+complete+' / '+f.agents.length:'0'}</span></div>${agentBar}${agents||blank('没有关联的子智能体')}</article>
    ${quota(true)}
    <article class="context"><div class="section-head"><h2>上下文</h2><span class="muted">${used||'—'}</span><b>${pct(value)}</b></div>${bar||blank('暂未记录上下文')}<div class="breakdown">${(segments||[]).map(([k,v],i)=>`<div>${swatch(i)}${k}<b>${compact(v)}</b></div>`).join('')}</div></article>
    ${trends(f.recent,true)}<footer>账号 ${esc(f.account.slice(0,6))} · 会话更新于 ${stamp(f.updated)}</footer></div>`
}
function mini(){
  const f=state.focus,{used,value,bar}=contextData(f)
  const speed=f?.recent.findLast(p=>p.speed!=null)?.speed,hit=f?.recent.at(-1)?.hit
  return `<div class="compact">
    <div class="micro-main"><button data-act="context" class="usage" aria-label="查看上下文分类"><div><b>上下文 ${pct(value)}</b><span>${used||'—'}</span></div>${bar||'<div class="track"></div>'}</button>
      ${state.limits.map((q,i)=>`<button class="micro-ring" data-act="quota">${ring(q,i,40)}<span>${i?'每周':'5 小时'}<br>${q&&!q.expired?'剩余':'未提供'}</span></button>`).join('')}</div>
    <button class="micro-bottom" data-act="trends" aria-label="查看速度与缓存趋势"><span class="live">${n(speed)} tok/s</span><span>命中 ${pct(hit)}</span><div class="micro-chart">${spark(f?.recent.map(x=>x.speed)||[],8)}${spark(f?.recent.map(x=>x.hit)||[],9)}</div><span>${time(state.now,true)}</span>${icon('arrow',13)}</button>
  </div>`
}
function embeddedMetrics(){
  const f=state.focus
  const {bar,segments,value,used}=contextData(f)
  return `<div class="panel">
    <div class="panel-title"><h1>会话指标</h1><span class="live">${time(state.now,true)}</span>${control('refresh','refresh','刷新')}</div>
    <article class="steps"><div class="section-head"><h2>${esc(f?.project||'暂无会话')}</h2>${f?stateTag(f):''}</div>
      <div class="repo">${icon('git',14)}<span>${esc(f?.branch||'无 Git 分支')}</span><span>${esc(f?.model)}</span></div></article>
    <article class="context"><div class="section-head"><h2>上下文</h2><span class="muted">${used||'—'}</span><b>${pct(value)}</b></div>${bar||blank('暂无数据')}<div class="breakdown">${(segments||[]).map(([k,v],i)=>`<div>${swatch(i)}${k}<b>${n(v)}</b></div>`).join('')}</div></article>
    ${quota(true)}${trends(f?.recent||[])}
  </div>`
}
function updateDock(){
  const dock=$('#dock')
  dock.hidden=!embedded || mode==='mini'
  if(dock.hidden)return
  const f=state.focus,{value,bar}=contextData(f)
  const speed=f?.recent.findLast(p=>p.speed!=null)?.speed
  const rings=state.limits.map((q,i)=>`<button data-act="quota">${ring(q,i,38)}<span>${i?'每周':'5 小时'}<br>${q&&!q.expired?'剩余':'暂无'}</span></button>`).join('')
  dock.innerHTML=`<div class="dock-body"><button data-act="context" class="readout"><span>上下文 <b>${pct(value)}</b></span>${bar||'<div class="track"></div>'}</button>${rings}<button data-act="trends" class="readout speed"><b>${n(speed)} tok/s</b><span>命中 ${pct(f?.recent.at(-1)?.hit)}</span></button></div>`
}
function dialog(what){
  const el=$('#info'), r=state, f=r.focus
  let body=''
  if(what==='context'){
    const {segments,used,value}=contextData(f)
    body=`<h2>上下文 · ${pct(value)} <small>${used||''}</small></h2><div class="breakdown">${(segments||[]).map(([k,v],i)=>`<div>${swatch(i)}${k}<b>${n(v)}</b></div>`).join('')||'暂无上下文记录'}</div>`
  }else if(what==='quota')body=quota(true)
  else if(what==='trends')body=trends(f?.recent||[],true)
  else body=`<h2>统计说明</h2>
  <p><b>数据范围</b>　每 4 秒检查本机 Codex 会话及归档的增量。不会上传记录，也不会读取登录凭证。账号使用匿名标识。任务侧栏展示当前或选定会话，不受概览的来源和日期筛选影响。</p>
  <p><b>额度</b>　按日志返回的时长识别 5 小时与 7 天窗口。周周期从重置时刻倒推 7 天，缺少有效数据时显示近 7 天。一次快照不等于实时余额。多账号时使用当前会话账号确定周期和额度。</p>
  <p><b>用量</b>　请求数来自含用量的模型响应。Token 总数包含缓存输入，缓存命中率为累计缓存输入除以总输入。色条展示最近一次请求的上下文估值。小折线按时间分成 32 段，空段置零。</p>
  <p><b>性能</b>　速度以请求间的日志时间估算，可能含等待。蓝线以样本峰值为上限，绿线以 100% 为上限。首字耗时为有记录轮次的均值。健康仅依据本地已完成与失败轮次，存在失败即提示异常，缺失时显示横线。</p>
  <p><b>费用</b>　按已知模型 API 标准单价估算美元值，缓存写按 30 分钟档，长上下文按适用档计。星号代表仅部分计价。未计加速、工具、附加费或订阅权益，不能当作账单。<a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noreferrer">查阅官方价格</a></p>
  <p><b>显示</b>　${embedded?'底部状态栏跟随所选会话。点击指标查看详情。':'点击图钉跨窗口置顶。'}主题依次切换自动、浅色、深色。自动模式优先采用可识别的客户端外观记录，否则跟随系统。关闭面板后本地服务会自动退出。</p>`
  $('#details').innerHTML=body
  el.showModal()
}
function render(){
  if(!state)return
  const open=$('#tool-list')?.open
  const focus=document.activeElement?.dataset
  const anchor=focus?.act?'[data-act="'+focus.act+'"]':focus?.select?'[data-select="'+focus.select+'"]':null
  root.dataset.mode=mode
  root.dataset.theme=state.theme==='auto'?state.clientTheme:state.theme
  drawHeader()
  main.innerHTML=mode==='overview'?overview():mode==='mini'?(embedded?embeddedMetrics():mini()):side()
  updateDock()
  if(open&&$('#tool-list'))$('#tool-list').open=true
  if(anchor)$(anchor)?.focus({preventScroll:true})
}
async function refresh(manual=false){
  const round=++pending
  try{
    const data=await api('/api?'+new URLSearchParams(filters))
    if(round!==pending)return
    state=data
    if(!settingsOpen||manual)render()
    if(manual)say('已更新本地记录')
  }catch{
    if(!state)main.innerHTML=`<div class="loading"><img src="/pulse.svg" alt=""><b>无法读取本地数据</b><span>请重新打开 Codex Pulse</span><button data-act="refresh">重试</button></div>`
    else say('同步中断 · 保留上次数据')
  }
}
function pick(key,value){
  if(key==='account')delete filters.session
  if(key!=='session'){projectFilter='';pageIndex=0;expandedRow=''}
  if(value==='auto')delete filters[key]
  else filters[key]=value
  settingsOpen=false
  refresh()
}
document.addEventListener('change',e=>{if(e.target.dataset.select)pick(e.target.dataset.select,e.target.value)})
document.addEventListener('pointerdown',e=>{settingsOpen=!!e.target.closest('select')})
document.addEventListener('focusout',e=>{if(e.target.matches('select'))settingsOpen=false})
document.addEventListener('keydown',e=>{if(e.key==='Escape')settingsOpen=false})
document.addEventListener('click',async e=>{
  const b=e.target.closest('button')
  if(e.target===$('#info'))$('#info').close()
  if(!b)return
  const act=b.dataset.act
  if(b.dataset.session){pick('session',b.dataset.session);window.scrollTo(0,0);return}
  if(!act)return
  if(act.startsWith('usage-')){usageAction(act);return}
  if(act==='refresh'){refresh(true);return}
  if(act==='repo'){showProject=!showProject;sessionStorage.setItem('showProject',showProject?'yes':'no');drawHeader();return}
  if(act.startsWith('sort-')){sortBy=act.slice(5);render();return}
  if(['info','context','quota','trends'].includes(act)){dialog(act);return}
  if(busy)return
  try{
    busy=true
    if(act==='theme'){
      const next={auto:'light',light:'dark',dark:'auto'}[state.theme]
      state.theme=(await api('/theme?value='+next,'POST')).theme
      render();say(themes[next]);return
    }
    if(act in modes || act==='pin'){
      const action=act==='pin'?(state.pinned?'unpin':'pin'):act
      if(act in modes){mode=act;render();window.scrollTo(0,0);if(embedded)return}
      if(embedded)return
      const result=await api('/window?action='+action,'POST')
      state.pinned=result.pinned;drawHeader()
      if(!result.ok)say(act==='pin'?'请在独立窗口中使用置顶':'已切换视图，可手动调整窗口')
    }
  }catch{say('未能完成操作，请重新打开面板')}finally{busy=false}
})
const tooltip=$('#tip')
document.addEventListener('pointermove',e=>{
  const item=e.target.closest('[data-tip]')
  if(!item||$('#info').open){tooltip.hidden=true;return}
  tooltip.textContent=item.dataset.tip;tooltip.hidden=false
  tooltip.style.left=Math.max(5,Math.min(innerWidth-tooltip.offsetWidth-8,e.clientX+12))+'px'
  tooltip.style.top=(e.clientY+tooltip.offsetHeight+20>innerHeight?Math.max(5,e.clientY-tooltip.offsetHeight-12):e.clientY+14)+'px'
})
for(const ev of ['pointerleave','click','scroll'])document.addEventListener(ev,()=>tooltip.hidden=true)
async function maintainConnection(){
  if(!secret)return
  try{
    const response=await fetch('/live',{headers:{Authorization:'Bearer '+secret},cache:'no-store'})
    if(!response.ok)return
    await response.body.pipeTo(new WritableStream({write(){}}))
  }catch{}
  setTimeout(maintainConnection,10000)
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
async function poll(){if(!document.hidden||!state)await refresh();setTimeout(poll,4000)}
maintainConnection()
poll()
