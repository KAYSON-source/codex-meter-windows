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
