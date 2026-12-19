// Keep the bytes supplied by the browser, without decoding or recompressing.
export const photoLimit=20*1024*1024
export function imageType(bytes){
 const at=(offset,signature)=>signature.every((b,i)=>bytes[offset+i]===b)
 if(at(0,[137,80,78,71,13,10,26,10]))return 'image/png'
 if(at(0,[255,216,255]))return 'image/jpeg'
 if(at(0,[82,73,70,70])&&at(8,[87,69,66,80]))return 'image/webp'
 if(at(0,[71,73,70,56])&&[55,57].includes(bytes[4])&&bytes[5]===97)return 'image/gif'
 return null
}
export function photoDevices(pairs){
 return pairs.map(pair=>{
  const known=pair.filter(m=>m?.id&&/^[a-f0-9]{8}$/.test(m.id.slice(0,8))).map(m=>({device:m.id.slice(0,8),platform:m.platform}))
  for(const platform of ['macOS','Windows']){
   if(!known.some(m=>m.platform===platform))known.push({device:platform,platform})
  }
  return known
 })
}
export function tagPhoto(sql,id,source){
 if(!source)sql.exec('DELETE FROM photo_sources WHERE id=?',id)
 else sql.exec('INSERT OR REPLACE INTO photo_sources VALUES(?,?,?)',id,source.device,source.platform)
}
export function photoTables(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS photo_sources(id TEXT PRIMARY KEY,device TEXT,platform TEXT)')
 sql.exec('CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY,slot INTEGER,at INTEGER,mime TEXT,size INTEGER,hash TEXT,UNIQUE(slot,hash))')
 sql.exec('CREATE TABLE IF NOT EXISTS photo_data(id TEXT,part INTEGER,bytes BLOB,PRIMARY KEY(id,part))')
}
export function storePhoto(sql,slot,hash,mime,buffer,source){
 const [existing]=sql.exec('SELECT id,at FROM photos WHERE slot=? AND hash=?',slot,hash)
 if(existing)return {...existing,duplicate:true}
 const id=crypto.randomUUID(),at=Date.now()
 sql.exec('INSERT INTO photos VALUES(?,?,?,?,?,?)',id,slot,at,mime,buffer.byteLength,hash)
 if(source)tagPhoto(sql,id,source)
 // Stay below the SQLite row limit even for high-resolution screenshots.
 const chunk=512*1024
 for(let n=0;n<buffer.byteLength;n+=chunk)sql.exec('INSERT INTO photo_data VALUES(?,?,?)',id,n/chunk,buffer.slice(n,n+chunk))
 return {id,at,duplicate:false}
}
export function loadPhoto(sql,id){
 const [row]=sql.exec('SELECT size,mime FROM photos WHERE id=?',id)
 if(!row)return null
 const bytes=new Uint8Array(row.size)
 let offset=0
 for(const item of sql.exec('SELECT bytes FROM photo_data WHERE id=? ORDER BY part',id)){
  bytes.set(new Uint8Array(item.bytes),offset)
  offset+=item.bytes.byteLength
 }
 if(offset!==row.size)throw Error('Incomplete image')
 return {mime:row.mime,buffer:bytes.buffer}
}
