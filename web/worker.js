import page from './board.html?raw'
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}
const reply=(obj,status=200)=>Response.json(obj,{status,headers})
import {clean,ledger} from './ledger.js'
export default {async fetch(req,env){
 const path=new URL(req.url).pathname
 if(path==='/'&&req.method==='GET')return new Response(page,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})
 if(!env.KEYS)return reply({},503)
 const keys=JSON.parse(env.KEYS)
 const key=req.headers.get('Authorization')
 const join=path.match(/^\/api\/join\/([123])$/)
 if(join&&req.method==='POST'&&env.INVITE&&key==='Bearer '+env.INVITE){
  const id=Number(join[1])
  return reply({Slot:id,View:keys[0],Write:keys[id]})
 }
 const slot=keys.findIndex(k=>key==='Bearer '+k)
 if(slot<0)return reply({},401)
 if(path==='/api/report'&&req.method==='GET'&&slot===0){
  const devices=await Promise.all([1,2,3].map(i=>env.DATA.get('v5-device'+i,'json')))
  const now=Date.now()
  const start=new URL(req.url).searchParams.get('start')||'2026-12-17'
  if(!/^20[0-9][0-9]-\d\d-\d\d$/.test(start)||start<'2026-12-17')return reply({},400)
  return reply({...ledger(devices,now,start),now,names:env.NAMES?JSON.parse(env.NAMES):["A","B","C"]})
 }
 if(path==='/api/sync'&&req.method==='POST'&&slot>0){
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=2097152))return reply({},413)
  let record
  try{record=clean(await req.json(),Date.now())}catch{return reply({},400)}
  await env.DATA.put('v5-device'+slot,JSON.stringify(record),{expirationTtl:3888000})
  return reply({slot})
 }
 return reply({},403)
}}
