// Account-wide cumulative readings contain no device or member attribution.
export function weeklyTable(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS weekly_samples(stamp INTEGER PRIMARY KEY,reset INTEGER NOT NULL,used REAL NOT NULL)')
}
export function weeklySamples(sql){
 return sql.exec('SELECT stamp,reset,used FROM weekly_samples ORDER BY stamp').toArray()
}
export function saveWeekly(sql,{stamp,reset,used},now){
 const seconds=Math.floor(now/1000)
 if(!Number.isSafeInteger(stamp)||!Number.isSafeInteger(reset)||stamp<seconds-120||stamp>seconds+10||
    reset<=seconds||reset<=stamp||reset-stamp>604920||!Number.isFinite(used)||used<0||used>100)return null
 const [prev]=sql.exec('SELECT * FROM weekly_samples ORDER BY stamp DESC LIMIT 1')
 if(prev&&prev.stamp>=stamp){
  if(prev.stamp===stamp&&prev.reset===reset&&prev.used===used)return {duplicate:true,stamp}
  return null
 }
 sql.exec('INSERT INTO weekly_samples VALUES(?,?,?)',stamp,reset,used)
 return {duplicate:false,stamp}
}
