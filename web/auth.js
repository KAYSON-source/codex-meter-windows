const text=new TextEncoder()
const name='__Host-meter'
const ttl=12*60*60
const cookie=(value,maxAge)=>name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge
const signKey=env=>crypto.subtle.importKey('raw',text.encode(env.SESSION_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
const sign=async(key,value)=>new Uint8Array(await crypto.subtle.sign('HMAC',key,text.encode(value)))
export async function verifyReview(req,env,body){
 const ts=req.headers.get('X-Review-Time'),signature=req.headers.get('X-Review-Signature')
 if(!env.SESSION_KEY||!/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>120000||!/^[a-f0-9]{64}$/.test(signature))return false
 const mac=Uint8Array.from(signature.match(/../g),s=>parseInt(s,16))
 return crypto.subtle.verify('HMAC',await signKey(env),mac,text.encode('photo-review:'+ts+':'+body))
}
export async function authenticated(req,env){
 const value=(req.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)
 if(!env.SESSION_KEY||!env.BOARD_PASSWORD||!value)return false
 const match=value.match(/^(\d{10}\.[a-f0-9-]{36})\.([a-f0-9]{64})$/)
 if(!match||Number(match[1].split('.')[0])<=Date.now()/1000)return false
 const mac=Uint8Array.from(match[2].match(/../g),s=>parseInt(s,16))
 return crypto.subtle.verify('HMAC',await signKey(env),mac,text.encode('session:'+match[1]))
}
export async function login(req,env,headers){
 const result=(status,c)=>new Response(null,{status,headers:c?{...headers,'Set-Cookie':c}:headers})
 if(req.method!=='POST'||req.headers.get('Origin')!==new URL(req.url).origin)return result(403)
 if(new URL(req.url).pathname==='/logout')return result(204,cookie('',0))
 if(!env.BOARD_PASSWORD||!env.SESSION_KEY||!env.LOGIN_LIMIT)return result(503)
 if(req.headers.get('Content-Type')!=='application/json'||!(Number(req.headers.get('Content-Length')||Infinity)<=1024))return result(400)
 const {success}=await env.LOGIN_LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'unknown'})
 if(!success)return result(429)
 const input=await req.json().catch(()=>null)
 if(typeof input?.password!=='string')return result(400)
 const key=await signKey(env)
 const expected=await sign(key,'password:'+env.BOARD_PASSWORD)
 if(!await crypto.subtle.verify('HMAC',key,expected,text.encode('password:'+input.password)))return result(401)
 const value=(Math.floor(Date.now()/1000)+ttl)+'.'+crypto.randomUUID()
 const mac=Array.from(await sign(key,'session:'+value),x=>x.toString(16).padStart(2,'0')).join('')
 return result(204,cookie(value+'.'+mac,ttl))
}
