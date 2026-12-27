const hour=3600000,day=hour*24
// Deterministic samples, deliberately isolated from the user's records.
export function example(now=Date.now()){
  let seed=82321
  const rnd=()=> (seed=seed*16807%2147483647)/2147483647
  const sessions=[], names=['gpt-6.3-astra','gpt-6.2-sol','gpt-5.6-luna','gpt-5.4']
  for(let i=0;i<24;i++){
    const id='demo-'+i
    const events=[],account=i>20?'sample02':'sample01'
    const end=now-(i<4?i*23000:(i-3)*7.7*hour+rnd()*hour)
    const model=names[i===0?0:i%4],count=15+Math.floor(rnd()*95)
    let t=end-(.7+rnd()*3.8)*hour
    const start=t,step=(end-t)/count
    for(let j=0;j<count;j++){
      t+=step
      const input=Math.floor(8200+rnd()*26000),cached=Math.floor(input*(.6+rnd()*.39))
      const output=Math.floor(rnd()*750+120)
      events.push({id:id+'-'+j,t:Math.floor(t)-1000,model,input,cached,output,total:input+output,
        reasoning:Math.floor(output*.27), duration:output*1000/(23+rnd()*47+Math.sin(j/2)*13),ttft:j%10?null:700+rnd()*2000})
    }
    const agent=i>0&&i<4
    sessions.push({id,account,title:["优化侧栏交互","整理接口文档","调整深色主题","排查构建错误","复核用量统计","实现日期筛选"][i%6],parent:agent?'demo-0':null,nickname:agent?['','Atlas','Nova','River'][i]:'',
      cwd:['orbit-studio','acme-web','console-ui'][i%3],branch:'feat/usage-panel',model,source:agent?'agent':i%3===1?'cli':'desktop',
      start,updated:end,status:i<=1?'running':'completed',errors:0,
      plan:[{step:'梳理数据源与事件格式',status:'completed'},{step:'实现会话统计与缓存分析',status:'completed'},
        {step:'校对深色主题与图表',status:'in_progress'},{step:'运行回归测试',status:'pending'}],
      tools:{exec_command:24,apply_patch:8,read_file:5,spawn_agent:3},events,
      outcomes:[{t:end-8000,model,status:i===7?'failed':'completed'}],
      context:{used:98720,limit:258400,input:96400,cached:87600,output:2320,reasoning:1100},
      limits:[{minutes:300,used:36,reset:end+hour*3.2,t:end,plan:'Pro'},{minutes:10080,used:64,reset:end+day*2.9,t:end,plan:'Pro'}]})
  }
  return {sessions,skipped:0,demo:true}
}
