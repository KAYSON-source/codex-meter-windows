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
export function saveReview(sql,report,input,now){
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
  const p=report.periods[key],values=review[key]
  if(!fits(p,values))continue
  const sum=values.reduce((a,b)=>a+b,0)
  p.reviewed=true
  p.parts=values.map(x=>x===null?null:x/100)
  p.official=p.parts.map(x=>x??0)
  p.estimated=[0,0,0]
  p.held=0
  p.quality='截图估算'
  p.share=values.map(x=>x===null||!sum?null:x*100/sum)
  p.left=(Math.round(p.gain*100)-sum)/100
  p.rate=p.gain?sum/p.gain:null
  if(key==='week'){
   report.out.forEach((o,i)=>{o.w=p.parts[i]})
   report.unassigned.w=p.left
  }
 }
}
