import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {photoDevices,tagPhoto,imageType,photoTables,storePhoto,loadPhoto} from './photos.js'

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
test('offer only member devices, with optional platform for unconnected machines',()=>{
 const [first,second]=photoDevices([[{id:'123456789abc',platform:'macOS'},{id:'abcdef123456',platform:'Windows'}],[null,null]])
 assert.deepEqual(first.map(m=>m.device),['12345678','abcdef12'])
 assert.deepEqual(second.map(m=>m.device),['macOS','Windows'])
})
test('source tags are optional and duplicates cannot overwrite them',()=>{
 const db=new DatabaseSync(':memory:')
 const sql={exec(q,...args){return db.prepare(q).all(...args.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v))}}
 photoTables(sql)
 const save=device=>storePhoto(sql,1,'hash','image/png',new ArrayBuffer(10),{platform:'Windows',device})
 const {id}=save('abcde123')
 assert.equal(save('12345678').duplicate,true)
 assert.equal(sql.exec('SELECT device FROM photo_sources')[0].device,'abcde123')
 tagPhoto(sql,id,null)
 assert.equal(sql.exec('SELECT device FROM photo_sources').length,0)
 assert.equal(loadPhoto(sql,id).buffer.byteLength,10)
 db.close()
})
