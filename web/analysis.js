import {sameWindow} from './resets.js'

// Each revision is a complete replacement, in hundredths of a weekly percentage point.
// The billing figures include the current week and are never added to the weekly figures.
export function analysisTables(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS photo_reviews(cycle TEXT,revision INTEGER,at INTEGER,payload TEXT,PRIMARY KEY(cycle,revision))')
}
export function latestReview(sql,cycle){
 const [row]=sql.exec('SELECT * FROM photo_reviews WHERE cycle=? ORDER BY revision DESC LIMIT 1',cycle)
 return row?{...JSON.parse(row.payload),revision:row.revision,at:row.at}:null
}
function fits(p,values){
 return Number.isFinite(p.gain)&&Array.isArray(values)&&values.length===3&&
  values.every(x=>x===null||(Number.isSafeInteger(x)&&x>=0))&&
  values.reduce((a,b)=>a+b,0)<=Math.round(p.gain*100)
}
// Freeze the approved gap, never apportion later consumption. Largest
// remainders keep the displayed hundredths exactly equal to the original gap.
export function distribute(base,gap){
 const total=base.reduce((a,b)=>a+b,0)
 const scaled=base.map(v=>v*gap)
 const shares=scaled.map(n=>Math.floor(n/total))
 const order=shares.map((_,i)=>i).sort((a,b)=>scaled[b]%total-scaled[a]%total)
 const missing=gap-shares.reduce((a,b)=>a+b,0)
 for(const i of order.slice(0,missing))shares[i]++
 return shares
}
function splitPrevious(sql,report,input,now){
 const prev=latestReview(sql,input.cycle)
 if(!prev||prev.cycle!==report.billing.from)return null
 if(prev.split)return prev.split.expected===input.expected&&prev.split.gap===input.gap?
  {duplicate:true,revision:prev.revision}:null
 const {revision,at,...payload}=prev
 const base=prev.billing
 if(revision!==input.expected||!report.pendingFull||!base.every(v=>v>0)||
    !Number.isSafeInteger(input.gap)||input.gap<=0||
    Math.round(report.periods.billing.gain*100)!==base.reduce((a,b)=>a+b,0)+input.gap)return null
 payload.split={base,gap:input.gap,extra:distribute(base,input.gap),expected:revision,at:now}
 sql.exec('INSERT INTO photo_reviews VALUES(?,?,?,?)',prev.cycle,revision+1,now,JSON.stringify(payload))
 return {duplicate:false,revision:revision+1}
}
export function saveReview(sql,report,input,now){
 if(input?.action==='split-previous')return splitPrevious(sql,report,input,now)
 const {active,billing,periods,weekFrom}=report
 if(!active||!input||input.cycle!==billing.from||input.reset!==active.reset||input.weekFrom!==weekFrom||
    !fits(periods.week,input.week)||!fits(periods.billing,input.billing)||!Array.isArray(input.sources)||input.sources.length!==3)return null
 const seen=new Set()
 for(const [i,ids] of input.sources.entries()){
  if(!Array.isArray(ids)||ids.length>1000||(!ids.length&&(input.week[i]!=null||input.billing[i]!=null)))return null
  for(const id of ids){
   if(typeof id!=='string'||seen.has(id)||!sql.exec('SELECT id FROM photos WHERE id=? AND slot=?',id,i+1).toArray().length)return null
   seen.add(id)
  }
 }
 if(!seen.size)return null
 const payload={cycle:billing.from,reset:active.reset,weekFrom,week:input.week,billing:input.billing,sources:input.sources.map(ids=>ids.slice().sort())}
 const prev=latestReview(sql,billing.from)
 if(prev?.split){
  // Later reviews submit evidence only. Never let previously estimated
  // amounts become a new evidence baseline.
  const split=prev.split
  if(input.billing.some((v,i)=>v<split.base[i])||
     !fits(periods.billing,input.billing.map((v,i)=>v+split.extra[i])))return null
  payload.split=split
 }
 if(prev&&Object.keys(payload).every(k=>JSON.stringify(prev[k])===JSON.stringify(payload[k])))return {duplicate:true,revision:prev.revision}
 const version=prev?.revision||0
 if(input.expected!==version)return null
 sql.exec('INSERT INTO photo_reviews VALUES(?,?,?,?)',billing.from,version+1,now,JSON.stringify(payload))
 return {duplicate:false,revision:version+1}
}
export function applyReview(report,review){
 if(!review||review.cycle!==report.billing.from)return
 report.photoReview=review
 for(const key of ['week','billing']){
  if(key==='week'&&(!report.active||!sameWindow(report.active.reset,review.reset)||!sameWindow(report.weekFrom,review.weekFrom)))continue
  const p=report.periods[key],evidence=review[key]
  const split=key==='billing'&&review.split
  const values=split?evidence.map((v,i)=>v+split.extra[i]):evidence
  if(!fits(p,values))continue
  const sum=values.reduce((a,b)=>a+b,0)
  p.reviewed=true
  p.parts=values.map(x=>x===null?null:x/100)
  p.official=evidence.map(x=>(x??0)/100)
  p.estimated=[0,0,0]
  p.held=0
  p.quality=split?'含按比例分摊估算':'截图估算'
  if(split)p.proportional=split.extra.map(v=>v/100)
  p.share=values.map(x=>x===null||!sum?null:x*100/sum)
  p.left=(Math.round(p.gain*100)-sum)/100
  p.rate=p.gain?(sum-(split?split.gap:0))/p.gain:null
  if(key==='week'){
   report.out.forEach((o,i)=>{o.w=p.parts[i]})
   report.unassigned.w=p.left
  }
 }
}
