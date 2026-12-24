import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {weeklyTable,weeklySamples,saveWeekly} from './weekly.js'
import {ledger} from './ledger.js'
const stamp=Date.parse('2026-12-25T01:10:00+09:00')/1000,reset=stamp+210000
const sample={stamp,reset,used:43}
function device(at,used){
 const r=reset-15
 return {stamp:at,reset:r,used,version:8,plan:'test',at:at*1000,bins:[{t:at,r,l:used,h:used,w:10,c:1}]}
}
function run(input,readings,decisions=[]){
 return ledger(input,(stamp+1800)*1000,undefined,undefined,null,undefined,decisions,readings)
}
test('signed sample storage accepts replay only once and rejects stale or invalid values',()=>{
 const db=new DatabaseSync(':memory:')
 const sql={exec(q,...a){const rows=db.prepare(q).all(...a);rows.toArray=()=>[...rows];return rows}}
 weeklyTable(sql)
 assert.equal(saveWeekly(sql,sample,stamp*1000).duplicate,false)
 assert.equal(saveWeekly(sql,sample,stamp*1000).duplicate,true)
 for(const patch of [{stamp:stamp-1},{used:null},{used:101},{used:44},{reset:stamp},{stamp:stamp+600}])assert.equal(saveWeekly(sql,{...sample,...patch},stamp*1000),null)
 assert.deepEqual(weeklySamples(sql).map(x=>({...x})),[sample])
 db.close()
})
test('account reading is merged with device replays and never attributed to a member',()=>{
 const earlier=device(stamp-43200,35)
 for(const devices of [[earlier,null,null],[earlier,device(stamp,43),device(stamp+900,43)]]){
  const r=run(devices,[sample,{...sample,stamp:stamp+300}])
  assert.equal(r.periods.billing.gain,43)
  assert.equal(r.periods.week.gain,43)
  assert.equal(r.periods.week.left,43)
  assert.equal(r.windows.length,1)
  assert.equal(r.resets.length,0)
 }
 const r=run([device(stamp+900,45),null,null],[sample])
 assert.equal(r.active.used,45)
 assert.equal(r.officialSnapshot,false)
 assert.equal(r.periods.billing.gain,45)
})
test('confirmed refill retains old peak and adds only the new cumulative reading',()=>{
 const old=stamp-4*86400,previous=old+500000
 const a=device(old,100)
 a.reset=a.bins[0].r=previous
 const decision={id:'full/2026-12-21/'+old+'/'+previous,at:old+36000,amount:100}
 const r=run([a,device(stamp-43200,35),null],[sample],[decision])
 assert.equal(r.billing.extra,100)
 assert.equal(r.periods.billing.gain,143)
 assert.equal(r.periods.week.gain,43)
})
