// Standalone one-shot collector. No dependencies, credentials or background service.
const fs=require('node:fs'), os=require('node:os'), path=require('node:path')
const {createHash,randomBytes}=require('node:crypto')
const digest=x=>createHash('sha256').update(x).digest('hex')
const start=Date.parse('2026-12-17T00:00:00+09:00')/1000
function device(){
 const dir=path.join(process.platform==='win32'?process.env.APPDATA:path.join(os.homedir(),'Library','Application Support'),'Codex Meter')
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 const file=path.join(dir,'installation.id')
 try{fs.writeFileSync(file,randomBytes(16).toString('hex'),{flag:'wx',mode:0o600})}
 catch(e){if(e.code!=='EEXIST')throw e}
 if(!fs.lstatSync(file).isFile())throw Error()
 const id=fs.readFileSync(file,'utf8').trim()
 if(!/^[a-f0-9]{32}$/.test(id))throw Error()
 return id
}
async function scan(dir,samples,now){
 if(!fs.existsSync(dir)||!fs.lstatSync(dir).isDirectory())return
 for(const file of fs.readdirSync(dir,{withFileTypes:true})){
  const name=path.join(dir,file.name)
  if(file.isDirectory()){await scan(name,samples,now);continue}
  if(!file.isFile()||!/[.]jsonl([.]zst)?$/.test(name)||fs.statSync(name).mtimeMs<start*1000)continue
  const session=file.name.match(/([a-f0-9-]{36})\.jsonl(?:\.zst)?$/i)?.[1]
  let stream=fs.createReadStream(name)
  if(name.endsWith('.zst')){
   const z=require('node:zlib').createZstdDecompress()
   stream.on('error',e=>z.destroy(e));stream=stream.pipe(z)
  }
  let total=0,model='',speed=''
  for await(const line of require('node:readline').createInterface({input:stream,crlfDelay:Infinity})){
   if(!line.includes('"turn_context"')&&!line.includes('"token_count"'))continue
   let row
   try{row=JSON.parse(line)}catch{continue}
   const p=row.payload
   if(row.type==='turn_context'){model=p.model||'';speed=p.speed||p.service_tier||'';continue}
   if(row.type!=='event_msg'||p?.type!=='token_count')continue
   const t=Math.floor(Date.parse(row.timestamp)/1000)
   const next=p.info?.total_token_usage?.total_tokens||0
   const u=next>total?p.info.last_token_usage:null
   total=Math.max(total,next)
   if(!(t>=start&&t<=now))continue
   const limits=p.rate_limits||{}
   const w=[limits.primary,limits.secondary].find(x=>x?.window_minutes===10080)
   const window=w?.resets_at>t&&Number.isFinite(w.used_percent)?{reset:w.resets_at,used:w.used_percent}:null
   const ns=BigInt(t)*1000000000n+BigInt(((row.timestamp.match(/[.](\d+)/)?.[1]||'')+'000000000').slice(0,9))
   let event
   if(u?.total_tokens>0){
    const {total_tokens:n,input_tokens:i=0,cached_input_tokens:c=0,output_tokens:o=0,reasoning_output_tokens:q=0}=u
    const id=digest(ns+'/'+n+'/{'+[n,i,c,o,q].join(' ')+'}').slice(0,32)
    const m=p.model||model,s=(p.speed||p.service_tier||speed).toLowerCase()
    event={id,m:/^[-a-zA-Z0-9._:/]{1,100}$/.test(m)?m:'unknown',s:/^[-a-z0-9_]{0,32}$/.test(s)?s:'unknown',i,c,o,q,n}
   }
   if(event||window)samples.push({t,ns,session,plan:limits.plan_type,window,event})
  }
 }
}
function indexLinks(home,sessions,salt){
 const file=path.join(home,'session_index.jsonl')
 if(!salt||!fs.existsSync(file)||!fs.lstatSync(file).isFile())return []
 const latest=new Map()
 for(const line of fs.readFileSync(file,'utf8').split('\n')){
  let item
  try{item=JSON.parse(line)}catch{continue}
  if(!sessions.has(item?.id)||typeof item.thread_name!=='string')continue
  const title=item.thread_name.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
  if(title)latest.set(item.id,title)
 }
 return [...latest].map(([id,title])=>({
  title:digest(salt+'|'+title).slice(0,32),
  chat:digest(salt+'|session|'+id).slice(0,32)
 }))
}
async function collect(home=process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),salt){
 const samples=[],now=Math.floor(Date.now()/1000)
 for(const d of ['sessions','archived_sessions'])await scan(path.join(home,d),samples,now)
 samples.sort((a,b)=>Number(a.ns-b.ns))
 const last=samples.findLast(x=>x.window)
 if(!last?.plan)return null
 const bins=[],seen=new Set(),sessions=new Set()
 let prev,r=0
 for(const x of samples){
  if(x.plan&&x.plan!==last.plan){prev=null;continue}
  prev=x.window||prev
  if(!prev||prev.reset<=x.t)continue
  if(x.event&&x.session)sessions.add(x.session)
  if(x.event&&seen.has(x.event.id))continue
  if(Math.abs(prev.reset-r)>5)r=prev.reset
  const t=Math.floor(x.t/300)*300
  let b=bins.at(-1)
  if(b?.t!==t||b.r!==r){b={t,r,f:x.t,l:prev.used,h:prev.used,e:[]};bins.push(b)}
  b.a=x.t;b.h=Math.max(b.h,prev.used)
  if(x.event){seen.add(x.event.id);b.e.push(x.event)}
 }
 const data={version:8,plan:last.plan,stamp:last.t,...last.window,bins}
 return {...data,hash:digest(JSON.stringify(data)),links:indexLinks(home,sessions,salt)}
}
async function main(){
 const [token,salt]=fs.readFileSync(0,'utf8').trim().split('.')
 if(!/^[a-f0-9]{64}$/.test(salt))throw Error()
 if(!/^[a-f0-9]{64}$/.test(token)||!['darwin','win32'].includes(process.platform))throw Error()
 const data=await collect(undefined,salt)
 if(!data){console.error('没有周用量快照，请在本机使用 Codex 后重试。');process.exitCode=1;return}
 const id=device()
 const res=await fetch('__ORIGIN__/api/ai-sync',{method:'POST',redirect:'error',
  headers:{Authorization:'Bearer '+token,'X-Meter-Device':id,'X-Meter-OS':process.platform==='darwin'?'macOS':'Windows','Content-Type':'application/json'},
  body:JSON.stringify(data),signal:AbortSignal.timeout(90000)})
 const out=await res.json()
 if(!res.ok||out.ack!==data.hash){
  console.error('未确认上传，请查看看板上传记录。',res.status,out.status||'');process.exitCode=1;return
 }
 console.log(JSON.stringify({slot:out.slot,device:id.slice(0,8),matchedSessions:data.links.length,status:out.status,stamp:data.stamp,skipped:out.skipped}))
}
module.exports={collect}
if(require.main===module)main().catch(()=>{console.error('无法确认同步，请检查 Node.js 版本、本机日志、网络及看板上传记录。');process.exitCode=1})
