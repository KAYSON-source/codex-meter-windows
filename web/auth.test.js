import {test} from 'node:test'
import assert from 'node:assert/strict'
import {login,authenticated} from './auth.js'
test('password gate, session expiry, logout and rate limiting',async()=>{
 const origin='https://test.invalid'
 const env={SESSION_KEY:crypto.randomUUID(),BOARD_PASSWORD:crypto.randomUUID(),LOGIN_LIMIT:{limit:async()=>({success:true})}}
 const request=(password,path='/login')=>{
  const body=JSON.stringify({password})
  return new Request(origin+path,{method:'POST',body,headers:{Origin:origin,'Content-Length':String(body.length),'Content-Type':'application/json'}})
 }
 const cookieRequest=c=>new Request(origin,{headers:{Cookie:c}})
 assert.equal(await authenticated(cookieRequest(''),env),false)
 assert.equal((await login(request(''),env,{})).status,401)
 const res=await login(request(env.BOARD_PASSWORD),env,{})
 assert.equal(res.status,204)
 const cookie=res.headers.get('set-cookie').split(';')[0]
 assert(await authenticated(cookieRequest(cookie),env))
 assert.equal(await authenticated(cookieRequest(cookie.replace(/=\d+/, '=1000000000')),env),false)
 assert.equal(await authenticated(cookieRequest(cookie),{...env,SESSION_KEY:crypto.randomUUID()}),false)
 assert.match((await login(request('','/logout'),env,{})).headers.get('set-cookie'),/Max-Age=0/)
 env.LOGIN_LIMIT.limit=async()=>({success:false})
 assert.equal((await login(request(env.BOARD_PASSWORD),env,{})).status,429)
})
