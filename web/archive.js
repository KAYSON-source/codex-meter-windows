import {price,rules,day} from './rules.js'
export function init(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS before8 AS SELECT * FROM state')
 sql.exec('CREATE TABLE IF NOT EXISTS history_before8 AS SELECT * FROM history')
 sql.exec('CREATE TABLE IF NOT EXISTS batches(slot INTEGER,t INTEGER,r INTEGER,plan TEXT,body TEXT,summary TEXT,PRIMARY KEY(slot,t,r))')
 sql.exec('CREATE TABLE IF NOT EXISTS fingerprints(id TEXT PRIMARY KEY)')
 sql.exec('CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT)')
 sql.exec('CREATE TABLE IF NOT EXISTS settled(k TEXT PRIMARY KEY,v TEXT)')
 sql.exec('CREATE TABLE IF NOT EXISTS revisions(at INTEGER,reason TEXT)')
}
export function append(sql,slot,record){
 let skipped=0,added=0
 const late=new Set()
 for(const b of record.bins){
  const [prev]=sql.exec('SELECT body FROM batches WHERE slot=? AND t=? AND r=?',slot,b.t,b.r)
  const row=prev?JSON.parse(prev.body):{...b,e:[]}
  const ids=b.e.map(x=>x.id)
  const known=new Set([...sql.exec('SELECT id FROM fingerprints WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(ids))].map(x=>x.id))
  const fresh=[]
  for(const e of b.e){
   if(known.has(e.id)){skipped++;continue}
   known.add(e.id);fresh.push(e.id);row.e.push(e);added++
  }
  if(fresh.length)sql.exec('INSERT INTO fingerprints SELECT value FROM json_each(?)',JSON.stringify(fresh))
  if(row.f>b.f){row.f=b.f;row.l=b.l}
  row.h=Math.max(row.h,b.h);row.a=Math.max(row.a,b.a)
  const body=JSON.stringify(row)
  if(body===prev?.body)continue
  const date=day(row.t)
  if(!late.has(date)&&sql.exec('SELECT 1 FROM settled WHERE k=?',row.r+'/'+date).toArray().length)late.add(date)
  const summary={...row,...price(row,record.plan),e:undefined,revision:rules.at(-1).version}
  sql.exec('INSERT OR REPLACE INTO batches VALUES(?,?,?,?,?,?)',slot,b.t,b.r,record.plan,body,JSON.stringify(summary))
 }
 for(const date of late){
  revise(sql,date+' 补传了历史记录，保留已结算额度，仅更新工作量')
 }
 return {skipped,added}
}
export function archived(sql,slot,plan){
 const bins=[]
 for(const row of sql.exec('SELECT t,r,summary FROM batches WHERE slot=? AND plan=? ORDER BY t',slot,plan)){
  let b=JSON.parse(row.summary)
  if(b.revision!==rules.at(-1).version){
   const body=JSON.parse(sql.exec('SELECT body FROM batches WHERE slot=? AND t=? AND r=?',slot,row.t,row.r).one().body)
   b={...b,...price(body,plan),revision:rules.at(-1).version}
   sql.exec('UPDATE batches SET summary=? WHERE slot=? AND t=? AND r=?',JSON.stringify(b),slot,row.t,row.r)
  }
  bins.push(b)
 }
 return bins
}
export function preferences(sql){
 const [row]=sql.exec("SELECT v FROM settings WHERE k='budget'")
 return row?JSON.parse(row.v):{shares:null,start:17}
}
export function revise(sql,reason){
 sql.exec('INSERT INTO revisions VALUES(?,?)',Date.now(),reason)
}
