import test from 'node:test'
import assert from 'node:assert/strict'
import {reconcile} from './official.js'
test('web and desktop observations are not summed for the same member',()=>{
 const p={gain:10,parts:[5,2,1]}
 const samples=(device,chat,bp)=>[0,bp].map((v,i)=>({slot:1,device,chat,bp:v,at:100+i,reset:123}))
 reconcile(p,[...samples('web-1','title',125),...samples('desktop','session',100)])
 assert.deepEqual(p.official,[1.25,0,0])
})
import {price} from './rules.js'
test('Astra weighting applies to raw tokens only, never to quota snapshots or Top chats',()=>{
 const t=Date.parse('2026-12-18T00:00:00Z')/1000
 const cost=m=>price({t,e:[{m,s:'standard',i:3000000,c:0,o:0,q:0,n:3000000}]},'pro')
 assert.equal(cost('gpt-6.3-astra').w,cost('gpt-6.2-astra').w/3)
 assert.equal(cost('gpt-6.3-astra').c,cost('gpt-6.2-astra').c)
 for(const device of ['web-1','desktop']){
  const p={gain:85,parts:[null,null,null]}
  reconcile(p,[1101,1401].map((bp,i)=>({slot:1,device,chat:'same',bp,at:t+i*60,reset:t+3600})))
  assert.equal(p.gain,85)
  assert.equal(p.official[0],3)
  assert.equal(p.parts[0],3)
  assert.equal(p.left,82)
 }
})
