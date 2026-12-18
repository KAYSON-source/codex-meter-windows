import {recordOfficial,calibrate} from './official.js'
import {ledger} from './ledger.js'
import {init,append,archived,preferences,revise} from './archive.js'
import {DurableObject} from 'cloudflare:workers'
import {decide,fingerprint,accepted} from './uploads.js'
function weekWeight(record){
 return record.bins.reduce((n,b)=>n+(Math.abs(b.r-record.reset)<=5?b.w:0),0)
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
  init(sql)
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
 async update(req){
  const now=Date.now()
  return this.ctx.storage.transactionSync(()=>{
   this.prune(now)
   const states=[null,null,null]
   for(const s of this.sql.exec('SELECT slot,meta FROM state WHERE slot>0'))states[s.slot-1]=JSON.parse(s.meta)
   const {slot,id,platform,record,hash,raw}=req
   const old=states[slot-1]
   const modern=record?.version===8
   let status=decide(states,req)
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
    if(modern&&status==='saved'){
     const {skipped:repeated}=append(this.sql,slot,record)
     skipped=repeated
     if(!old?.v8||record.stamp>=old.stamp)Object.assign(meta,{stamp:record.stamp,reset:record.reset,used:record.used,plan:record.plan})
     const bins=archived(this.sql,slot,meta.plan)
     Object.assign(meta,{v8:true,at:now,hash:record.more?'':record.hash,raw:record.more?'':record.hash,
       receiving:record.more?record.hash:'',pending:record.more,partial:record.partial,skipped:(old?.pending?old.skipped:0)+skipped,
       weight:weekWeight({bins,reset:meta.reset}),lastUse:bins.findLast(b=>b.n)?.a})
    }else if(status==='saved'){
     Object.assign(meta,{stamp:record.stamp,at:now,hash,partial:record.partial,weight:weekWeight(record)})
    }
    if(record&&!modern)meta.raw=raw
    if(status==='empty'&&old?.stamp){meta.seen=old.seen;meta.pending=true;meta.raw='';meta.hash=''}
    this.write(slot,meta,status==='saved'&&!modern?record:null)
   }
   if(status!=='checked'&&!meta.pending)this.log(slot,meta,status,now)
   return {slot,status,at:meta.at,skipped,ack:meta.v8&&!meta.pending?meta.raw:''}
  })
 }
 async approve(slot,ticket){
  return this.ctx.storage.transactionSync(()=>{
   const now=Date.now()
   this.prune(now)
   const request=this.sql.exec('SELECT * FROM requests WHERE slot=? AND ticket=?',slot,ticket).toArray()[0]
   if(!request)return false
   const rows=this.sql.exec('SELECT * FROM state WHERE slot>0').toArray()
   const from=rows.find(row=>JSON.parse(row.meta).id===request.id)
   const dest=rows.find(row=>row.slot===slot)
   // Never merge two existing histories or evict a second member during a move.
   if(from&&dest)return false
   if(from){
    const meta=JSON.parse(from.meta)
    this.sql.exec('UPDATE state SET slot=? WHERE slot=?',slot,from.slot)
    this.sql.exec('UPDATE batches SET slot=? WHERE slot=?',slot,from.slot)
    this.sql.exec('UPDATE observations SET slot=? WHERE slot=?',slot,from.slot)
    this.sql.exec('DELETE FROM settled')
    revise(this.sql,'成员更正，重新核算历史分摊')
    this.log(slot,meta,'moved',now)
   }else if(dest){
    const meta=JSON.parse(dest.meta)
    Object.assign(meta,{id:request.id,platform:request.platform,raw:'',hash:'',pending:true})
    this.write(slot,meta,null)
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
   const totals=ledger(devices,now,start,config,this.sql,end)
   calibrate(this.sql,totals,now,start,end)
   const changes=this.sql.exec('SELECT * FROM revisions ORDER BY at DESC LIMIT 10').toArray()
   return {...totals,sources,history,requests,config,now,changes}
  })
 }
 async budget(config){
  this.sql.exec("INSERT OR REPLACE INTO settings VALUES('budget',?)",JSON.stringify(config))
 }
 async report(){
  this.prune(Date.now())
  const devices=[null,null,null],sources=[null,null,null]
  for(const row of this.sql.exec('SELECT * FROM state WHERE slot>0')){
   const i=row.slot-1,m=JSON.parse(row.meta)
   sources[i]={version:m.version,lastUse:m.lastUse,skipped:m.skipped,pending:m.pending,device:m.id.slice(0,8),platform:m.platform,at:m.at,seen:m.seen,stamp:m.stamp}
   if(m.v8)devices[i]={version:8,stamp:m.stamp,reset:m.reset,used:m.used,plan:m.plan,partial:m.partial||m.pending,at:m.seen,bins:archived(this.sql,i+1,m.plan)}
   else if(row.payload)devices[i]={...JSON.parse(row.payload),at:m.seen}
  }
  const history=this.sql.exec('SELECT * FROM history ORDER BY at DESC,seq DESC LIMIT 60').toArray()
  const requests=[]
  for(const row of this.sql.exec('SELECT * FROM requests')){
   const from=this.sql.exec("SELECT slot FROM state WHERE json_extract(meta,'$.id')=?",row.id).toArray()[0]?.slot
   if(from&&sources[row.slot-1])continue
   requests.push({slot:row.slot,from,device:row.id.slice(0,8),platform:row.platform,ticket:row.ticket})
  }
  return {devices,sources,history,requests,config:preferences(this.sql)}
 }
}
