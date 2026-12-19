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
test('additional work never reprices the first four intervals',()=>{
 const result=n=>ledger([0,1,2].map(k=>{
  const d=make()
  d.bins=d.bins.slice(0,n).map((b,i)=>({...b,w:i<3?[.7,.2,.1][k]:[0,9,1][k]}))
  d.used=n
  return d
 }),now)
 for(const n of [4,5])assert.equal(result(n).out[0].w,2.1)
})
test('midnight gap stays outside selected date and billing days clamp to month end',()=>{
 const x=make(),t=Date.parse('2026-12-18T00:00:00+09:00')/1000
 x.bins=[{...x.bins[0],t:t-1800,l:5,h:5},{...x.bins[1],t:t+1800,l:19,h:20}]
 x.used=20
 const p=ledger([x,null,null],now,'2026-12-18').periods
 assert.equal(p.custom.gain,1);assert.equal(p.custom.gap,14)
 assert.equal(p.today.work[0],100);assert.equal(p.week.gain,20)
 const {billing}=ledger([],Date.parse('2027-02-28T01:00Z'),'2026-12-17',{start:31})
 assert.equal(billing.from,'2027-02-28');assert.equal(billing.to,'2027-03-30')
})
import {price} from './rules.js'
test('server plan rules preserve raw credit equivalents and flag unsupported models',()=>{
 const event={m:'gpt-6.3-astra',i:3000000,c:0,o:0,q:0,n:3000000,s:'standard'}
 const b={t:now/1000,e:[event,{...event,m:'unknown'}]}
 const result=price(b,'prolite')
 assert.equal(result.w,200);assert.equal(result.c,600);assert.equal(result.unknown,1)
})
test('daily cumulative submissions match a single-day query and never add the previous reading',()=>{
 const t=Date.parse('2026-12-18T00:00:00+09:00')/1000
 const samples=[1,2,3].map(w=>{
  const d=make(w)
  d.bins=d.bins.map((b,i)=>({...b,t:t-7200+1800*i,l:20+i,h:21+i}))
  d.used=25
  return d
 })
 const result=ledger(samples,now,'2026-12-17',undefined,null,'2026-12-17')
 assert.deepEqual(result.periods.yesterday,result.periods.custom)
 assert.equal(result.periods.today.gain,1)
 assert.equal(result.periods.week.gain,25)
 assert.equal(result.periods.yesterday.work[0],4)
 assert.deepEqual(ledger(samples,now).periods.week,result.periods.week)
})
