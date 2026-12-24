import {resolveWindows,sameWindow} from './resets.js'
const day=s=>new Date(s*1000+32400000).toISOString().slice(0,10)
const pct=x=>Number.isFinite(x)&&x>=0&&x<=100
export function clean(x,now){
 if(x?.version!==6||!Array.isArray(x.bins)||!x.bins.length||x.bins.length>20000||
 !Number.isInteger(x.reset)||!Number.isInteger(x.stamp)||x.stamp>now/1000+300||
 x.stamp<1797433200||x.reset<=x.stamp||x.reset>x.stamp+605000||!pct(x.used)||
 typeof x.plan!=='string'||!/^[a-z0-9_-]{1,40}$/.test(x.plan))throw Error()
 let prev=-1
 const bins=x.bins.map(({t,r,l,h,w,c,u})=>{
  if(!Number.isInteger(t)||t%1800||t<1797433200||t>now/1000+300||t<prev||
     !Number.isInteger(r)||r<t||r>t+607000||!pct(l)||!pct(h)||l>h||
     !Number.isFinite(c)||c<0||c>1e8||!Number.isFinite(w)||w<0||w>1e8)throw Error()
  prev=t
  return {t,r,l,h,w,c,u:!!u}
 })
 return {bins,plan:x.plan,partial:!!x.partial,reset:x.reset,stamp:x.stamp,used:x.used,at:now}
}
import {rules} from './rules.js'
import {revise} from './archive.js'
const trio=()=>[0,0,0]
const sum=a=>a.reduce((x,y)=>x+y,0)
const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
const daysIn=d=>new Date(Date.UTC(+d.slice(0,4),+d.slice(5,7),0)).getUTCDate()
function cycle(today,start){
 const first=today.slice(0,8)+'01'
 const boundary=d=>d.slice(0,8)+String(Math.min(start,daysIn(d))).padStart(2,'0')
 const from=today>=boundary(today)?boundary(today):boundary(shift(first,-1))
 const next=boundary(shift(from.slice(0,8)+'01',daysIn(from)))
 return {from,to:shift(next,-1),days:(Date.parse(next)-Date.parse(from))/86400000}
}
// A causal reference: adding interval 5 cannot reprice intervals 1–4.
function allocate(group,complete,cutoff,now,sql){
 const rows=[...group.bins.values()].sort((a,b)=>a.t-b.t)
 let peak=group.opening,prev=null,pool=[],history=[]
 const days=new Map()
 for(const b of rows){
  const date=day(b.t)
  if(!days.has(date))days.set(date,{date,from:prev?day(prev.t):day(group.from),gain:0,gap:0,parts:trio(),windows:0,end:0})
  const d=days.get(date)
  d.end=b.t+b.step
  const rise=Math.max(0,b.hi-peak)
  const inner=Math.max(0,b.hi-Math.max(peak,b.lo))
  const crossed=prev?day(prev.t)!==date:day(group.from)!==date
  const gap=crossed||!prev||b.t-prev.t>1800
  if(gap)pool=[]
  d.gain+=crossed?inner:rise
  if(crossed)d.gap+=rise-inner
  peak=Math.max(peak,b.hi)
  prev=b
  if(!complete||d.end>cutoff){pool=[];continue}
  pool=pool.filter(x=>b.t-x.t<1800)
  pool.push(b)
  const amount=gap?inner:rise
  if(!amount)continue
  const units=trio().map((_,i)=>sum(pool.map(x=>x.units[i])))
  const unknown=pool.some(x=>x.unknown)
  pool=[]
  if(unknown||!sum(units))continue
  history.push({units,amount,d,ratio:sum(units)/amount})
  if(history.length<4)continue
  const ratios=history.slice(-32).map(x=>x.ratio).sort((a,b)=>a-b)
  const reference=ratios[Math.ceil(.75*ratios.length)-1]
  for(const x of history.length===4?history:[history.at(-1)]){
   const factor=Math.min(x.amount/sum(x.units),1/reference)
   x.units.forEach((w,i)=>x.d.parts[i]+=w*factor)
   x.d.windows++
  }
 }
 if(sql)for(const d of days.values()){
  const key=group.key+'/'+d.date
  const [row]=sql.exec('SELECT v FROM settled WHERE k=?',key)
  if(row){Object.assign(d,JSON.parse(row.v));d.closed=true;continue}
  if(d.windows&&Date.parse(d.date)+2*86400000-32400000<=now&&cutoff>=d.end){
   sql.exec('INSERT OR IGNORE INTO settled VALUES(?,?)',key,JSON.stringify(d));d.closed=true
  }
 }
 return [...days.values()]
}
export function ledger(input,now,start='2026-12-17',config={shares:null,start:17},sql=null,end='2099-12-31',decisions=[],weekly=[]){
 const today=day(now/1000),month=today.slice(0,8)+'01',billing=cycle(today,config.start)
 const latest=input.filter(Boolean).sort((a,b)=>b.stamp-a.stamp)[0]
 const sample=weekly.at(-1)
 const current=sample&&(!latest||sample.stamp>=latest.stamp)?sample:latest
 let active=current?.reset>now/1000?current:null
 const devices=input.map(d=>d&&d.plan===latest.plan?d:null)
 const count=devices.filter(Boolean).length
 const complete=count===3&&devices.every(d=>!d.partial)&&new Set(devices.map(d=>d.version)).size===1
 const cutoff=complete?Math.min(...devices.map(d=>d.at/1000)):0
 const groups=[],trend=new Map()
 const summary=()=>({gain:null,gap:0,parts:trio(),work:trio(),credits:trio(),requests:trio(),unknown:0,assumed:0,windows:0,closed:0})
 const periods={today:summary(),yesterday:summary(),week:summary(),month:summary(),billing:summary(),custom:summary()}
 const daily={}
 const targets=(date,week)=>[daily[date]??=summary(),...(date===today?[periods.today]:[]),...(date===shift(today,-1)?[periods.yesterday]:[]),...(week?[periods.week]:[]),...(date>=month?[periods.month]:[]),...(date>=billing.from?[periods.billing]:[]),...(date>=start&&date<=end?[periods.custom]:[])]
 function observe(b,i,step){
  let g=groups.find(g=>sameWindow(g.reset,b.r))
  if(!g){g={reset:b.r,bins:new Map(),week:!!active&&sameWindow(active.reset,b.r)};groups.push(g)}
  if(!g.bins.has(b.t))g.bins.set(b.t,{t:b.t,lo:b.l,first:b.f??b.t,hi:0,members:[],last:0,units:trio(),unknown:false,step})
  const a=g.bins.get(b.t)
  if((b.f??b.t)<a.first){a.lo=b.l;a.first=b.f??b.t}
  else if((b.f??b.t)===a.first)a.lo=Math.min(a.lo,b.l)
  if(i!==null){a.members.push(i+1);a.units[i]+=b.w;a.unknown||=b.u}
  a.last=Math.max(a.last,b.a??b.t)
  a.hi=Math.max(a.hi,b.h)
 }
 devices.forEach((d,i)=>d?.bins.forEach(b=>observe(b,i,d.version===8?300:1800)))
 // Merge on the same five-minute timeline before reset detection or allocation.
 for(const s of weekly)observe({t:Math.floor(s.stamp/300)*300,f:s.stamp,a:s.stamp,r:s.reset,l:s.used,h:s.used},null,300)
 if(sql){
  const revision=rules.at(-1).version+'/windows2'
  const [old]=sql.exec("SELECT v FROM settings WHERE k='rules'")
  if(old?.v!==revision){
   if(old){revise(sql,'计量规则更新 '+revision+'，重算历史');sql.exec('DELETE FROM settled')}
   sql.exec("INSERT OR REPLACE INTO settings VALUES('rules',?)",revision)
  }
 }
 const {segments,events:resets,stats:windows}=resolveWindows(groups,billing,decisions)
 const pendingFull=!!active&&resets.some(e=>e.type==='full'&&e.pending&&sameWindow(active.reset,e.reset))
 if(pendingFull){
  active=null
  for(const g of segments)g.week=false
 }
 const weekFrom=active?Math.max(active.reset-604800,...resets.filter(e=>e.amount>0&&e.type!=='stale'&&sameWindow(e.reset,active.reset)).map(e=>e.matchedAt??e.at)):0
 devices.forEach((d,i)=>d?.bins.forEach(b=>{
  const date=day(b.t)
  if(!trend.has(date))trend.set(date,trio())
  trend.get(date)[i]+=b.w
  for(const p of targets(date,!!active&&sameWindow(active.reset,b.r)&&date>=day(weekFrom)&&b.t>=Math.floor(weekFrom/300)*300)){
   p.work[i]+=b.w;p.credits[i]+=b.c;p.requests[i]+=b.n||0
   p.unknown+=b.unknown||Number(!!b.u);p.assumed+=b.assumed||0
  }
 }))
 for(const g of segments){
  for(const d of allocate(g,complete,cutoff,now,sql)){
   for(const p of targets(d.date,g.week)){
    const from=p===daily[d.date]?d.date:p===periods.month?month:p===periods.billing?billing.from:p===periods.custom?start:p===periods.today?today:p===periods.yesterday?shift(today,-1):day(g.from)
    const inside=d.from>=from
    p.gain=(p.gain??0)+d.gain+(inside?d.gap:0);p.gap+=inside?0:d.gap;p.windows+=d.windows;p.closed+=Number(!!d.closed)
    d.parts.forEach((w,i)=>p.parts[i]+=w)
   }
  }
 }
 for(const [key,p] of Object.entries({...periods,...daily})){
  if(key==='week'&&active){
   // Do not assign pre-drop estimates to a smaller current allowance.
   if(p.gain>active.used){p.parts=trio();p.windows=0}
   p.gain=active.used
  }
  const total=sum(p.parts)
  p.factor=key==='month'?7/daysIn(today):key==='billing'?100/billing.capacity:1
  p.share=p.parts.map(w=>total?w/total*100:null)
  p.rate=p.gain?total/p.gain*100:null
  p.left=p.gain==null?null:Math.max(0,p.gain-total)
  p.quality=!p.windows?'暂不可估算':!complete||p.rate<50?'低':p.rate>=85&&p.windows>=12&&!p.unknown&&!p.assumed&&cutoff>=now/1000-900?'高':'中'
  p.parts=p.parts.map(x=>x||null)
 }
 const w=periods.week,m=periods.month
 const out=devices.map((d,i)=>({w:w.parts[i],m:m.parts[i]==null?null:m.parts[i]*m.factor,week:d?w.work[i]:null,month:d?m.work[i]:null,weekCredits:d?w.credits[i]:null,monthCredits:d?m.credits[i]:null,partial:d?.partial,at:d?.at}))
 const status=count+' / 3 人有数据 · '+(!complete?'个人工作量独立统计，等待三人完整同版数据':!w.windows?'等待更多可核对时段':'已核对 '+w.windows+' 个时段')
 const series=Array.from({length:14},(_,i)=>shift(today,i-13)).map(date=>({date,values:trend.get(date)??null}))
 return {officialSnapshot:!!active&&active===sample,resets,windows,weekFrom,pendingFull,periods,daily,billing,series,rule:rules.at(-1).version,out,status,active:active?{reset:active.reset,used:active.used,stamp:active.stamp}:null,
 unassigned:{w:w.left,m:m.left==null?null:m.left*m.factor},accountWeek:w.gain,accountMonth:m.gain==null?null:m.gain*m.factor,cutoff}
}
