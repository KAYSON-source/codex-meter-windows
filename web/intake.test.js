import test from 'node:test'
import assert from 'node:assert/strict'
import {parseLines} from './intake.js'
import {reconcile} from './official.js'
const line=(text,x,y)=>({text,bbox:{x0:x,x1:x+100,y0:y,y1:y+20}})
test('only weekly limit percentages are paired with the nearest title',()=>{
 const rows=[line('Chats 99.9%',0,0),line('% of weekly limit',500,50),line('Settings',0,100),line('对 话 A',200,100),line('1.83%',500,101),line('<0.1%',500,150)]
 assert.deepEqual(parseLines(rows),[['对话 A','1.83']])
 assert.deepEqual(parseLines(rows.slice(2)),[])
})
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
