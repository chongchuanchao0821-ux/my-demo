function body(db){
 return JSON.stringify({packs:db.packs,bindings:db.bindings},(k,v)=>k==='photo'?undefined:v)
}
async function sync(db,call){
 const local=body(db),remote=await call({action:'read'})
 if(!remote||!Number.isInteger(remote.version))throw Error('云端响应异常')
 const version=db.syncVersion||0
 if(remote.body===local)return {...db,syncVersion:remote.version,dirty:false}
 if(remote.version!==version){
   if((db.packs.length||db.bindings.length)&&db.dirty!==false||!remote.body)throw Error('版本冲突，已保留两端记录，请核对')
   const next=JSON.parse(remote.body)
   for(const p of next.packs){
     const old=db.packs.find(x=>x.no===p.no)
     if(old)p.units.forEach((u,i)=>{if(old.units[i]&&old.units[i].photo)u.photo=old.units[i].photo})
   }
   return {...next,syncVersion:remote.version,dirty:false}
 }
 if(!db.packs.length&&!remote.version)return db
 if(!db.packs.length||remote.version&&db.dirty!==true)throw Error('数据不一致，暂停同步')
 if(encodeURIComponent(local).replace(/%../g,'x').length>700000)throw Error('记录超过云端单次备份上限')
 const saved=await call({action:'save',body:local,version})
 if(saved.version!==version+1)throw Error('云端已变化，请重新核对')
 return {...db,syncVersion:saved.version,dirty:false}
}
module.exports={sync}
