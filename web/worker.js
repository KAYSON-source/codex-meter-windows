import collection from './collection.html?raw'
import {imageType,photoLimit} from './photos.js'
import intake from './intake.html?raw'
import client from './intake.js?raw'
import source from './collector.cjs?raw'
import {validBatch} from './official.js'
import loginPage from './login.html?raw'
import {authenticated,login,verifyReview} from './auth.js'
import page from './board.html?raw'
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}
const reply=(obj,status=200)=>Response.json(obj,{status,headers})
import {clean8} from './rules.js'
import {clean} from './ledger.js'
export {UploadLog} from './store.js'
import {digest,fingerprint,accepted} from './uploads.js'
export default {async fetch(req,env,ctx){
 const log=()=>ctx.exports.UploadLog.getByName('team')
 const path=new URL(req.url).pathname
 if(path==='/login'||path==='/logout')return login(req,env,headers)
 if((path==='/'||path==='/usage')&&req.method==='GET'){
  const body=await authenticated(req,env)?page.replace('<!-- intake -->',()=>intake+'\n'+collection).replace('// intake module',()=>client.replaceAll('export function','function')):loginPage
  return new Response(body,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})
 }
 if(path==='/api/photo-review'&&req.method==='POST'){
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=131072))return reply({},413)
  const body=await req.text()
  if(!await verifyReview(req,env,body))return reply({},403)
  let input
  try{input=JSON.parse(body)}catch{return reply({},400)}
  const result=input?.action==='weekly-snapshot'?await log().recordWeekly(input):await log().reviewPhotos(input)
  return result?reply(result):reply({},409)
 }
 if(path==='/api/photos'||path.startsWith('/api/photos/')){
  if(!await authenticated(req,env))return reply({},401)
  if(req.method==='GET'&&path==='/api/photos'){
   return reply({names:env.NAMES?JSON.parse(env.NAMES):['A','B','C'],...await log().photos()})
  }
  if(req.method==='GET'&&/^\/api\/photos\/[a-f0-9-]{36}$/.test(path)){
   const photo=await log().photo(path.split('/').pop())
   if(!photo)return reply({},404)
   return new Response(photo.buffer,{headers:{...headers,'Content-Type':photo.mime,'Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"}})
  }
  if(!['POST','PATCH'].includes(req.method))return reply({},405)
  if(req.headers.get('Origin')!==new URL(req.url).origin)return reply({},403)
  const slot=Number(req.headers.get('X-Photo-Member'))
  if(![1,2,3].includes(slot))return reply({},400)
  const device=req.headers.get('X-Photo-Device')||''
  if(req.method==='PATCH'&&/^\/api\/photos\/[a-f0-9-]{36}$/.test(path)){
   return await log().setPhotoSource(path.split('/').pop(),slot,device)?reply({ok:true}):reply({},409)
  }
  if(req.method!=='POST'||path!=='/api/photos')return reply({},405)
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=photoLimit))return reply({},413)
  const bytes=await req.arrayBuffer()
  if(bytes.byteLength>photoLimit)return reply({},413)
  const mime=imageType(new Uint8Array(bytes))
  if(!mime)return reply({},415)
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
  const result=await log().savePhoto(slot,hash,mime,bytes,device)
  return result?reply(result):reply({},409)
 }
 if(['/api/downloads','/download/mac','/download/windows'].includes(path)){
  if(!await authenticated(req,env))return reply({},401)
  if(req.method!=='GET')return reply({},405)
  const release=await env.DATA.get('installer-current','json')
  if(!release||!/^v\d+\.\d+\.\d+$/.test(release.version))return reply({},503)
  if(path==='/api/downloads')return reply(release)
  const mac=path==='/download/mac'
  const file=mac?release.mac:release.windows
  const body=await env.DATA.get('installer-'+file.sha256,'stream')
  if(!body)return new Response('下载暂不可用，请稍后重试。',{status:503,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}})
  const name='CodexMeter-'+release.version+(mac?'-macOS.zip':'-Windows-x64.exe')
  return new Response(body,{headers:{...headers,'Content-Type':mac?'application/zip':'application/octet-stream',
   'Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin'}})
 }
 const origin=new URL(req.url).origin
 const script=source.replace('__ORIGIN__',origin)
 if(path==='/collector.cjs'&&req.method==='GET')return new Response(script,{headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}})
 if(path.startsWith('/ocr/')&&req.method==='GET'){
  if(!await authenticated(req,env))return reply({},401)
  const name=path.slice(5)
  if(!['tesseract.min.js','worker.min.js','tesseract-core-lstm.wasm.js','eng.traineddata.gz','chi_sim.traineddata.gz'].includes(name))return reply({},404)
  const body=await env.DATA.get('ocr6-'+name,'stream')
  if(!body)return reply({},503)
  return new Response(body,{headers:{...headers,'Content-Type':name.endsWith('.js')?'application/javascript':'application/octet-stream','Cache-Control':'private, max-age=86400','Cross-Origin-Resource-Policy':'same-origin'}})
 }
 if(['/api/ai-ticket','/api/screenshot'].includes(path)&&req.method==='POST'){
  if(req.headers.get('Origin')!==origin||!await authenticated(req,env))return reply({},403)
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=32768))return reply({},413)
  const {slot,batch}=await req.json().catch(()=>null)||{}
  if(![1,2,3].includes(slot))return reply({},400)
  if(path==='/api/ai-ticket'){
   const token=(crypto.randomUUID()+crypto.randomUUID()).replaceAll('-','')
   const expires=await log().issue(slot,await digest(token))
   return reply({token,expires,sha:await digest(script)})
  }
  if(!validBatch(batch,Math.floor(Date.now()/1000)))return reply({},400)
  if(!/^[a-f0-9]{8}$/.test(batch.device)||typeof batch.preview!=='boolean')return reply({},400)
  const result=await log().screenshot(slot,batch)
  return reply(result,result.error?409:200)
 }
 if(path==='/api/ai-sync'&&req.method==='POST'){
  const auth=req.headers.get('Authorization')||''
  if(!/^Bearer [a-f0-9]{64}$/.test(auth))return reply({},401)
  const ticket=await digest(auth.slice(7))
  if(!await log().validTicket(ticket))return reply({status:'expired'},403)
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=10000000))return reply({},413)
  const id=req.headers.get('X-Meter-Device')||'',platform=req.headers.get('X-Meter-OS')
  if(!/^[a-f0-9]{32}$/.test(id)||!['macOS','Windows'].includes(platform))return reply({},400)
  let record,links
  try{
   const {hash,links:items=[],...input}=await req.json()
   const valid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)
   if(!Array.isArray(items)||items.length>12000)throw Error()
   links=items.map(({title,chat})=>{
    if(!valid(title)||!valid(chat))throw Error()
    return {title,chat}
   })
   if(input.version!==8||hash!==await digest(JSON.stringify(input)))throw Error()
   record=clean8({...input,hash},Date.now(),12000)
   if(record.more||record.partial||record.base)throw Error()
  }catch{return reply({},400)}
  const result=await log().update({ticket,id,platform,record,links,version:'AI',hash:record.hash,raw:record.hash})
  return reply(result,accepted.has(result.status)?200:409)
 }
 if(!env.KEYS)return reply({},503)
 const keys=JSON.parse(env.KEYS)
 const key=req.headers.get('Authorization')
 const join=path.match(/^\/api\/join\/([123])$/)
 if(join&&req.method==='POST'&&env.INVITE&&key==='Bearer '+env.INVITE){
  const id=Number(join[1])
  return reply({Slot:id,View:keys[0],Write:keys[id]})
 }
 const slot=keys.findIndex(k=>key==='Bearer '+k)
 if(path==='/api/reset'&&req.method==='POST'){
  if(!await authenticated(req,env)||req.headers.get('Origin')!==origin)return reply({},403)
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=512))return reply({},413)
  const body=await req.json().catch(()=>null)||{}
  if(body.type==='full-morning'){
   if(!/^20\d\d-\d\d-\d\d$/.test(body.date))return reply({},400)
   const result=await log().confirmMorning(body.date,body.stamp,body.reset,body.used)
   return result?reply(result):reply({},409)
  }
  const {id,amount,expected}=body
  if(typeof id!=='string'||!id||id.length>120||amount!==null&&(!Number.isFinite(amount)||amount<0||amount>100||Number(amount.toFixed(2))!==amount))return reply({},400)
  const ok=await log().decideReset(id,amount,expected)
  return reply({ok},ok?200:409)
 }
 if(path==='/api/budget'&&req.method==='POST'){
  if(!await authenticated(req,env)||req.headers.get('Origin')!==new URL(req.url).origin)return reply({},403)
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=512))return reply({},413)
  const {shares,start}=await req.json().catch(()=>null)||{}
  if(!Number.isInteger(start)||start<1||start>31||shares!==null&&(!Array.isArray(shares)||shares.length!==3||
    !shares.every(x=>Number.isFinite(x)&&x>=0&&x<=100)||Math.abs(shares.reduce((a,b)=>a+b,0)-100)>.0001))return reply({},400)
  await log().budget({shares,start})
  return reply({ok:true})
 }
 if(path==='/api/approve'&&req.method==='POST'){
  if(!await authenticated(req,env)||req.headers.get('Origin')!==new URL(req.url).origin)return reply({},403)
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=256))return reply({},413)
  const body=await req.json().catch(()=>null)
  if(![1,2,3].includes(body?.slot)||typeof body.ticket!=='string')return reply({},400)
  const ok=await log().approve(body.slot,body.ticket,body.replace)
  return reply({ok},ok?200:409)
 }
 if(path==='/api/report'&&req.method==='GET'){
  if(!await authenticated(req,env)){
   // Legacy desktop clients expect a status and exactly three entries.
   if(slot===0)return reply({status:'请在网页输入密码查看分摊',out:[{},{},{}]})
   return reply({},401)
  }
  const start=new URL(req.url).searchParams.get('start')||'2026-12-17'
  if(!/^20[0-9][0-9]-\d\d-\d\d$/.test(start)||start<'2026-12-17')return reply({},400)
  const end=new URL(req.url).searchParams.get('end')||'2099-12-31'
  if(!/^20[0-9][0-9]-\d\d-\d\d$/.test(end)||end<start)return reply({},400)
  return reply({...await log().overview(start,end),titleSalt:await digest('titles/'+keys[0]),names:env.NAMES?JSON.parse(env.NAMES):["A","B","C"]})
 }
 if(slot<0)return reply({},401)
 if(path==='/api/official'&&req.method==='POST'&&slot>0){
  const id=req.headers.get('X-Meter-Device')||''
  if(!/^[a-f0-9]{32}$/.test(id)||Number(req.headers.get('Content-Length')||Infinity)>32768)return reply({},400)
  const batch=await req.json().catch(()=>null)
  if(!validBatch(batch,Math.floor(Date.now()/1000)))return reply({},400)
  const ok=await log().official(slot,id,batch)
  return reply({ok},ok?200:409)
 }
 if(path==='/api/sync'&&req.method==='POST'&&slot>0){
  if(!(Number(req.headers.get('Content-Length')||Infinity)<=2097152))return reply({},413)
  const id=req.headers.get('X-Meter-Device')||''
  const platform=id?req.headers.get('X-Meter-OS'):'legacy'
  if(id&&(!/^[a-f0-9]{32}$/.test(id)||!['macOS','Windows'].includes(platform)))return reply({},400)
  const text=await req.text()
  let record=null,probe=''
  try{
   const input=JSON.parse(text)
   if(id&&input.check&&/^[a-f0-9]{64}$/.test(input.check))probe=input.check
   else if(id&&input.version===8)record=clean8(input,Date.now())
   else if(!id||input.empty!==true)record=clean(input,Date.now())
  }catch{return reply({},400)}
  const ver=req.headers.get('X-Meter-Version')||''
  const version=/^v[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$/.test(ver)?ver:''
  const result=await log().update({slot,id,platform,record,probe,version,raw:await digest(text),hash:record?.version===8?record.hash:record?await fingerprint(record):''})
  if(version)result.latest=(await env.DATA.get('installer-current','json').catch(()=>null))?.version
  return reply(result,accepted.has(result.status)||result.status==='resend'?200:409)
 }
 return reply({},403)
}}
