import {day} from './rules.js'
export const tolerance=120
export const sameWindow=(a,b)=>Math.abs(a-b)<=tolerance
const week=604800

// Account readings are shared. Keep window diagnostics independent of device count.
export function windowStats(groups){
 return groups.map(g=>{
  const rows=[...g.bins.values()].sort((a,b)=>a.first-b.first)
  const peak=rows.reduce((n,b)=>Math.max(n,b.hi),0)
  return {reset:g.reset,first:rows[0].first,last:rows.at(-1).last,low:rows[0].lo,peak,bins:rows.length,
   members:[...new Set(rows.flatMap(b=>b.members))]}
 }).sort((a,b)=>a.first-b.first)
}

// Group on the account clock, not the reporting installation. A confirmed
// refill starts a new segment even when the provider retains its old deadline.
export function resolveWindows(groups,billing,decisions=[]){
 const events=[],segments=[],stats=windowStats(groups)
 const claimed=new Set()
 // Manual confirmations have a known date and last pre-reset sample, not an exact reset time.
 const manual=decisions.filter(d=>d.id.startsWith('full/')).map(d=>{
  const [,date,stamp,reset]=d.id.split('/')
  return {...d,date,stamp:Number(stamp),reset:Number(reset),type:'full',before:d.amount,after:0,pending:true}
 })
 for(const m of manual){claimed.add(m.id);events.push(m)}
 let previous=null
 // An incompatible deadline embedded in a stronger timeline is not a second allowance.
 const trusted=[]
 for(const g of [...groups].sort((a,b)=>b.bins.size-a.bins.size||a.reset-b.reset)){
  const stat=stats.find(x=>x.reset===g.reset)
  if(trusted.some(x=>stat.first<=x.last&&stat.last>=x.first)){
   events.push({type:'overlap',at:stat.first,reset:g.reset,held:stat.peak})
  }else trusted.push(stat)
 }
 for(const stat of trusted.sort((a,b)=>a.first-b.first)){
  const g=groups.find(x=>x.reset===stat.reset)
  const rows=[...g.bins.values()].sort((a,b)=>a.t-b.t)
  let segment,peak=0,last=null,changed=false
  function begin(opening,from,key){
   segment={reset:g.reset,week:g.week,bins:new Map(),opening,from,key}
   segments.push(segment)
  }
  if(previous&&stat.first>=previous.reset-tolerance){
   events.push({type:'normal',at:previous.reset,reset:g.reset})
  }else if(previous){
   changed=true
   peak=previous.peak
  }
  begin(0,g.reset-week,String(g.reset))
  for(const b of rows){
   const before=last??peak
   const drop=b.hi<before
   // Consume each confirmation once, including a changed deadline. A delayed
   // pre-reset upload at the old peak must stay in the previous segment.
   const full=manual.find(m=>m.pending&&b.first>m.stamp&&b.first<m.reset-tolerance&&day(b.first)>=m.date&&
    (sameWindow(g.reset,m.reset)||changed&&previous&&sameWindow(previous.reset,m.reset))&&
    (changed||b.hi<m.before||b.first>=m.at))
   if(full){
    full.pending=false
    full.matchedAt=b.first
    full.reset=g.reset
    full.amount=full.before=Math.max(full.before,before)
    segment.week=false
    begin(0,b.first,full.id)
    peak=0
   }else if(changed||drop){
    const at=b.first
    const key=[g.reset,b.t,before,b.lo].join('/')
    // A late upload can shift the canonical deadline by a few seconds.
    const decision=decisions.find(d=>!claimed.has(d.id)&&sameWindow(d.reset??Number(d.id.split('/')[0]),g.reset)&&d.id.slice(d.id.indexOf('/'))===key.slice(key.indexOf('/')))
    const event={id:decision?.id??key,at,reset:g.reset,before,after:b.lo,type:drop?'drop':'shift',amount:decision?.amount??null}
    if(decision)claimed.add(decision.id)
    if(event.amount>0){
     if(!changed)segment.week=false
     begin(Math.max(0,before-event.amount),at,key)
     peak=segment.opening
    }else if(changed){
     // Never interpret a changed deadline's first cumulative reading as new use.
     segment.opening=Math.max(peak,b.lo)
     segment.from=at
     peak=segment.opening
     event.held=b.lo
    }
    events.push(event)
   }
   changed=false
   peak=Math.max(peak,b.hi)
   last=b.hi
   segment.bins.set(b.t,b)
  }
  previous={reset:g.reset,peak}
 }
 for(const d of decisions)if(!claimed.has(d.id))events.push({...d,type:'stale'})
 events.sort((a,b)=>a.at-b.at)
 const inCycle=x=>(x.date||day(x.at))>=billing.from&&(x.date||day(x.at))<=billing.to
 const extra=events.filter(e=>inCycle(e)&&e.type!=='stale'&&e.amount>0).reduce((n,e)=>n+e.amount,0)
 Object.assign(billing,{base:400,extra,capacity:400+extra})
 return {segments,events,stats}
}
