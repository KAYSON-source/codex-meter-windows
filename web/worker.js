import page from './board.html?raw'
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}
const reply=(obj,status=200)=>Response.json(obj,{status,headers})
const date=t=>new Date(t+32400000).toISOString().slice(0,10)
const pct=x=>Number.isFinite(x)&&x>=0&&x<=100
export function clean(x,now){
 if(!x||!Array.isArray(x.rows)||x.rows.length>60||!Number.isInteger(x.reset)||!Number.isInteger(x.stamp)||x.stamp>now/1000+300||x.stamp<0||x.reset<x.stamp||x.reset>x.stamp+605000||!pct(x.used))throw Error()
 const rows=x.rows.map(({day,reset,steps})=>{
  if(typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day)||day<'2026-12-17'||day>date(now)||!Number.isInteger(reset)||reset<0||reset>now/1000+605000||date(reset*1000)<day||date((reset-605000)*1000)>day||!Array.isArray(steps)||steps.length>100||!steps.every(v=>pct(v)&&Number.isInteger(v)&&v>0))throw Error()
  return {day,reset,steps:[...new Set(steps)]}
 })
 return {rows,reset:x.reset,stamp:x.stamp,used:x.used,at:now}
}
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
  const devices=await Promise.all([1,2,3].map(i=>env.DATA.get('device'+i,'json')))
  return reply({devices,now:Date.now(),names:env.NAMES?JSON.parse(env.NAMES):["A","B","C"]})
 }
 if(path==='/api/sync'&&req.method==='POST'&&slot>0){
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=32768))return reply({},413)
  let record
  try{record=clean(await req.json(),Date.now())}catch{return reply({},400)}
  await env.DATA.put('device'+slot,JSON.stringify(record),{expirationTtl:3888000})
  return reply({slot})
 }
 return reply({},403)
}}
