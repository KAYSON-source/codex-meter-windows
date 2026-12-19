// Effective-dated server rules. Keep previous versions for replay.
const rates={
 'gpt-6.3-astra':[200,10,1000],'gpt-6.2-astra':[200,10,1000],'gpt-6.2-sol':[50,2.5,250],
 'gpt-6.1-sol':[50,2.5,250],'gpt-6.1-terra':[25,1.25,125],'gpt-6-astra':[250,25,1250],
 'gpt-6-sol':[50,5,250],'gpt-6-luna':[2.5,.25,12.5],'gpt-5.6-sol':[125,12.5,750],
 'gpt-5.6-terra':[50,5,300],'gpt-5.6-luna':[5,.5,30],'gpt-5.3-codex':[43.75,4.375,350],'gpt-5.2':[43.75,4.375,350]
}
export const rules=[{from:'2026-12-17',version:'8.1',rates,astra:1/3,fast:2,fastLegacy:2.5,ultra:6,ultraLegacy:8,discountEnd:Date.parse('2027-03-01T08:00Z')}]
export const day=s=>new Date(s*1000+32400000).toISOString().slice(0,10)
export function price(b,plan){
 const rule=rules.findLast(x=>x.from<=day(b.t))
 let w=0,c=0,n=0,unknown=0,assumed=0
 for(const e of b.e||[]){
  const {m,s,i,c:cached,o,q}=e
  n++
  const rate=rule?.rates[m]
  if(!Array.isArray(rate)||cached>i||q>o||i+o!==e.n){unknown++;continue}
  let credit=1,weight=1
  if(s==='fast'||s==='priority'){
   credit=rule.fast
   weight=['gpt-6.1-terra','gpt-6-astra','gpt-6-sol','gpt-6-luna'].includes(m)?rule.fastLegacy:rule.fast
  }else if(s==='ultrafast'){
   if(['gpt-6.2-astra','gpt-6.2-sol'].includes(m)){
    weight=rule.ultra;credit=b.t*1000<rule.discountEnd?3:6
   }else if(['gpt-6-astra','gpt-6.1-sol'].includes(m)){weight=rule.ultraLegacy;credit=6}
   else{unknown++;continue}
  }else if(!s)assumed++
  else if(!['standard','default'].includes(s)){unknown++;continue}
  if(m==='gpt-6.3-astra'&&(plan==='plus'||plan.startsWith('pro')))weight*=rule.astra
  const base=((i-cached)*rate[0]+cached*rate[1]+o*rate[2])/1e6
  w+=base*weight;c+=base*credit
 }
 return {w,c,n,unknown,assumed,u:unknown>0}
}
export function clean8(x,now,maxBins=288){
 if(!/^[a-f0-9]{64}$/.test(x.hash)||!Array.isArray(x.bins)||!x.bins.length||x.bins.length>maxBins||
   !Number.isInteger(x.stamp)||x.stamp>now/1000+300||x.stamp<1797433200||!Number.isInteger(x.reset)||x.reset<=x.stamp||x.reset>x.stamp+605100||
   !Number.isFinite(x.used)||x.used<0||x.used>100||!/^[a-z0-9_-]{1,40}$/.test(x.plan)||typeof x.plan!=='string')throw Error()
 const bins=x.bins.map(({t,r,f,a,l,h,e=[]})=>{
  if(![t,r,f,a].every(Number.isSafeInteger)||t%300||t<1797433200||f<t||a<f||a>=t+300||a>now/1000+300||
    r<=a-5||r>t+606000||![l,h].every(Number.isFinite)||l<0||h>100||l>h||!Array.isArray(e))throw Error()
  const events=e.map(({id,m,s,i,c,o,q,n})=>{
   if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||typeof m!=='string'||!/^[-a-zA-Z0-9._:/]{0,100}$/.test(m)||
    typeof s!=='string'||!/^[-a-zA-Z0-9_]{0,32}$/.test(s)||![i,c,o,q,n].every(v=>Number.isSafeInteger(v)&&v>=0&&v<1e10))throw Error()
   return {id,m,s,i,c,o,q,n}
  })
  return {t,r,f,a,l,h,e:events}
 })
 return {version:8,base:/^[a-f0-9]{64}$/.test(x.base)?x.base:'',bins,reset:x.reset,stamp:x.stamp,used:x.used,plan:x.plan,partial:!!x.partial,more:!!x.more,hash:x.hash}
}
