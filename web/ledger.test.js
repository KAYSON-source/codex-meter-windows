import test from 'node:test'
import assert from 'node:assert/strict'
import {ledger,clean} from './ledger.js'
const now=Date.parse('2026-12-18T01:00Z'),reset=now/1000+500000
function make(w=100){
 const bins=[0,1,2,3,4].map(i=>({t:now/1000-9000+1800*i,r:reset,l:i,h:i+1,w}))
 return clean({plan:'prolite',stamp:now/1000,reset,version:5,used:5,bins},now)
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
 assert.throws(()=>clean({...a,version:4},now))
 a.bins[1].h=2;a.bins[2].h=2
 b.plan='plus';assert.equal(ledger([a,b,c],now).out[1].w,null)
 b.plan=a.plan;c.at-=86400000
 assert.equal(ledger([a,b,c],now).unassigned.w,5)
})
