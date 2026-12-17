import test from 'node:test'
import assert from 'node:assert/strict'
import {ledger,clean} from './ledger.js'
const now=Date.parse('2026-12-18T01:00Z'),reset=now/1000+500000
function make(w=100){
 const bins=[0,1,2,3,4].map(i=>({t:now/1000-9000+1800*i,r:reset,l:i,h:i+1,w,c:w}))
 return clean({plan:'prolite',stamp:now/1000,reset,version:6,used:5,bins},now)
}
test('missing data never becomes personal quota',()=>{
 for(const b of [null,make()]){
 const r=ledger([make(),b,null],now)
 assert.equal(r.out[0].w,null);assert.equal(r.unassigned.w,5)
 assert.equal(r.out[0].week,500)
 }
})
test('weighted overlap, gaps and conservation',()=>{
 const a=make(),b=make(200),c=make(300)
 c.bins[4].w=0
 const r=ledger([a,b,c],now)
 assert.equal(r.out[1].w/r.out[0].w,2)
 assert.equal(r.unassigned.w,0.5)
 assert.ok(Math.abs(r.unassigned.m-0.5*7/31)<1e-8)
 a.bins[4].u=true
 assert.equal(ledger([a,b,c],now).unassigned.w,1)
 b.partial=true
 assert.equal(ledger([a,b,c],now).unassigned.w,5)
})
test('rollback, old client, wrong plan, stale upload',()=>{
 const a=make(),b=make(),c=make()
 assert.throws(()=>clean({...a,version:5},now))
 a.bins[1].h=2;a.bins[2].h=2
 b.plan='plus';assert.equal(ledger([a,b,c],now).out[1].w,null)
 b.plan=a.plan;c.at-=86400000
 assert.equal(ledger([a,b,c],now).unassigned.w,5)
})
test('equal credit equivalents, different plan weights; raw account untouched',()=>{
 const a=make(100),b=make(300),c=make(100)
 for(const d of [a,b,c]) for(const bin of d.bins)bin.c=300
 const r=ledger([a,b,c],now)
 assert.deepEqual(r.out.map(x=>x.weekCredits),[1500,1500,1500])
 assert.deepEqual(r.out.map(x=>x.week),[500,1500,500])
 assert.deepEqual(r.out.map(x=>x.w),[1,3,1])
 assert.equal(r.active.used,5)
 assert.equal(r.accountWeek,5)
 assert.equal(r.unassigned.w,0)
 const solo=ledger([a,null,null],now)
 assert.equal(solo.out[0].w,null)
 assert.equal(solo.unassigned.w,5)
 assert.throws(()=>clean({...a,version:5},now))
 assert.throws(()=>clean({...a,bins:[{...a.bins[0],c:undefined}]},now))
})
