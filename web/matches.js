import {sameWindow} from './resets.js'
// New observations use the salted session digest. Never rewrite old desktop rows.
// Keep the one-time desktop migration aliases intact on every later sync.
export function saveLinks(sql,id,links){
 for(const {title,chat} of links){
  sql.exec("INSERT OR IGNORE INTO chat_links VALUES(?,?,?,'')",id,title,chat)
 }
}
export function readings(sql,earliest){
 const rows=sql.exec('SELECT slot,device,chat,reset,at,bp FROM observations WHERE at>=? ORDER BY at',earliest).toArray()
 const aliases=new Map()
 for(const x of sql.exec("SELECT DISTINCT legacy,chat FROM chat_links WHERE legacy<>''")){
  if(!aliases.has(x.legacy))aliases.set(x.legacy,new Set())
  aliases.get(x.legacy).add(x.chat)
 }
 const resets=[]
 for(const row of rows){
  const ids=aliases.get(row.chat)
  if(ids?.size===1)row.chat=[...ids][0]
  if(ids?.size>1)row.conflict=true
  const reset=resets.find(r=>sameWindow(r,row.reset))
  if(reset)row.reset=reset
  else resets.push(row.reset)
 }
 return rows
}
export function compareShot(samples,slot,id,at,bp){
 if(samples.some(s=>s.slot!==slot||s.conflict))return {state:'conflict'}
 const local=samples.filter(s=>s.device===id).sort((a,b)=>a.at-b.at)
 const equal=local.find(s=>s.at===at)
 if(equal)return {state:equal.bp===bp?'duplicate':'conflict'}
 const prev=local.findLast(s=>s.at<at),next=local.find(s=>s.at>at)
 if(prev?.bp>bp||next?.bp<bp)return {state:'rollback'}
 if(prev?.bp===bp)return {state:'unchanged',delta:0}
 return prev?{state:'delta',delta:bp-prev.bp}:{state:'baseline'}
}
export function reviewShot(sql,slot,id,{rows,reset,at,preview}){
 const known=readings(sql,reset-604920).filter(x=>sameWindow(x.reset,reset))
 const matches=rows.map(({key,bp})=>{
  const found=sql.exec('SELECT chat FROM chat_links WHERE device=? AND title=?',id,key).toArray()
  if(found.length!==1)return {state:found.length?'ambiguous':'missing'}
  const chat=found[0].chat
  return {chat,...compareShot(known.filter(x=>x.chat===chat),slot,id,at,bp)}
 })
 const seen=new Set()
 for(const item of matches){
  if(!item.chat)continue
  if(seen.has(item.chat))for(const other of matches)if(other.chat===item.chat)other.state='ambiguous'
  seen.add(item.chat)
 }
 const report=matches.map(({state,delta})=>({state,delta}))
 if(preview)return {results:report}
 if(matches.some(m=>!['duplicate','baseline','delta','unchanged'].includes(m.state)))return {error:'conflict',results:report}
 let added=0
 for(const [i,item] of matches.entries()){
  if(item.state==='duplicate'||item.state==='unchanged')continue
  sql.exec('INSERT INTO observations VALUES(?,?,?,?,?,?)',slot,id,item.chat,reset,at,rows[i].bp)
  added++
 }
 return {added,results:report}
}
