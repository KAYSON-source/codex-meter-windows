import {weeklyTable,weeklySamples,saveWeekly} from './weekly.js'
import {analysisTables,latestReview,saveReview,applyReview} from './analysis.js'
import {photoDevices,tagPhoto,photoTables,storePhoto,loadPhoto} from './photos.js'
import {sameWindow} from './resets.js'
import {saveLinks,reviewShot} from './matches.js'
import {recordOfficial,calibrate} from './official.js'
import {ledger} from './ledger.js'
import {init,append,archived,preferences,revise} from './archive.js'
import {DurableObject} from 'cloudflare:workers'
import {routeDevice,fingerprint,accepted} from './uploads.js'
function weekWeight(record){
 return record.bins.reduce((n,b)=>n+(sameWindow(b.r,record.reset)?b.w:0),0)
}
const retention=45*86400000
export class UploadLog extends DurableObject {
 constructor(ctx,env){
  super(ctx,env)
  this.sql=ctx.storage.sql
  const sql=this.sql
  sql.exec('CREATE TABLE IF NOT EXISTS state(slot INTEGER PRIMARY KEY, meta TEXT, payload TEXT)')
  sql.exec('CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY, slot INTEGER, device TEXT, platform TEXT, at INTEGER, stamp INTEGER, status TEXT, repeats INTEGER, weight REAL)')
  sql.exec('CREATE TABLE IF NOT EXISTS requests(slot INTEGER PRIMARY KEY, id TEXT, platform TEXT, ticket TEXT, issued INTEGER)')
  sql.exec('CREATE TABLE IF NOT EXISTS ai_jobs(ticket TEXT PRIMARY KEY,slot INTEGER,expires INTEGER)')
  sql.exec('CREATE TABLE IF NOT EXISTS chat_links(device TEXT,title TEXT,chat TEXT,legacy TEXT,PRIMARY KEY(device,title,chat))')
  sql.exec('CREATE INDEX IF NOT EXISTS chat_legacy ON chat_links(legacy)')
  sql.exec('CREATE TABLE IF NOT EXISTS reset_decisions(id TEXT PRIMARY KEY,at INTEGER,amount REAL)')
  photoTables(sql)
  analysisTables(sql)
  weeklyTable(sql)
  init(sql)
  sql.exec('CREATE TABLE IF NOT EXISTS secondary(slot INTEGER PRIMARY KEY,meta TEXT NOT NULL)')
  sql.exec('CREATE TABLE IF NOT EXISTS before_dual AS SELECT * FROM state')
  sql.exec('CREATE TABLE IF NOT EXISTS observations(slot INTEGER,device TEXT,chat TEXT,reset INTEGER,at INTEGER,bp INTEGER,PRIMARY KEY(device,chat,reset,at))')
  if(!sql.exec('SELECT slot FROM state WHERE slot=0').toArray().length){
   ctx.blockConcurrencyWhile(async()=>{
    const old=await Promise.all([1,2,3].map(async slot=>{
     const rec=await env.DATA.get('v6-device'+slot,'json')
     return rec?{slot,rec,hash:await fingerprint(rec)}:null
    }))
    ctx.storage.transactionSync(()=>{
     for(const item of old){
      if(!item)continue
      const {slot,rec,hash}=item
      const meta={id:'',platform:'legacy',weight:weekWeight(rec),at:rec.at,seen:rec.at,stamp:rec.stamp,hash,partial:rec.partial}
      this.write(slot,meta,rec)
      this.log(slot,meta,'imported',rec.at)
     }
     sql.exec('INSERT INTO state(slot) VALUES(0)')
    })
   })
  }
 }
 setPhotoSource(id,slot,device){
  const source=photoDevices(this.pairs())[slot-1].find(m=>m.device===device)
  if(device&&!source)return false
  if(!this.sql.exec('SELECT id FROM photos WHERE id=? AND slot=?',id,slot).toArray().length)return false
  tagPhoto(this.sql,id,source)
  return true
 }
 savePhoto(slot,hash,mime,buffer,device){
  const source=photoDevices(this.pairs())[slot-1].find(m=>m.device===device)
  if(device&&!source)return null
  return this.ctx.storage.transactionSync(()=>storePhoto(this.sql,slot,hash,mime,buffer,source))
 }
 photos(){
  return {devices:photoDevices(this.pairs()),photos:this.sql.exec('SELECT id,slot,at,mime,size,device,platform FROM photos LEFT JOIN photo_sources USING(id) ORDER BY at DESC,id').toArray()}
 }
 photo(id){return loadPhoto(this.sql,id)}
 write(slot,meta,record){
  if(record)this.sql.exec('INSERT OR REPLACE INTO state VALUES(?,?,?)',slot,JSON.stringify(meta),JSON.stringify(record))
  else this.sql.exec('INSERT INTO state(slot,meta) VALUES(?,?) ON CONFLICT(slot) DO UPDATE SET meta=excluded.meta',slot,JSON.stringify(meta))
 }
 log(slot,meta,status,now){
  const device=meta.id.slice(0,8)
  const last=this.sql.exec('SELECT * FROM history WHERE slot=? ORDER BY seq DESC LIMIT 1',slot).toArray()[0]
  if(!['saved','linked','imported'].includes(status)&&last?.status===status&&last.device===device&&last.stamp===meta.stamp){
   this.sql.exec('UPDATE history SET repeats=repeats+1,at=? WHERE seq=?',now,last.seq)
  }else{
   this.sql.exec('INSERT INTO history(slot,device,platform,at,stamp,status,repeats,weight) VALUES(?,?,?,?,?,?,1,?)',slot,device,meta.platform,now,meta.stamp,status,meta.weight??null)
   this.sql.exec('DELETE FROM history WHERE seq <= (SELECT max(seq)-150 FROM history)')
  }
 }
 prune(now){
  this.sql.exec('DELETE FROM requests WHERE issued<?',now-1800000)
  this.sql.exec('DELETE FROM history WHERE at<?',now-retention)

 }
 pairs(){
  const pairs=[[null,null],[null,null],[null,null]]
  for(const row of this.sql.exec('SELECT slot,meta FROM state WHERE slot>0'))pairs[row.slot-1][0]=JSON.parse(row.meta)
  for(const row of this.sql.exec('SELECT slot,meta FROM secondary'))pairs[row.slot-1][1]=JSON.parse(row.meta)
  return pairs
 }
 issue(slot,ticket){
  const now=Date.now(),expires=now+900000
  this.sql.exec('DELETE FROM ai_jobs WHERE expires<=?',now)
  this.sql.exec('INSERT INTO ai_jobs VALUES(?,?,?)',ticket,slot,expires)
  return expires
 }
 validTicket(ticket){
  return !!this.sql.exec('SELECT 1 FROM ai_jobs WHERE ticket=? AND expires>?',ticket,Date.now()).toArray().length
 }
 screenshot(slot,batch){
  return this.ctx.storage.transactionSync(()=>{
   const devices=this.pairs()[slot-1].filter(m=>m?.v8&&m.id.slice(0,8)===batch.device)
   if(devices.length!==1)return {error:'device'}
   const m=devices[0]
   if(m.pending||m.reset<=Date.now()/1000||!sameWindow(m.reset,batch.reset)||batch.at<m.reset-604800||batch.at>=m.reset)return {error:'period'}
   return reviewShot(this.sql,slot,m.id,{...batch,reset:m.reset})
  })
 }
 async update(req){
  const now=Date.now()
  return this.ctx.storage.transactionSync(()=>{
   this.prune(now)
   if(req.ticket){
    const [job]=this.sql.exec('DELETE FROM ai_jobs WHERE ticket=? AND expires>? RETURNING slot',req.ticket,now)
    if(!job)return {status:'expired'}
    req.slot=job.slot
   }
   const {slot,id,platform,record,hash,raw}=req
   const {old,extra,status:decision}=routeDevice(this.pairs(),req)
   let status=decision
   const modern=record?.version===8
   if(old?.v8&&record&&!modern&&old.id===id)status='stale'
   if(modern&&status==='stale'&&old?.id===id&&!record.partial&&(old?.pending||old?.v8&&old.plan===record.plan))status='saved'
   if(modern&&old?.v8&&old.hash===record.hash&&old.id===id&&!old.pending)status='duplicate'
   if(modern&&status==='saved'&&record.base&&old?.raw!==record.base&&old?.receiving!==record.hash)return {slot,status:'resend'}
   let skipped=0
   if(id&&['wrongMember','wrongDevice'].includes(status)){
    this.sql.exec('INSERT OR REPLACE INTO requests VALUES(?,?,?,?,?)',slot,id,platform,crypto.randomUUID(),now)
   }
   if(status==='resend')return {slot,status}
   const meta={id,platform,stamp:record?.stamp||0,weight:record&&!modern?weekWeight(record):null,seen:now,at:0}
   if(accepted.has(status)){
    this.sql.exec('DELETE FROM requests WHERE id=?',id)
    if(old)Object.assign(meta,old,{id,platform,seen:now})
    if(req.version)meta.version=req.version
    if(req.links?.length)saveLinks(this.sql,id,req.links)
    if(modern&&status==='saved'){
     const {skipped:repeated}=append(this.sql,slot,record)
     skipped=repeated
     if(!old?.v8||record.stamp>=old.stamp)Object.assign(meta,{stamp:record.stamp,reset:record.reset,used:record.used,plan:record.plan})
     const bins=archived(this.sql,slot,meta.plan)
     const lastUse=record.bins.findLast(b=>b.e.length)?.a
     Object.assign(meta,{v8:true,at:now,hash:record.more?'':record.hash,raw:record.more?'':record.hash,
       receiving:record.more?record.hash:'',pending:record.more,partial:record.partial,skipped:(old?.pending?old.skipped:0)+skipped,
       weight:weekWeight({bins,reset:meta.reset}),lastUse:Math.max(old?.lastUse||0,lastUse||0)})
    }else if(status==='saved'){
     Object.assign(meta,{stamp:record.stamp,at:now,hash,partial:record.partial,weight:weekWeight(record)})
    }
    if(record&&!modern)meta.raw=raw
    if(status==='empty'&&old?.stamp){meta.seen=old.seen;meta.pending=true;meta.raw='';meta.hash=''}
    if(extra)this.sql.exec('INSERT OR REPLACE INTO secondary VALUES(?,?)',slot,JSON.stringify(meta))
    else this.write(slot,meta,status==='saved'&&!modern?record:null)
   }
   if(status!=='checked'&&!meta.pending)this.log(slot,meta,status,now)
   return {slot,status,at:meta.at,skipped,ack:meta.v8&&!meta.pending?meta.raw:''}
  })
 }
 async approve(slot,ticket,replace){
  return this.ctx.storage.transactionSync(()=>{
   const now=Date.now()
   this.prune(now)
   const request=this.sql.exec('SELECT * FROM requests WHERE slot=? AND ticket=?',slot,ticket).toArray()[0]
   if(!request)return false
   const pairs=this.pairs()
   if(pairs.some(pair=>pair[1]?.id===request.id))return false
   const rows=this.sql.exec('SELECT * FROM state WHERE slot>0').toArray()
   const from=rows.find(row=>JSON.parse(row.meta).id===request.id)
   const dest=rows.find(row=>row.slot===slot)
   // Never merge two existing histories or evict a second member during a move.
   if(from&&(dest||pairs[from.slot-1][1]))return false
   if(from){
    const meta=JSON.parse(from.meta)
    this.sql.exec('UPDATE state SET slot=? WHERE slot=?',slot,from.slot)
    this.sql.exec('UPDATE batches SET slot=? WHERE slot=?',slot,from.slot)
    this.sql.exec( "UPDATE observations SET slot=? WHERE slot=? AND device NOT LIKE 'web-%'" ,slot,from.slot)
    this.sql.exec('DELETE FROM settled')
    revise(this.sql,'成员更正，重新核算历史分摊')
    this.log(slot,meta,'moved',now)
   }else if(dest){
    const pair=pairs[slot-1]
    if(pair[1]&&replace!==0&&replace!==1)return false
    const index=replace??0
    if(![0,1].includes(index)||!pair[index]||pair.some(x=>x?.id===request.id))return false
    const meta={...pair[index],id:request.id,platform:request.platform,raw:'',hash:'',receiving:'',pending:true,at:0,seen:0,lastUse:0,skipped:0,version:''}
    if(index===1)this.sql.exec('UPDATE secondary SET meta=? WHERE slot=?',JSON.stringify(meta),slot)
    else this.write(slot,meta,null)
    this.log(slot,meta,'rebound',now)
   }else return false
   this.sql.exec('DELETE FROM requests WHERE slot=? OR id=?',slot,request.id)
   return true
  })
 }
 async official(slot,id,batch){
  return this.ctx.storage.transactionSync(()=>recordOfficial(this.sql,slot,id,batch))
 }
 async overview(start='2026-12-17',end='2099-12-31'){
  const {devices,sources,history,requests,config}=await this.report()
  const now=Date.now()
  return this.ctx.storage.transactionSync(()=>{
   const decisions=this.sql.exec('SELECT * FROM reset_decisions').toArray()
   const totals=ledger(devices,now,start,config,this.sql,end,decisions,weeklySamples(this.sql))
   calibrate(this.sql,totals,now,start,end)
   applyReview(totals,latestReview(this.sql,totals.billing.from))
   const changes=this.sql.exec('SELECT * FROM revisions ORDER BY at DESC LIMIT 10').toArray()
   return {...totals,sources,history,requests,config,now,changes}
  })
 }
 recordWeekly(input){
  return this.ctx.storage.transactionSync(()=>saveWeekly(this.sql,input,Date.now()))
 }
 async reviewPhotos(input){
  const {devices,config}=await this.report()
  return this.ctx.storage.transactionSync(()=>{
   const now=Date.now()
   const decisions=this.sql.exec('SELECT * FROM reset_decisions').toArray()
   const totals=ledger(devices,now,'2026-12-17',config,null,'2099-12-31',decisions,weeklySamples(this.sql))
   return saveReview(this.sql,totals,input,now)
  })
 }
 async confirmMorning(date,stamp,reset,used){
  const {devices,config}=await this.report()
  return this.ctx.storage.transactionSync(()=>{
   const now=Date.now(),id=['full',date,stamp,reset].join('/')
   const decisions=this.sql.exec('SELECT * FROM reset_decisions').toArray()
   if(decisions.some(d=>d.id===id))return {duplicate:true}
   const totals=ledger(devices,now,'2026-12-17',config,null,'2099-12-31',decisions,weeklySamples(this.sql))
   const a=totals.active
   const noon=Date.parse(date+'T12:00:00+09:00')/1000
   if(!a||stamp!==a.stamp||reset!==a.reset||used!==a.used||!(used>0&&used<=100)||
    !(stamp<noon&&reset>noon&&noon-43200<=now/1000&&now/1000<reset)||
    decisions.some(d=>d.id.startsWith('full/'+date+'/')))return null
   this.sql.exec('INSERT INTO reset_decisions VALUES(?,?,?)',id,Math.floor(now/1000),used)
   this.sql.exec('DELETE FROM settled WHERE substr(k,-10)>=?',date)
   revise(this.sql,date+' 上午确认全额恢复，保留重置前累计')
   return {duplicate:false}
  })
 }
 async decideReset(id,amount,expected){
  const {devices,config}=await this.report()
  return this.ctx.storage.transactionSync(()=>{
   const decisions=this.sql.exec('SELECT * FROM reset_decisions').toArray()
   const current=ledger(devices,Date.now(),'2026-12-17',config,null,'2099-12-31',decisions,weeklySamples(this.sql)).resets.find(x=>x.id===id)
   if(!current||current.amount!==expected||(current.type==='full'&&amount!==null))return false
   if(amount===null)this.sql.exec('DELETE FROM reset_decisions WHERE id=?',id)
   else{
    if(current.type==='stale'||amount>current.before)return false
    this.sql.exec('INSERT OR REPLACE INTO reset_decisions VALUES(?,?,?)',id,current.at,amount)
   }
   this.sql.exec('DELETE FROM settled WHERE substr(k,-10)>=?',new Date(current.at*1000+32400000).toISOString().slice(0,10))
   revise(this.sql,amount===null?'撤销重置核对':amount===0?'标记为非重置':'确认额外恢复 '+amount+' 个周额度百分点')
   return true
  })
 }
 async budget(config){
  this.sql.exec("INSERT OR REPLACE INTO settings VALUES('budget',?)",JSON.stringify(config))
 }
 async report(){
  this.prune(Date.now())
  const devices=[null,null,null],sources=[null,null,null]
  const pairs=this.pairs()
  for(const [i,pair] of pairs.entries()){
   const members=pair.filter(Boolean)
   if(!members.length)continue
   const list=members.map(m=>({shot:this.sql.exec('SELECT max(at) AS last FROM observations WHERE device=?',m.id).one().last,indexed:this.sql.exec('SELECT count(*) AS n FROM chat_links WHERE device=?',m.id).one().n,version:m.version,lastUse:m.lastUse,skipped:m.skipped,pending:m.pending,partial:m.partial,device:m.id.slice(0,8),platform:m.platform,at:m.at,seen:m.seen,stamp:m.stamp}))
   const newest=list.reduce((a,b)=>a.seen>=b.seen?a:b)
   sources[i]={...newest,list}
   const modern=members.filter(m=>m.v8).sort((a,b)=>b.stamp-a.stamp)
   if(modern.length){
    const m=modern[0]
    const peers=modern.filter(x=>x.plan===m.plan)
    devices[i]={version:8,stamp:m.stamp,reset:m.reset,used:m.used,plan:m.plan,
     partial:peers.some(x=>x.partial||x.pending),at:Math.max(...peers.map(x=>x.seen)),bins:archived(this.sql,i+1,m.plan)}
   }else{
    const [row]=this.sql.exec('SELECT payload FROM state WHERE slot=?',i+1)
    if(row?.payload)devices[i]={...JSON.parse(row.payload),at:newest.seen}
   }
  }
  const history=this.sql.exec('SELECT * FROM history ORDER BY at DESC,seq DESC LIMIT 60').toArray()
  const requests=[]
  for(const row of this.sql.exec('SELECT * FROM requests')){
   const from=pairs.findIndex(pair=>pair.some(m=>m?.id===row.id))+1
   if(from&&(sources[row.slot-1]||pairs[from-1][1]))continue
   requests.push({slot:row.slot,from,device:row.id.slice(0,8),platform:row.platform,ticket:row.ticket})
  }
  return {devices,sources,history,requests,config:preferences(this.sql)}
 }
}
