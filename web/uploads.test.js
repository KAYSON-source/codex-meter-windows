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
