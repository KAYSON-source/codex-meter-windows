import test from 'node:test'
import assert from 'node:assert/strict'
import {ledger} from './ledger.js'
const t=Date.parse('2026-12-17T18:00:00+09:00')/1000
const r=t+604800
function make(rows){
 const bins=rows.map(([offset,value,reset=r])=>({t:t+offset,r:reset,l:value,h:value,w:1,c:1,n:1}))
 const last=bins.at(-1)
 return {version:8,bins,stamp:last.t,at:last.t*1000,reset:last.r,used:last.h,plan:'pro'}
}
function run(input,decisions=[]){
 const now=Math.max(...input.map(x=>x.at))+1000
 return ledger(input,now,undefined,undefined,null,undefined,decisions)
}
test('nine seconds of reset drift cannot add a second 54 percent baseline',()=>{
 const primary=make([[0,0],[3600,54],[7200,87]])
 const second=make([[3600,54,r+9]])
 for(const ds of [[primary,second],[second,primary]]){
  const x=run(ds)
  assert.equal(x.windows.length,1)
  assert.deepEqual(x.resets,[])
  assert.equal(x.periods.month.gain,87)
  assert.equal(x.periods.billing.gain*x.periods.billing.factor,21.75)
  assert.equal(x.billing.from,'2026-12-17')
  assert.equal(x.billing.to,'2027-01-16')
 }
})
test('normal renewal adds observed usage but never expands the base budget',()=>{
 const x=run([make([[0,87],[604800,0,r+604800],[605100,30,r+604800]])])
 assert.equal(x.resets[0].type,'normal')
 assert.equal(x.billing.capacity,400)
 assert.equal(x.periods.billing.gain,117)
 assert.equal(x.periods.week.gain,30)
})
test('same or changed deadline, two reporters, only one confirmed extra refill',()=>{
 for(const next of [r,r+1800]){
  const ds=[0,9].map(d=>make([[0,87,r+d],[1800,0,next+d],[2100,30,next+d]]))
  const x=run(ds)
  assert.equal(x.resets.length,1)
  assert.equal(x.resets[0].type,'drop')
  assert.equal(x.periods.billing.gain,87)
  assert.equal(x.billing.capacity,400)
  const decision={...x.resets[0],amount:87}
  const y=run(ds,[decision])
  assert.equal(y.billing.capacity,487)
  assert.equal(y.periods.billing.gain,117)
  assert.equal(y.periods.week.gain,30)
  assert.equal((y.periods.billing.gain*y.periods.billing.factor).toFixed(2),'24.02')
 }
})
test('incompatible overlapping windows cannot inflate usage',()=>{
 const x=run([make([[0,12],[600,87]]),make([[300,54,r+600]])])
 assert.equal(x.resets[0].type,'overlap')
 assert.equal(x.periods.billing.gain,87)
})
test('no reset inference from a deadline moving early with rising percentage',()=>{
 const x=run([make([[0,40],[3000,54,r+3000],[3300,60,r+3000]])])
 assert.equal(x.resets[0].type,'shift')
 assert.equal(x.periods.billing.gain,46)
 assert.equal(x.billing.extra,0)
})
test('confirmed refill survives a different device reporting the same drop first',()=>{
 const data=[0,9].map(d=>make([[0,75,r+d],[900,10,r+d],[1800,20,r+d]]))
 const candidate=run(data).resets[0]
 const decision={id:candidate.id,at:candidate.at,amount:75}
 const y=run(data.reverse(),[decision])
 assert.equal(y.billing.extra,75)
 assert.equal(y.periods.billing.gain,95)
 assert.equal(y.periods.week.requests[0],2)
 assert.equal(y.periods.billing.requests[0],3)
})
test('the 17th starts a new budget and excludes any earlier refill',()=>{
 const start=Date.parse('2027-01-16T00:00:00+09:00')/1000-t
 const z=t+start+604800
 const history=[make([[start,60,z],[start+300,0,z],[start+86400,20,z]])]
 const event=run(history).resets[0]
 const x=run(history,[{...event,amount:60}])
 assert.equal(x.billing.from,'2027-01-17')
 assert.equal(x.billing.to,'2027-02-16')
 assert.equal(x.billing.capacity,400)
 assert.equal(x.periods.billing.gain,0)
 assert.equal(x.periods.billing.gap,20)
})
test('confirmed full refill retains prior spending while waiting for a new reading',()=>{
 const m={id:'full/2026-12-18/'+(t+28800)+'/'+r,at:t+72000,amount:99}
 const old=make([[0,0],[28800,99]])
 const waiting=run([old],[m])
 assert.equal(waiting.pendingFull,true)
 assert.equal(waiting.active,null)
 assert.equal(waiting.periods.week.gain,null)
 assert.equal(waiting.periods.billing.gain,99)
 assert.equal(waiting.billing.extra,99)
 for(const deadline of [r,r+48000]){
  const fresh=make([[0,0],[28800,99],[48000,12,deadline],[49000,15,deadline]])
  const result=run([fresh,structuredClone(fresh)],[m])
  assert.equal(result.resets.length,1)
  assert.equal(result.resets[0].pending,false)
  assert.equal(result.billing.extra,99)
  assert.equal(result.periods.billing.gain,114)
  assert.equal(result.periods.week.gain,15)
  assert.equal(result.weekFrom,t+48000)
 }
})
