import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {analysisTables,latestReview,saveReview,applyReview} from './analysis.js'
import {verifyReview} from './auth.js'
import {createHmac} from 'node:crypto'

function fixture(){
 const db=new DatabaseSync(':memory:')
 const sql={exec(q,...args){const rows=db.prepare(q).all(...args);rows.toArray=()=>rows;return rows}}
 sql.exec('CREATE TABLE photos(id TEXT,slot INTEGER)')
 sql.exec("INSERT INTO photos VALUES('a',1),('b',1),('c',3)")
 analysisTables(sql)
 const input={cycle:'2026-01-17',reset:800000,weekFrom:195200,week:[1800,null,100],billing:[2400,null,100],sources:[['a','b'],[],['c']],expected:0}
 const report={billing:{from:input.cycle},active:{reset:input.reset},weekFrom:input.weekFrom,periods:{week:{gain:30,parts:[5,null,null]},billing:{gain:45}},out:[{},{},{}],unassigned:{}}
 return {sql,input,report,db}
}
test('replay, even in different photo order, is a no-op; corrections replace totals',()=>{
 const {sql,input,report}=fixture()
 assert.equal(saveReview(sql,report,input,10).revision,1)
 input.sources[0].reverse()
 assert.equal(saveReview(sql,report,input,20).duplicate,true)
 assert.equal(latestReview(sql,input.cycle).at,10)
 input.week[0]=2000
 assert.equal(saveReview(sql,report,input,30),null)
 input.expected=1
 assert.equal(saveReview(sql,report,input,40).revision,2)
 for(let i=0;i<2;i++)applyReview(report,latestReview(sql,input.cycle))
 assert.deepEqual(report.periods.week.parts,[20,null,1])
 assert.equal(report.unassigned.w,9)
 assert.equal(report.periods.billing.left,20)
})
test('reject wrong member, repeated source, stale window and excess',()=>{
 const {sql,input,report}=fixture()
 for(const patch of [{sources:[['a'],[],['b']]},{sources:[['a','a'],[],['c']]},{reset:900000},{week:[3000,null,100]},{billing:[4600,null,0]}])
  assert.equal(saveReview(sql,report,{...input,...patch},10),null)
})
test('rollover keeps billing but expires week; next cycle ignores old review',()=>{
 const {input,report}=fixture()
 report.active.reset+=604800
 applyReview(report,input)
 assert.equal(report.periods.week.reviewed,undefined)
 assert.equal(report.periods.billing.reviewed,true)
 const fresh=fixture().report
 fresh.billing.from='2026-02-17'
 applyReview(fresh,input)
 assert.equal(fresh.photoReview,undefined)
})
test('review signature is scoped to body and expires',async()=>{
 const env={SESSION_KEY:'test'},ts=String(Date.now())
 const headers=new Headers({'X-Review-Time':ts,'X-Review-Signature':createHmac('sha256','test').update('photo-review:'+ts+':{}').digest('hex')})
 assert.equal(await verifyReview({headers},env,'{}'),true)
 assert.equal(await verifyReview({headers},env,'[]'),false)
 headers.set('X-Review-Time','1000000000000')
 assert.equal(await verifyReview({headers},env,'{}'),false)
})
test('historical split is rounded once and does not distribute a later week',()=>{
 const {sql,input,report,db}=fixture()
 sql.exec("INSERT INTO photos VALUES('g',2)")
 input.sources[1]=['g']
 input.billing=[1123,801,234]
 report.pendingFull=true
 assert.equal(saveReview(sql,report,input,1).revision,1)
 const req={action:'split-previous',expected:1,cycle:input.cycle,gap:2342}
 assert.equal(saveReview(sql,report,{...req,gap:2343},2),null)
 assert.equal(saveReview(sql,report,req,2).revision,2)
 assert.equal(saveReview(sql,report,req,3).duplicate,true)
 const frozen=latestReview(sql,input.cycle)
 applyReview(report,frozen)
 const b=report.periods.billing
 assert.equal(b.left,0)
 assert.deepEqual(b.official,[11.23,8.01,2.34])
 assert.equal(frozen.split.extra.reduce((a,b)=>a+b),2342)
 report.pendingFull=false
 b.gain+=10
 applyReview(report,frozen)
 assert.equal(b.left,10)
 assert.equal(saveReview(sql,report,{...input,expected:2,billing:[1223,801,234]},4).revision,3)
 applyReview(report,latestReview(sql,input.cycle))
 assert.equal(b.left,9)
 assert.equal(report.periods.week.proportional,undefined)
 db.close()
})
