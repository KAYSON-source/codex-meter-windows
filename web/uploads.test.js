import test from 'node:test'
import assert from 'node:assert/strict'
import {decide,fingerprint} from './uploads.js'
const states=[{id:'first',hash:'a',raw:'body',stamp:10},null,null]
const req={slot:1,id:'first',hash:'b',record:{stamp:11}}
test('a device and a member each occupy one position',()=>{
 assert.equal(decide(states,req),'saved')
 assert.equal(decide(states,{...req,slot:2}),'wrongMember')
 assert.equal(decide(states,{...req,id:'second'}),'wrongDevice')
 assert.equal(decide(states,{...req,id:''}),'wrongDevice')
 assert.equal(decide(states,{...req,id:'second',slot:2,hash:'a'}),'copied')
})
test('retries and stale uploads never replace the current snapshot',async()=>{
 assert.equal(decide(states,{...req,hash:'a'}),'duplicate')
 assert.equal(decide(states,{...req,probe:'body'}),'checked')
 assert.equal(decide(states,{...req,probe:'missing'}),'resend')
 assert.equal(decide(states,{...req,record:{stamp:8}}),'stale')
 assert.equal(decide(states,{...req,record:{stamp:12,partial:true}}),'partial')
 assert.equal(await fingerprint({at:5,used:30}),await fingerprint({at:8,used:30}))
})
import {validBatch,reconcile,calibrate} from './official.js'
const sample=(at,bp,slot=1)=>({chat:'a',device:slot,slot,reset:20000,at,bp})
const totals=()=>({gain:10,parts:[2,4,null],windows:4})
test('only new lifetime increments replace estimated shares without inflating totals',()=>{
 const p=totals()
 reconcile(p,[sample(1,1101)])
 assert.deepEqual(p.parts,[2,4,null])
 reconcile(p,[sample(1,1101),sample(2,1401),sample(3,1401)])
 assert.deepEqual(p.official,[3,0,0])
 assert.deepEqual(p.parts,[3,3,null])
 assert.equal(p.left,4)
 assert.deepEqual(p.estimated,[0,3,0])
})
test('conflicts, rollbacks, resets and excessive deltas never increase a personal balance',()=>{
 for(const row of [sample(2,950),sample(2,1200,2),{...sample(2,1200),reset:5000},sample(2,4200)]){
  const p=totals();reconcile(p,[sample(1,1101),row])
  assert.deepEqual(p.parts,[2,4,null]);assert.deepEqual(p.official,[0,0,0])
 }
 const batch={at:100,reset:200,rows:[{key:'a'.repeat(32),bp:1101}]}
 assert(validBatch(batch,105));assert(!validBatch(batch,220));assert(!validBatch({...batch,rows:[...batch.rows,...batch.rows]},110))
})
test('a single device can account for a portion of an otherwise unassigned week',()=>{
 const p={gain:10,windows:0,parts:[null,null,null]}
 reconcile(p,[sample(1,1101),sample(2,1211)])
 assert.deepEqual(p.parts,[1.1,null,null])
 assert.equal(p.left,8.9)
})
import {routeDevice} from './uploads.js'
test('two devices keep independent cursors and a single member',()=>{
 const pairs=[[{id:'A',v8:true,stamp:12,raw:'alpha'},null],[null,null],[null,null]]
 const second={slot:1,id:'B',record:{version:8,stamp:5},hash:'two'}
 assert.equal(routeDevice(pairs,second).status,'saved')
 pairs[0][1]={id:'B',v8:true,stamp:5,raw:'beta'}
 assert.equal(routeDevice(pairs,{slot:1,id:'A',probe:'alpha'}).status,'checked')
 assert.equal(routeDevice(pairs,{slot:1,id:'B',probe:'beta'}).status,'checked')
 assert.equal(routeDevice(pairs,{slot:1,id:'B',probe:'alpha'}).status,'resend')
 assert.equal(routeDevice(pairs,{...second,slot:2}).status,'wrongMember')
 assert.equal(routeDevice(pairs,{...second,id:'C'}).status,'wrongDevice')
})
test('two devices merge overlapping official increments, never bridge a missing baseline',()=>{
 const other=(at,bp)=>({...sample(at,bp),device:2})
 const p=totals()
 reconcile(p,[sample(1,100),other(2,300)])
 assert.equal(p.official[0],0)
 reconcile(p,[sample(1,100),sample(3,250),other(2,150),other(4,300)])
 assert.equal(p.official[0],2)
 reconcile(p,[sample(1,100),sample(3,200),other(4,350),other(5,450)])
 assert.equal(p.official[0],2)
})
