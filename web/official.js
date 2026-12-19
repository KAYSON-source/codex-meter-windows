import {sameWindow} from './resets.js'
import {readings} from './matches.js'
import {day} from './rules.js'
export function validBatch(batch,now){
 const {at,reset,rows}=batch??{}
 return Number.isSafeInteger(at)&&Number.isSafeInteger(reset)&&at<=now+60&&reset>now&&
  at>=reset-604800&&at<reset&&Array.isArray(rows)&&rows.length>0&&rows.length<=200&&
  rows.every(x=>x&&typeof x.key==='string'&&/^[0-9a-f]{32}$/.test(x.key)&&Number.isInteger(x.bp)&&x.bp>=0&&x.bp<=10000000)&&
  new Set(rows.map(x=>x.key)).size===rows.length
}
export function recordOfficial(sql,slot,id,batch){
 const [state]=sql.exec("SELECT meta FROM state WHERE slot=? AND json_extract(meta,'$.id')=? UNION ALL SELECT meta FROM secondary WHERE slot=? AND json_extract(meta,'$.id')=?",slot,id,slot,id)
 const m=state&&JSON.parse(state.meta)
 if(!m?.v8||m.id!==id||m.pending||!sameWindow(m.reset,batch.reset))return false
 for(const {key,bp} of batch.rows){
  sql.exec('INSERT OR IGNORE INTO observations(slot,device,chat,reset,at,bp) VALUES(?,?,?,?,?,?)',slot,id,key,m.reset,batch.at,bp)
 }
 return true
}
const sum=xs=>xs.reduce((a,b)=>a+b,0)
export function reconcile(p,rows){
 const official=[0,0,0],stats=[1,2,3].map(()=>({matched:0,compared:0,conflicts:0,latest:0}))
 // Browser titles and desktop session IDs cannot be matched safely.
 const web=[0,0,0]
 const byChat=new Map()
 for(const x of rows){
  const k=x.chat+'/'+x.reset
  if(!byChat.has(k))byChat.set(k,[])
  byChat.get(k).push(x)
  stats[x.slot-1].latest=Math.max(stats[x.slot-1].latest,x.at)
 }
 for(const samples of byChat.values()){
  const slots=new Set(samples.map(s=>s.slot))
  for(const i of slots)stats[i-1].matched++
  samples.sort((a,b)=>a.at-b.at)
  const first=samples[0],i=first.slot-1
  // Only compare readings from the same installation. Union overlapping
  // ranges of the same chat so screenshots on two machines count once.
  const ranges=new Map()
  let invalid=samples.some(x=>x.conflict)||slots.size>1
  for(const s of samples){
   const r=ranges.get(s.device)
   if(!r)ranges.set(s.device,{low:s.bp,high:s.bp,count:1})
   else{if(s.bp<r.high)invalid=true;r.high=s.bp;r.count++}
  }
  if(invalid){for(const k of slots)stats[k-1].conflicts++;continue}
  const spans=[...ranges.values()].filter(x=>x.count>1).sort((a,b)=>a.low-b.low)
  if(!spans.some(x=>x.high>x.low))continue
  stats[i].compared++
  let high=0
  for(const r of spans){
   const target=String(first.device).startsWith("web-")?web:official
   target[i]+=Math.max(0,r.high-Math.max(high,r.low))/100
   high=Math.max(high,r.high)
  }
 }
 for(let i=0;i<3;i++)official[i]=Math.max(official[i],web[i])
 p.observations=stats
 const measured=sum(official)
 const original=p.parts.map(v=>v??0)
 p.official=[0,0,0]
 p.estimated=original
 if(!measured)return
 if(p.gain==null||measured>p.gain+1e-8){
  p.held=measured
  return
 }
 // Treat matched usage as a floor, replacing estimates in the existing pool.
 // Do not add two independent measurements of the same work.
 const residual=original.map((x,i)=>Math.max(0,x-official[i]))
 const remaining=Math.max(0,sum(original)-measured)
 const factor=sum(residual)?Math.min(1,remaining/sum(residual)):0
 p.estimated=residual.map(x=>x*factor)
 p.official=official
 p.parts=official.map((v,i)=>v+p.estimated[i]||null)
 const total=sum(p.parts)
 p.share=p.parts.map(w=>w==null?null:100*w/total)
 p.rate=100*total/p.gain
 p.left=Math.max(0,p.gain-total)
 if(!p.windows)p.quality='仅有截图差值'
}
export function calibrate(sql,report,now,start,end){
 const today=day(now/1000)
 const earliest=Date.parse('2026-12-17T00:00:00+09:00')/1000
 const all=readings(sql,earliest-604800)
 const owners=new Map()
 for(const row of all){
  const key=row.chat+'/'+row.reset
  if(!owners.has(key))owners.set(key,new Set())
  owners.get(key).add(row.slot)
 }
 for(const row of all)row.conflict||=owners.get(row.chat+'/'+row.reset).size>1
 const byDay=new Map()
 for(const row of all){
  const date=day(row.at)
  if(!byDay.has(date))byDay.set(date,[])
  byDay.get(date).push(row)
 }
 for(const [date,p] of Object.entries(report.daily||{}))reconcile(p,byDay.get(date)||[])
 for(const [key,p] of Object.entries(report.periods)){
  const filtered=all.filter(x=>{
   const date=day(x.at)
   if(key==='week')return report.active&&x.at>=(report.weekFrom||0)&&sameWindow(x.reset,report.active.reset)
   if(key==='today')return date===today
   if(key==='yesterday')return date===day(now/1000-86400)
   if(key==='billing')return date>=report.billing.from&&date<=report.billing.to
   if(key==='month')return date.slice(0,7)===today.slice(0,7)
   return date>=start&&date<=end
  })
  reconcile(p,filtered)
 }
 const {week,month}=report.periods
 report.out.forEach((o,i)=>{o.w=week.parts[i];o.m=month.parts[i]==null?null:month.parts[i]*month.factor})
 report.unassigned.w=week.left
 report.unassigned.m=month.left==null?null:month.left*month.factor
}
