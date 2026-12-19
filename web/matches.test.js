import test from 'node:test'
import assert from 'node:assert/strict'
import {compareShot} from './matches.js'
import {reconcile} from './official.js'
const sample=(device,at,bp,slot=1)=>({device,slot,chat:'session',reset:5000,at,bp})
test('device-specific preview blocks duplicates, rollbacks and foreign sessions',()=>{
 const local=[sample('a',100,1101),sample('a',300,1521)]
 const preview=(at,bp)=>compareShot(local,1,'a',at,bp)
 assert.equal(preview(100,1101).state,'duplicate')
 assert.equal(preview(110,1101).state,'unchanged')
 assert.equal(preview(200,1550).state,'rollback')
 assert.equal(preview(310,1400).state,'rollback')
 assert.equal(preview(310,1600).delta,79)
 assert.equal(compareShot(local,1,'b',400,1550).state,'baseline')
 assert.equal(compareShot(local,2,'b',400,1550).state,'conflict')
})
test('late backfill, a second device and legacy web readings do not inflate the total',()=>{
 const p={parts:[null,null,null],gain:86}
 reconcile(p,[sample('a',100,1101),sample('a',300,1521),sample('b',200,1200),sample('b',400,1521),sample('a',200,1200),
  ...[1101,1521].map((bp,i)=>({...sample('web-1',100+200*i,bp),chat:'title'}))])
 assert.equal(p.official[0],4.2)
 assert.equal(p.left,81.8)
})

import {saveLinks,reviewShot,readings} from './matches.js'
import {DatabaseSync} from 'node:sqlite'
test('legacy links survive reindexing, preview, replays, and device overlap',()=>{
 const db=new DatabaseSync(':memory:')
 try{
  db.exec('CREATE TABLE chat_links(device,title,chat,legacy,PRIMARY KEY(device,title,chat)); CREATE TABLE observations(slot,device,chat,reset,at,bp,PRIMARY KEY(device,chat,reset,at))')
  const sql={exec(query,...args){
   const stmt=db.prepare(query)
   if(query.startsWith('SELECT')){
    const values=stmt.all(...args)
    return Object.assign(values,{toArray:()=>values})
   }
   stmt.run(...args)
  }}
  sql.exec("INSERT INTO observations VALUES(1,'mac','old',5000,100,1101)")
  sql.exec("INSERT INTO chat_links VALUES('mac','title','chat','old')")
  for(const id of ['mac','win'])saveLinks(sql,id,[{title:'title',chat:'chat'}])
  const add=(id,at,bp,preview=false)=>reviewShot(sql,1,id,{reset:5000,at,rows:[{key:'title',bp}],preview})
  assert.equal(add('mac',200,1521,true).results[0].delta,420)
  assert.equal(readings(sql,0).length,1)
  assert.equal(add('mac',200,1521).added,1)
  assert.equal(add('mac',200,1521).added,0)
  assert.equal(add('mac',300,1521).added,0)
  assert.equal(add('win',150,1300).results[0].state,'baseline')
  assert.equal(add('win',200,1521).added,1)
  const p={gain:10,parts:[null,null,null]}
  reconcile(p,readings(sql,0))
  assert.equal(p.official[0],4.2)
  saveLinks(sql,'mac',[{title:'title',chat:'collision'}])
  assert.equal(add('mac',500,1600,true).results[0].state,'ambiguous')
 }finally{db.close()}
})
