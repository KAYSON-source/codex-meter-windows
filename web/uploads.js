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
