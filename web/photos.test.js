import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {imageType,photoTables,storePhoto,loadPhoto} from './photos.js'

test('image format does not depend on text recognition',()=>{
 for(const [hex,mime] of [['89504e470d0a1a0a','image/png'],['ffd8ff','image/jpeg'],['474946383961','image/gif'],['524946460000000057454250','image/webp'],['3c68746d6c',null]])
  assert.equal(imageType(Buffer.from(hex,'hex')),mime)
})
test('preserve chunks and deduplicate per member without changing upload time',()=>{
 const db=new DatabaseSync(':memory:')
 const sql={exec(q,...args){return db.prepare(q).all(...args.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v))}}
 photoTables(sql)
 const bytes=new Uint8Array(1200000)
 bytes[0]=1;bytes[524288]=2;bytes[1199999]=3
 const save=slot=>storePhoto(sql,slot,'digest','image/png',bytes.buffer)
 const first=save(1)
 assert.equal(first.duplicate,false)
 assert.deepEqual(save(1),{...first,duplicate:true})
 assert.notEqual(save(2).id,first.id)
 assert.equal(loadPhoto(sql,'missing'),null)
 assert.deepEqual(new Uint8Array(loadPhoto(sql,first.id).buffer),bytes)
 db.close()
})
