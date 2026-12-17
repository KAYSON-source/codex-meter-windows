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
export function ledger(input,now,start='2026-12-17'){
 const today=day(now/1000),month=today.slice(0,7)
 const days=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate()
 const latest=input.filter(Boolean).sort((a,b)=>b.stamp-a.stamp)[0]
 const active=latest?.reset>now/1000?latest:null
 const devices=input.map(d=>d&&d.plan===latest.plan?d:null)
 const count=devices.filter(Boolean).length
 const out=devices.map(d=>({w:null,m:null,week:null,month:null,weekCredits:null,monthCredits:null,at:d?.at,partial:d?.partial}))
 const complete=count===3&&devices.every(d=>!d.partial)
 const cutoff=complete?Math.min(...devices.map(d=>d.at/1000)):0
 const groups=[]
 devices.forEach((d,i)=>d?.bins.forEach(b=>{
  let g=groups.find(g=>Math.abs(g.reset-b.r)<=5)
  if(!g){g={reset:b.r,bins:new Map()};groups.push(g)}
  if(!g.bins.has(b.t))g.bins.set(b.t,{t:b.t,lo:100,hi:0,units:[0,0,0],unknown:false})
  const a=g.bins.get(b.t)
  a.lo=Math.min(a.lo,b.l);a.hi=Math.max(a.hi,b.h);a.units[i]+=b.w;a.unknown||=b.u
  if(day(b.t)<start)return
  if(active&&Math.abs(b.r-active.reset)<=5){
   out[i].week=(out[i].week??0)+b.w
   out[i].weekCredits=(out[i].weekCredits??0)+b.c
  }
  if(day(b.t).startsWith(month)){
   out[i].month=(out[i].month??0)+b.w
   out[i].monthCredits=(out[i].monthCredits??0)+b.c
  }
 }))
 let accountMonth=null,accountWeek=active?0:null,eligible=0
 for(const g of groups){
  const week=active&&Math.abs(active.reset-g.reset)<=5
  const bins=[...g.bins.values()].sort((a,b)=>a.t-b.t)
  let peak=0
  const ratios=[]
  for(const b of bins){
   const date=day(b.t)
   const increase=Math.max(0,b.hi-peak)
   b.amount=Math.max(0,b.hi-Math.max(peak,b.lo))
   b.total=b.units.reduce((s,w)=>s+w,0)
   b.ok=complete&&b.t+1800<=cutoff&&!b.unknown&&b.total>0&&b.amount>0
   if(b.ok)ratios.push(b.total/b.amount)
   b.selected=date>=start
   b.month=date.startsWith(month)
   // A first snapshot from a window already in progress has no known date of consumption.
   const baseline=day(g.reset-604800)
   if(b.selected&&week)accountWeek+=baseline<start&&b===bins[0]?b.amount:increase
   if(b.selected&&b.month){
    const first=baseline<start||baseline<month+'-01'
    accountMonth=(accountMonth??0)+(first&&b===bins[0]?b.amount:increase)*7/days
   }
   peak=Math.max(peak,b.hi)
  }
  if(ratios.length<4)continue
  ratios.sort((a,b)=>a-b)
  const reference=ratios[Math.ceil(ratios.length*.75)-1]
  for(const b of bins){
   if(!b.ok||!b.selected||(!week&&!b.month))continue
   eligible++
   const allocated=Math.min(b.amount,b.total/reference)
   b.units.forEach((w,i)=>{
    if(!w)return
    const share=allocated*w/b.total
    if(week)out[i].w=(out[i].w??0)+share
    if(b.month)out[i].m=(out[i].m??0)+share*7/days
   })
  }
 }
 const remainder=(total,key)=>total==null?null:Math.max(0,total-out.reduce((s,x)=>s+(x[key]??0),0))
 const status=count+' / 3 台已回算 · '+(count<3?'数据不完整，暂不分配':!complete?'存在漏读，暂停分配':!eligible?'可比较时段不足':eligible+' 个半小时段参与估算')
 return {out,status,active:active?{reset:active.reset,used:active.used,stamp:active.stamp}:null,
 unassigned:{w:remainder(accountWeek,'w'),m:remainder(accountMonth,'m')},accountWeek,accountMonth,cutoff}
}
