export async function digest(value){
 const bytes=new TextEncoder().encode(value)
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
}
export async function fingerprint(record){
 const {at,...usage}=record
 return digest(JSON.stringify(usage))
}
export function decide(states,req){
 const {slot,id,record,hash,probe}=req
 const prev=states[slot-1]
 if(id&&states.some((s,i)=>i!==slot-1&&s?.id===id))return 'wrongMember'
 if(prev?.id&&id!==prev.id)return 'wrongDevice'
 if(probe)return prev?.id===id&&prev?.raw===probe?'checked':'resend'
 if(!record)return 'empty'
 if(states.some((s,i)=>i!==slot-1&&s?.hash===hash))return 'copied'
 if(prev?.hash===hash)return id&&!prev.id?'linked':'duplicate'
 if(prev?.stamp>record.stamp)return 'stale'
 if(prev?.stamp&&record.partial&&!prev.partial)return 'partial'
 return 'saved'
}
export const accepted=new Set(['saved','linked','duplicate','checked','empty'])

// A second installation has its own upload cursor but shares the member's archive.
export function routeDevice(pairs,req){
 const {slot,id,record,hash}=req
 const [primary,second]=pairs[slot-1]
 const elsewhere=pairs.flatMap((pair,i)=>i===slot-1?[]:pair).filter(Boolean)
 if(id&&elsewhere.some(x=>x.id===id))return {status:'wrongMember'}
 const extra=!!(id&&primary?.id&&primary.id!==id)
 const old=extra?second:primary
 if(extra&&((second&&second.id!==id)||(!primary.v8&&primary.stamp)||record&&record.version!==8))return {status:'wrongDevice'}
 if(record&&hash&&elsewhere.some(x=>x.hash===hash))return {status:'copied'}
 const states=[null,null,null]
 states[slot-1]=old
 return {old,extra,status:decide(states,req)}
}
